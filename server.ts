import 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const VALID_CATEGORIES = new Set([
  'groceries',
  'produce',
  'meat_dairy',
  'bakery_drinks',
  'household',
  'car',
  'health',
  'other',
]);

const RECEIPT_SYSTEM_INSTRUCTION = `أنت محلل فواتير ومشتريات دقيق يعمل باللغتين العربية والإنجليزية.
مهمتك قراءة صورة الفاتورة أو ملف PDF المرفق واستخراج كل بند من بنود الفاتورة بدقة كاملة (مثل: زيت، سكر، أرز، حليب، دجاج، خضار، فواكه، منظفات، بنزين، غسيل سيارة، تغيير زيت، صيانة سيارة، إلخ).
القواعد:
- استخرج كل صنف في الفاتورة كعنصر مستقل باسم عربي واضح ومختصر (أو كما ظهر إذا كان اسم منتج معروف، مع تعريب الوصف العام مثل "زيت طعام 1.5 لتر" أو "سكر أبيض 2 كجم" أو "بنزين خصوصي").
- صنّف كل بند بدقة ضمن إحدى الفئات التالية فقط:
  * groceries (تموين ومطبخ: زيت، سكر، أرز، مكرونة، دقيق، شاي، قهوة، بهارات، معلبات)
  * produce (خضار وفواكه)
  * meat_dairy (لحوم، دواجن، أسماك، ألبان، أجبان، بيض)
  * bakery_drinks (مخبوزات، خبز، مياه، عصائر، مشروبات، سناكس)
  * household (منظفات، أدوات منزلية، مناديل، كهرباء/ماء/غاز منزلي)
  * car (السيارة والوقود: بنزين، سولار، غسيل سيارة، تغيير زيت، إطارات، صيانة، مواقف)
  * health (صحة، صيدلية، أدوية، عناية شخصية)
  * other (أخرى)
- إذا لم تتضح الكمية فاجعلها 1.
- إذا كان هناك سعر إجمالي للبند فقط فاجعل unitPrice مساوياً لـ totalPrice / quantity.
- استخرج العملة الصحيحة من الفاتورة (KWD أو EGP أو SAR أو AED أو USD). إذا كانت الفاتورة بـ د.ك أو KD أو فلس فهي KWD، وإذا كانت بـ ج.م أو جنيه فهي EGP.
- لا تخترع أصنافاً غير موجودة في الفاتورة.`;

const RECEIPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    merchant: { type: Type.STRING, description: 'Store, supermarket, fuel station, or vendor name' },
    date: { type: Type.STRING, description: 'Receipt date in YYYY-MM-DD format if visible, otherwise empty string' },
    currency: { type: Type.STRING, description: 'Currency code: KWD, EGP, SAR, AED, or USD' },
    total: { type: Type.NUMBER, description: 'Total receipt amount' },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Clear item name in Arabic (or bilingual)' },
          category: {
            type: Type.STRING,
            description: 'One of: groceries, produce, meat_dairy, bakery_drinks, household, car, health, other',
          },
          quantity: { type: Type.NUMBER, description: 'Quantity purchased (default 1)' },
          unitPrice: { type: Type.NUMBER, description: 'Price per single unit' },
          totalPrice: { type: Type.NUMBER, description: 'Line total amount' },
        },
        required: ['name', 'category', 'quantity', 'totalPrice'],
      },
    },
  },
  required: ['merchant', 'currency', 'total', 'items'],
};

function sanitizeCategory(raw: unknown): string {
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (VALID_CATEGORIES.has(normalized)) return normalized;
  if (/car|fuel|petrol|gas|بنزين|سيارة|وقود|صيانة|غسيل|إطار/.test(normalized)) return 'car';
  if (/produce|veg|fruit|خضار|فاكه/.test(normalized)) return 'produce';
  if (/meat|dairy|chicken|fish|لحم|لحوم|دجاج|سمك|لبن|حليب|جبن|بيض/.test(normalized)) return 'meat_dairy';
  if (/bakery|bread|drink|water|خبز|مخبوز|عصير|مشروب|مياه/.test(normalized)) return 'bakery_drinks';
  if (/clean|home|house|منظف|منزل|بيت|مناديل/.test(normalized)) return 'household';
  if (/health|pharm|med|صيدل|دواء|صح/.test(normalized)) return 'health';
  if (/grocer|oil|sugar|rice|تموين|مطبخ|زيت|سكر|أرز/.test(normalized)) return 'groceries';
  return 'other';
}

function sanitizeCurrency(raw: unknown, fallback = 'KWD'): string {
  const code = String(raw ?? '').trim().toUpperCase();
  if (['KWD', 'EGP', 'SAR', 'AED', 'USD'].includes(code)) return code;
  if (/KD|د\.ك|دينار/.test(code)) return 'KWD';
  if (/LE|EGP|ج\.م|جنيه/.test(code)) return 'EGP';
  return fallback;
}

