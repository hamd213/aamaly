import { GoogleGenAI, Type } from '@google/genai';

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
- استخرج كل صنف في الفاتورة كعنصر مستقل باسم عربي واضح ومختصر.
- صنّف كل بند بدقة ضمن إحدى الفئات التالية فقط: groceries, produce, meat_dairy, bakery_drinks, household, car, health, other.
- إذا لم تتضح الكمية فاجعلها 1.
- استخرج العملة الصحيحة من الفاتورة (KWD أو EGP أو SAR أو AED أو USD).
- لا تخترع أصنافاً غير موجودة في الفاتورة.`;

const RECEIPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    merchant: { type: Type.STRING },
    date: { type: Type.STRING },
    currency: { type: Type.STRING },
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

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'خدمة قراءة الفواتير غير مفعّلة على الخادم حالياً (مفتاح GEMINI_API_KEY غير مضبوط).',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }

  const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const rawBase64 = typeof body?.dataBase64 === 'string' ? body.dataBase64.trim() : '';
  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, 'KWD');

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return res.status(400).json({ error: 'نوع الملف غير مدعوم. ارفع صورة أو ملف PDF.' });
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
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: cleanBase64 } },
            { text: `اقرأ هذه الفاتورة واستخرج المتجر والتاريخ والعملة (الافتراضية ${defaultCurrency}) والإجمالي وكل البنود المفصلة.` },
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

    const computedTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    const rawTotal = Number(parsed.total);
    const total = Number.isFinite(rawTotal) && rawTotal > 0
      ? Math.round(rawTotal * 1000) / 1000
      : Math.round(computedTotal * 1000) / 1000;

    return res.status(200).json({ merchant, date, currency, total, items });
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
