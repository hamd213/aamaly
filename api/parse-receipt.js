import { GoogleGenAI, Type } from '@google/genai';
import {
  consumeDistributedRateLimit,
  validateReceiptUpload,
} from './_security.js';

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
- استخرج كل صنف في الفاتورة كعنصر مستقل باسم عربي واضح ومختصر.
- صنّف كل بند بدقة ضمن إحدى الفئات التالية فقط: groceries, produce, meat_dairy, bakery_drinks, household, car, health, other.
- إذا لم تتضح الكمية فاجعلها 1.
- استخرج الإجمالي الفرعي قبل الخصم (subtotal) وإجمالي الخصومات/الكوبونات كرقم موجب (discount)، والمبلغ النهائي المدفوع فعلياً بعد الخصم (total = Net Total / Amount Paid / الصافي المدفوع).
- إذا كان هناك خصم على الفاتورة (مثل: خصم، تخفيض، وفر، Discount، Coupon)، لا تضع المبلغ قبل الخصم مكان الإجمالي النهائي؛ ضع المبلغ الفعلي النهائي المدفوع في حقل total.
- استخرج العملة الصحيحة من الفاتورة (KWD أو EGP أو SAR أو AED أو USD).
- لا تخترع أصنافاً غير موجودة في الفاتورة.`;

const RECEIPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    merchant: { type: Type.STRING },
    date: { type: Type.STRING },
    currency: { type: Type.STRING },
    subtotal: { type: Type.NUMBER },
    discount: { type: Type.NUMBER },
    total: { type: Type.NUMBER },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          category: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          unitPrice: { type: Type.NUMBER },
          totalPrice: { type: Type.NUMBER },
        },
        required: ['name', 'category', 'quantity', 'totalPrice'],
      },
    },
  },
  required: ['merchant', 'currency', 'total', 'items'],
};

const RENAME_SYSTEM_INSTRUCTION = `أنت مساعد طلبات بيت. المستخدم يلصق قائمة طلبات بيت مكتوبة بسرعة أو منسوخة من محادثة.
مهمتك إعادة تسمية كل طلب باسم عربي واضح ومختصر ومهذب (مثال: "لبن" تصبح "حليب"، "٢ كيلو طماطم" تصبح name="طماطم" وquantity=2، "منظف ارضيات" تصبح "منظف أرضيات").
القواعد:
- كل طلب عنصر مستقل، ولو سطر فيه أكثر من طلب افصلهم.
- احتفظ بالاسم الأصلي كما لصقه المستخدم في original.
- الكمية رقم فقط، ولو مش مذكورة اجعلها 1، ولا تكرر الكمية داخل الاسم إلا لو وحدة مهمة مثل "سكر 2 كجم".
- صنّف كل طلب ضمن: groceries, produce, meat_dairy, bakery_drinks, household, car, health, other.
- لا تخترع طلبات غير موجودة ولا تحذف أي طلب.`;

const RENAME_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          original: { type: Type.STRING },
          category: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
        },
        required: ['name', 'original', 'category', 'quantity'],
      },
    },
  },
  required: ['items'],
};

function sanitizeCategory(raw) {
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

function sanitizeCurrency(raw, fallback = 'KWD') {
  const code = String(raw ?? '').trim().toUpperCase();
  if (['KWD', 'EGP', 'SAR', 'AED', 'USD'].includes(code)) return code;
  if (/KD|د\.ك|دينار/.test(code)) return 'KWD';
  if (/LE|EGP|ج\.م|جنيه/.test(code)) return 'EGP';
  return fallback;
}

const AUTH_TIMEOUT_MS = 10_000;
const GEMINI_TIMEOUT_MS = 25_000;

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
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
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'مصدر الطلب غير مسموح.' });
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ error: 'إعداد التحقق من الحساب غير مكتمل على الخادم.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'خدمة قراءة الفواتير غير مفعّلة على الخادم حالياً (مفتاح GEMINI_API_KEY غير مضبوط).',
    });
  }

  const authorization = req.headers.authorization || '';
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return res.status(401).json({ error: 'سجّل الدخول لاستخدام خدمة قراءة الفواتير.' });
  }

  let user;
  try {
    const authResponse = await fetchWithTimeout(
      `${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`,
      {
        method: 'GET',
        headers: { apikey: supabaseKey, Authorization: `Bearer ${tokenMatch[1]}` },
      },
      AUTH_TIMEOUT_MS,
    );
    if (!authResponse.ok) {
      return res.status(401).json({ error: 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.' });
    }
    user = await authResponse.json();
    if (!user?.id) {
      return res.status(401).json({ error: 'تعذر التحقق من حسابك.' });
    }
  } catch {
    return res.status(503).json({ error: 'تعذر التحقق من جلسة الدخول حالياً.' });
  }

  // Enforce distributed atomic rate limiting via Supabase PostgreSQL RPC (keyed by auth.uid() from the verified JWT).
  // Fail closed (503) if the shared rate-limit store is unavailable.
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

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }

  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, 'KWD');

  if (body?.mode === 'rename-items') {
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 8000) : '';
    if (!text) return res.status(400).json({ error: 'الصق طلبات البيت الأول.' });
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: GEMINI_TIMEOUT_MS, headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts: [{ text: `أعد تسمية طلبات البيت دي:\n${text}` }] }],
        config: {
          systemInstruction: RENAME_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RENAME_SCHEMA,
        },
      });
      const rawText = response.text?.trim();
      if (!rawText) return res.status(502).json({ error: 'تعذر إعادة تسمية الطلبات حالياً.' });
      let parsed;
      try { parsed = JSON.parse(rawText); } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        if (!match) return res.status(502).json({ error: 'تعذر تحليل استجابة إعادة التسمية.' });
        parsed = JSON.parse(match[0]);
      }
      const items = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((item) => ({
          name: typeof item?.name === 'string' ? item.name.trim() : '',
          original: typeof item?.original === 'string' ? item.original.trim() : '',
          category: sanitizeCategory(item?.category),
          quantity: Number.isFinite(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1,
        }))
        .filter((item) => item.name.length > 0)
        .slice(0, 100);
      if (!items.length) return res.status(502).json({ error: 'لم يتم التعرف على طلبات واضحة.' });
      return res.status(200).json({ items });
    } catch (error) {
      const status = typeof error?.status === 'number' ? error.status : 502;
      console.error('[api/parse-receipt rename] error:', error instanceof Error ? error.message : error);
      if (status === 429) return res.status(429).json({ error: 'تم تجاوز حد الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.' });
      return res.status(502).json({ error: 'تعذر إعادة تسمية الطلبات حالياً.' });
    }
  }

  const validatedUpload = validateReceiptUpload(body?.dataBase64, body?.mimeType);
  if (!validatedUpload.ok) {
    return res.status(validatedUpload.status).json({ error: validatedUpload.error });
  }
  const { mimeType, cleanBase64 } = validatedUpload;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: GEMINI_TIMEOUT_MS,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: cleanBase64 } },
            { text: `اقرأ هذه الفاتورة واستخرج المتجر والتاريخ والعملة (الافتراضية ${defaultCurrency}) والإجمالي قبل الخصم وقيمة الخصم والمبلغ النهائي المدفوع فعلياً بعد الخصم وكل البنود المفصلة.` },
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
      return res.status(502).json({ error: 'تعذر قراءة بنود الفاتورة. تأكد من وضوح الصورة وحاول مجدداً.' });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return res.status(502).json({ error: 'تعذر تحليل استجابة قراءة الفاتورة.' });
      parsed = JSON.parse(jsonMatch[0]);
    }

    const currency = sanitizeCurrency(parsed.currency, defaultCurrency);
    const merchant = typeof parsed.merchant === 'string' ? parsed.merchant.trim() : '';
    const rawDate = typeof parsed.date === 'string' ? parsed.date.trim() : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .map((item) => {
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        const qty = Number(item?.quantity);
        const safeQty = Number.isFinite(qty) && qty > 0 ? Math.round(qty * 1000) / 1000 : 1;
        const totalPrice = Number(item?.totalPrice);
        const unitPrice = Number(item?.unitPrice);
        const safeTotal = Number.isFinite(totalPrice) && totalPrice > 0
          ? Math.round(totalPrice * 1000) / 1000
          : Number.isFinite(unitPrice) && unitPrice > 0
            ? Math.round(unitPrice * safeQty * 1000) / 1000
            : 0;
        const safeUnit = Number.isFinite(unitPrice) && unitPrice > 0
          ? Math.round(unitPrice * 1000) / 1000
          : Math.round((safeTotal / safeQty) * 1000) / 1000;
        return {
          name,
          category: sanitizeCategory(item?.category),
          quantity: safeQty,
          unitPrice: safeUnit,
          totalPrice: safeTotal,
        };
      })
      .filter((item) => item.name.length > 0 && item.totalPrice > 0);

    const computedTotal = Math.round(items.reduce((sum, item) => sum + item.totalPrice, 0) * 1000) / 1000;
    const rawSubtotal = Number(parsed.subtotal);
    const subtotal = Number.isFinite(rawSubtotal) && rawSubtotal > 0
      ? Math.round(rawSubtotal * 1000) / 1000
      : computedTotal;
    const rawDiscount = Math.abs(Number(parsed.discount));
    let discount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? Math.round(rawDiscount * 1000) / 1000 : 0;
    const rawTotal = Number(parsed.total);
    let total = Number.isFinite(rawTotal) && rawTotal > 0
      ? Math.round(rawTotal * 1000) / 1000
      : Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);

    if (discount > 0 && Math.abs(total - subtotal) <= 0.005 && subtotal > discount) {
      total = Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);
    } else if (discount === 0 && subtotal > total + 0.005) {
      discount = Math.round((subtotal - total) * 1000) / 1000;
    }

    return res.status(200).json({ merchant, date, currency, subtotal, discount, total, items });
  } catch (error) {
    const status = typeof error?.status === 'number' ? error.status : 502;
    console.error('[api/parse-receipt] error:', error instanceof Error ? error.message : error);
    if (status === 429) {
      return res.status(429).json({ error: 'تم تجاوز حد الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.' });
    }
    if (status === 401 || status === 403) {
      return res.status(502).json({ error: 'مفتاح GEMINI_API_KEY على الخادم غير صالح أو لا يملك الصلاحية.' });
    }
    return res.status(502).json({ error: 'تعذر قراءة الفاتورة حالياً. تأكد من وضوح الصورة أو الملف وحاول مجدداً.' });
  }
}