function loadDotEnvIfPresent() {
  for (const fileName of ['.env.local', '.env']) {
    const filePath = path.resolve(__dirname, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env) && val) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable local env files
    }
  }
}

async function handleParseReceipt(req: Request, res: Response) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'خدمة قراءة الفواتير غير مفعّلة على الخادم حالياً (مفتاح GEMINI_API_KEY غير مضبوط).',
    });
  }

  const body = req.body as Record<string, unknown> | undefined;
  const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const rawBase64 = typeof body?.dataBase64 === 'string' ? body.dataBase64.trim() : '';
  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, 'KWD');

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return res.status(400).json({
      error: 'نوع الملف غير مدعوم. ارفع صورة (JPG/PNG/WEBP) أو ملف PDF.',
    });
  }
  const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '');
  if (!cleanBase64 || cleanBase64.length < 32) {
    return res.status(400).json({ error: 'الملف المرفق فارغ أو غير صالح.' });
  }
  if (cleanBase64.length > 14_000_000) {
    return res.status(413).json({ error: 'حجم الفاتورة كبير جداً. يرجى تقليل حجم الملف أو الصورة.' });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text: `اقرأ هذه الفاتورة بالكامل واستخرج اسم المتجر، التاريخ، العملة (الافتراضية ${defaultCurrency} إذا لم تذكر)، الإجمالي، وجميع البنود المفصلة (مثل زيت، سكر، خضار، منظفات، بنزين، صيانة سيارة...) بدقة.`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: RECEIPT_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RECEIPT_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'لم يتمكن النظام من قراءة بنود الفاتورة. تأكد من وضوح الصورة وحاول مرة أخرى.' });
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(502).json({ error: 'تعذر تحليل استجابة قراءة الفاتورة. حاول بصورة أوضح.' });
      }
      parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    }

    const currency = sanitizeCurrency(parsed.currency, defaultCurrency);
    const merchant = typeof parsed.merchant === 'string' ? parsed.merchant.trim() : '';
    const rawDate = typeof parsed.date === 'string' ? parsed.date.trim() : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rawItems
      .map((entry) => {
        const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        const quantity = Number(item.quantity);
        const safeQty = Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity * 1000) / 1000 : 1;
        const totalPrice = Number(item.totalPrice);
        const unitPrice = Number(item.unitPrice);
        const safeTotal =
          Number.isFinite(totalPrice) && totalPrice > 0
            ? Math.round(totalPrice * 1000) / 1000
            : Number.isFinite(unitPrice) && unitPrice > 0
              ? Math.round(unitPrice * safeQty * 1000) / 1000
              : 0;
        const safeUnit =
          Number.isFinite(unitPrice) && unitPrice > 0
            ? Math.round(unitPrice * 1000) / 1000
            : safeQty > 0
              ? Math.round((safeTotal / safeQty) * 1000) / 1000
              : safeTotal;
        return {
          name,
          category: sanitizeCategory(item.category),
          quantity: safeQty,
          unitPrice: safeUnit,
          totalPrice: safeTotal,
        };
      })
      .filter((item) => item.name.length > 0 && item.totalPrice > 0);

    const computedTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    const rawTotal = Number(parsed.total);
    const total =
      Number.isFinite(rawTotal) && rawTotal > 0
        ? Math.round(rawTotal * 1000) / 1000
        : Math.round(computedTotal * 1000) / 1000;

    return res.status(200).json({
      merchant,
      date,
      currency,
      total,
      items,
    });
  } catch (error) {
    const status = typeof (error as { status?: number })?.status === 'number' ? (error as { status: number }).status : 502;
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[parse-receipt] Gemini API error:', message);
    if (status === 429) {
      return res.status(429).json({ error: 'تم تجاوز حد الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.' });
    }
    return res.status(502).json({
      error: 'تعذر قراءة الفاتورة حالياً. تأكد من وضوح الصورة أو الملف وحاول مجدداً.',
    });
  }
}

async function startServer() {
  loadDotEnvIfPresent();
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '16mb' }));

  app.post('/api/parse-receipt', handleParseReceipt);

  app.all('/api/chat', async (req: Request, res: Response) => {
    try {
      const chatModule = await import('./api/chat.js');
      await chatModule.default(req, res);
    } catch (error) {
      console.error('[api/chat] handler error:', error);
      res.status(500).json({ error: 'تعذر معالجة طلب المساعد حالياً.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    // Serve a clean no-WebSocket @vite/client shim since HMR is disabled in this preview environment.
    // Preserves updateStyle, removeStyle, createHotContext, injectQuery, and ErrorOverlay for Vite CSS/JS modules.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Aamaly server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
