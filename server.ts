import 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  consumeDistributedRateLimit,
  validateReceiptUpload,
} from './api/_security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

const DEV_RECEIPT_WINDOW_MS = 60_000;
const DEV_RECEIPT_MAX_REQUESTS = 10;
const RECEIPT_AUTH_TIMEOUT_MS = 10_000;
const RECEIPT_GEMINI_TIMEOUT_MS = 25_000;
const devOnlyReceiptWindows = new Map<string, { startedAt: number; count: number }>();

function allowLocalDevReceiptRequest(key: string): boolean {
  const now = Date.now();
  if (devOnlyReceiptWindows.size > 500) {
    for (const [entryKey, entry] of devOnlyReceiptWindows.entries()) {
      if (now - entry.startedAt >= DEV_RECEIPT_WINDOW_MS) devOnlyReceiptWindows.delete(entryKey);
    }
  }
  const current = devOnlyReceiptWindows.get(key);
  if (!current || now - current.startedAt >= DEV_RECEIPT_WINDOW_MS) {
    devOnlyReceiptWindows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= DEV_RECEIPT_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

async function handleParseReceipt(req: Request, res: Response) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([
    'https://aamaly.vercel.app',
    'capacitor://localhost',
    'https://localhost',
    'http://localhost',
    'http://localhost:3000',
    'http://localhost:5173',
    ...extraOrigins,
  ]);
  const origin = req.headers.origin;
  const host = req.headers.host;
  const isSameOriginDev =
    process.env.NODE_ENV !== 'production' &&
    typeof origin === 'string' &&
    typeof host === 'string' &&
    (origin === `http://${host}` || origin === `https://${host}`);
  if (origin && !allowedOrigins.has(origin) && !isSameOriginDev) {
    return res.status(403).json({ error: 'مصدر الطلب غير مسموح.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const requireSupabaseAuth = process.env.NODE_ENV === 'production' || Boolean(supabaseUrl && supabaseKey);

  if (requireSupabaseAuth) {
    if (!supabaseUrl || !supabaseKey) {
      return res.status(503).json({ error: 'إعداد التحقق من الحساب غير مكتمل على الخادم.' });
    }
    const authorization = req.headers.authorization || '';
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) {
      return res.status(401).json({ error: 'سجّل الدخول لاستخدام خدمة قراءة الفواتير.' });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RECEIPT_AUTH_TIMEOUT_MS);
    try {
      const authResponse = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        method: 'GET',
        headers: { apikey: supabaseKey, Authorization: `Bearer ${tokenMatch[1]}` },
        signal: controller.signal,
      });
      if (!authResponse.ok) {
        return res.status(401).json({ error: 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.' });
      }
      const user = (await authResponse.json()) as { id?: string };
      if (!user?.id) {
        return res.status(401).json({ error: 'تعذر التحقق من حسابك.' });
      }
    } catch {
      return res.status(503).json({ error: 'تعذر التحقق من جلسة الدخول حالياً.' });
    } finally {
      clearTimeout(timer);
    }

    // Enforce distributed atomic rate limiting via Supabase PostgreSQL RPC (Fail Closed on store error).
    const rateLimit = await consumeDistributedRateLimit({
      supabaseUrl,
      supabaseKey,
      accessToken: tokenMatch[1],
      action: 'parse_receipt',
    });
    if (!rateLimit.ok) {
      if (rateLimit.retryAfterSeconds) {
        res.setHeader('Retry-After', String(rateLimit.retryAfterSeconds));
      }
      return res.status(rateLimit.status).json({ error: rateLimit.error });
    }
  } else if (!allowLocalDevReceiptRequest(req.socket?.remoteAddress || 'local')) {
    return res.status(429).json({ error: 'تم تجاوز حد الطلبات مؤقتاً. انتظر دقيقة ثم أعد المحاولة.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'خدمة قراءة الفواتير غير مفعّلة على الخادم حالياً (مفتاح GEMINI_API_KEY غير مضبوط).',
    });
  }

  const body = req.body as Record<string, unknown> | undefined;
  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, 'KWD');
  const validatedUpload = validateReceiptUpload(body?.dataBase64, body?.mimeType);
  if (!validatedUpload.ok) {
    return res.status(validatedUpload.status).json({ error: validatedUpload.error });
  }
  const { mimeType, cleanBase64 } = validatedUpload;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: RECEIPT_GEMINI_TIMEOUT_MS,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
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
