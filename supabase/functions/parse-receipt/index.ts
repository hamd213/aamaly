import { GoogleGenAI, Type } from "npm:@google/genai";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

const VALID_CATEGORIES = new Set([
  "groceries",
  "produce",
  "meat_dairy",
  "bakery_drinks",
  "household",
  "car",
  "health",
  "other",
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
- استخرج الإجمالي الفرعي قبل الخصم (subtotal)، وإجمالي الخصم أو التخفيض كقيمة موجبة (discount)، والمبلغ النهائي المدفوع فعلياً بعد الخصم والضريبة (total = Net Total / Grand Total / Amount Paid / الصافي المدفوع).
- إذا وجد خصم أو كوبون في الفاتورة، لا تضع المبلغ قبل الخصم في total؛ ضع الصافي النهائي المدفوع فعلياً بعد الخصم.
- استخرج العملة الصحيحة من الفاتورة (KWD أو EGP أو SAR أو AED أو USD). إذا كانت الفاتورة بـ د.ك أو KD أو فلس فهي KWD، وإذا كانت بـ ج.م أو جنيه فهي EGP.
- لا تخترع أصنافاً غير موجودة في الفاتورة.`;

const RECEIPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    merchant: {
      type: Type.STRING,
      description: "Store, supermarket, fuel station, or vendor name",
    },
    date: {
      type: Type.STRING,
      description: "Receipt date in YYYY-MM-DD format if visible, otherwise empty string",
    },
    currency: {
      type: Type.STRING,
      description: "Currency code: KWD, EGP, SAR, AED, or USD",
    },
    subtotal: {
      type: Type.NUMBER,
      description: "Subtotal before discounts (0 if unavailable)",
    },
    discount: {
      type: Type.NUMBER,
      description: "Total positive discount / coupon amount deducted (0 if none)",
    },
    total: {
      type: Type.NUMBER,
      description: "Net final total actually paid after discounts",
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: "Clear item name in Arabic (or bilingual)",
          },
          category: {
            type: Type.STRING,
            description:
              "One of: groceries, produce, meat_dairy, bakery_drinks, household, car, health, other",
          },
          quantity: {
            type: Type.NUMBER,
            description: "Quantity purchased (default 1)",
          },
          unitPrice: {
            type: Type.NUMBER,
            description: "Price per single unit",
          },
          totalPrice: {
            type: Type.NUMBER,
            description: "Line total amount",
          },
        },
        required: ["name", "category", "quantity", "totalPrice"],
      },
    },
  },
  required: ["merchant", "currency", "total", "items"],
};

const AUTH_TIMEOUT_MS = 10_000;

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};


const RENAME_SYSTEM_INSTRUCTION = `أنت مساعد طلبات بيت. المستخدم يلصق قائمة طلبات بيت مكتوبة بسرعة أو منسوخة من محادثة.
مهمتك إعادة تسمية كل طلب باسم عربي واضح ومختصر ومهذب (مثال: "لبن" تصبح "حليب"، "٢ كيلو طماطم" تصبح name="طماطم" وquantity=2).
القواعد: كل طلب عنصر مستقل وافصل المتلزق، احتفظ بالأصل في original، الكمية رقم فقط، صنّف ضمن groceries, produce, meat_dairy, bakery_drinks, household, car, health, other، لا تخترع ولا تحذف.`;
const RENAME_SCHEMA = {
  type: Type.OBJECT,
  properties: { items: { type: Type.ARRAY, items: { type: Type.OBJECT,
    properties: { name: { type: Type.STRING }, original: { type: Type.STRING }, category: { type: Type.STRING }, quantity: { type: Type.NUMBER } },
    required: ["name", "original", "category", "quantity"] } } },
  required: ["items"],
};

function sanitizeCategory(raw: unknown): string {
  const normalized = String(raw ?? "").trim().toLowerCase();
  if (VALID_CATEGORIES.has(normalized)) return normalized;
  if (/car|fuel|petrol|gas|بنزين|سيارة|وقود|صيانة|غسيل|إطار/.test(normalized)) return "car";
  if (/produce|veg|fruit|خضار|فاكه/.test(normalized)) return "produce";
  if (/meat|dairy|chicken|fish|لحم|لحوم|دجاج|سمك|لبن|حليب|جبن|بيض/.test(normalized)) return "meat_dairy";
  if (/bakery|bread|drink|water|خبز|مخبوز|عصير|مشروب|مياه/.test(normalized)) return "bakery_drinks";
  if (/clean|home|house|منظف|منزل|بيت|مناديل/.test(normalized)) return "household";
  if (/health|pharm|med|صيدل|دواء|صح/.test(normalized)) return "health";
  if (/grocer|oil|sugar|rice|تموين|مطبخ|زيت|سكر|أرز/.test(normalized)) return "groceries";
  return "other";
}

function sanitizeCurrency(raw: unknown, fallback = "KWD"): string {
  const code = String(raw ?? "").trim().toUpperCase();
  if (["KWD", "EGP", "SAR", "AED", "USD"].includes(code)) return code;
  if (/KD|د\.ك|دينار/.test(code)) return "KWD";
  if (/LE|EGP|ج\.م|جنيه/.test(code)) return "EGP";
  return fallback;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const RATE_LIMIT_TIMEOUT_MS = 5_000;
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"]);

function detectMagicBytesMime(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 12) return null;
  // PDF: "%PDF-1." or "%PDF-2."
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d &&
    (bytes[5] === 0x31 || bytes[5] === 0x32) &&
    bytes[6] === 0x2e
  ) {
    return "application/pdf";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF followed by valid marker
  if (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    ((bytes[3] >= 0xe0 && bytes[3] <= 0xef) ||
      bytes[3] === 0xdb ||
      bytes[3] === 0xc0 ||
      bytes[3] === 0xc2 ||
      bytes[3] === 0xfe ||
      bytes[3] === 0xdd)
  ) {
    return "image/jpeg";
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  // HEIC / HEIF ISO BMFF: .... "ftyp" <brand>
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (HEIF_BRANDS.has(brand)) {
      return brand.startsWith("hei") || brand.startsWith("hev") ? "image/heic" : "image/heif";
    }
  }
  return null;
}

function validateReceiptUpload(
  rawBase64Input: unknown,
  rawMimeInput: unknown,
): { ok: true; mimeType: string; cleanBase64: string } | { ok: false; status: number; error: string } {
  const rawMime = typeof rawMimeInput === "string" ? rawMimeInput.trim().toLowerCase() : "";
  const declaredMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      status: 400,
      error: "نوع الملف غير مدعوم. ارفع صورة (JPG/PNG/WEBP/HEIC) أو ملف PDF.",
    };
  }
  if (typeof rawBase64Input !== "string") {
    return { ok: false, status: 400, error: "الملف المرفق فارغ أو غير صالح." };
  }
  const cleanBase64 = rawBase64Input
    .trim()
    .replace(/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i, "")
    .replace(/[\r\n]+/g, "");
  // Validate size BEFORE decoding
  if (!cleanBase64 || cleanBase64.length < 32) {
    return { ok: false, status: 400, error: "الملف المرفق فارغ أو غير صالح." };
  }
  if (cleanBase64.length > 14_000_000) {
    return { ok: false, status: 413, error: "حجم الفاتورة كبير جداً. يرجى تقليل حجم الملف أو الصورة." };
  }
  if (cleanBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return { ok: false, status: 400, error: "تنسيق الملف المرفق (Base64) غير صالح أو تالف." };
  }
  let headerBytes: Uint8Array;
  try {
    const binary = atob(cleanBase64.slice(0, 64));
    headerBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      headerBytes[i] = binary.charCodeAt(i);
    }
  } catch {
    return { ok: false, status: 400, error: "تعذر فك ترميز الملف المرفق." };
  }
  const detectedMime = detectMagicBytesMime(headerBytes);
  if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
    return { ok: false, status: 400, error: "محتوى الملف لا يطابق صورة أو ملف PDF صالحاً." };
  }
  const compatible =
    declaredMime === detectedMime ||
    ((declaredMime === "image/heic" || declaredMime === "image/heif") &&
      (detectedMime === "image/heic" || detectedMime === "image/heif"));
  if (!compatible) {
    return { ok: false, status: 400, error: "نوع الملف المرسل لا يطابق توقيع المحتوى الفعلي." };
  }
  return { ok: true, mimeType: detectedMime, cleanBase64 };
}

function json(
  body: Record<string, unknown>,
  status = 200,
  origin?: string | null,
  extraHeaders?: Record<string, string>,
) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
  }
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function consumeDistributedRateLimit(
  supabaseUrl: string,
  supabaseApiKey: string,
  accessToken: string,
  action: "parse_receipt",
): Promise<{ ok: true } | { ok: false; status: number; error: string; retryAfterSeconds?: number }> {
  try {
    const response = await fetchWithTimeout(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/consume_rate_limit`,
      {
        method: "POST",
        headers: {
          apikey: supabaseApiKey,
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_action: action }),
      },
      RATE_LIMIT_TIMEOUT_MS,
    );
    if (!response.ok) {
      return { ok: false, status: 503, error: "تعذر التحقق من حد الاستخدام حاليًا. حاول لاحقًا." };
    }
    const payload = await response.json();
    const row = Array.isArray(payload) ? payload[0] : payload;
    if (!row || typeof row.allowed !== "boolean") {
      return { ok: false, status: 503, error: "استجابة خدمة حد الاستخدام غير صالحة." };
    }
    if (!row.allowed) {
      const retryAfterSeconds = Math.max(1, Math.min(3600, Math.ceil(Number(row.retry_after_seconds) || 60)));
      return {
        ok: false,
        status: 429,
        retryAfterSeconds,
        error: "تجاوزت عدد محاولات قراءة الفواتير مؤقتًا. انتظر دقيقة ثم حاول.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 503, error: "خدمة التحقق من حد الاستخدام غير متاحة مؤقتًا." };
  }
}

const RETRYABLE_GEMINI_STATUSES = new Set([429, 500, 502, 503, 504]);
const PRIMARY_MAX_ATTEMPTS = 1;
const FALLBACK_MAX_ATTEMPTS = 1;

function isTransientGeminiError(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status && RETRYABLE_GEMINI_STATUSES.has(status)) return true;
  if (!error || typeof error !== "object") return false;
  const value = error as { name?: unknown; message?: unknown };
  const name = String(value.name ?? "").toLowerCase();
  const message = String(value.message ?? "").toLowerCase();
  return name.includes("abort") || name.includes("timeout") || message.includes("timeout") || message.includes("timed out");
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
    error?: { code?: unknown };
  };
  for (const candidate of [value.status, value.statusCode, value.response?.status, value.error?.code]) {
    const status = Number(candidate);
    if (Number.isInteger(status) && status >= 100 && status <= 599) return status;
  }
  return undefined;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithRetryAndFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  fallbackModel: string,
  contents: Parameters<typeof ai.models.generateContent>[0]["contents"],
  config: Parameters<typeof ai.models.generateContent>[0]["config"],
) {
  const runModel = async (model: string, maxAttempts: number) => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await ai.models.generateContent({ model, contents, config });
      } catch (error) {
        lastError = error;
        const status = getHttpStatus(error);
        if (!isTransientGeminiError(error) || attempt === maxAttempts) {
          throw error;
        }
        const baseDelay = 700 * (2 ** (attempt - 1));
        const jitter = Math.floor(Math.random() * 300);
        console.warn(
          `[parse-receipt] Gemini model ${model} returned ${status}; retry ${attempt}/${maxAttempts - 1} in ${baseDelay + jitter}ms.`,
        );
        await wait(baseDelay + jitter);
      }
    }
    throw lastError;
  };

  try {
    return await runModel(primaryModel, PRIMARY_MAX_ATTEMPTS);
  } catch (primaryError) {
    const status = getHttpStatus(primaryError);
    if (
      !isTransientGeminiError(primaryError) ||
      !fallbackModel ||
      fallbackModel === primaryModel
    ) {
      throw primaryError;
    }
    console.warn(
      `[parse-receipt] Primary model ${primaryModel} remained unavailable (HTTP ${status}); trying fallback model ${fallbackModel}.`,
    );
    try {
      return await runModel(fallbackModel, FALLBACK_MAX_ATTEMPTS);
    } catch (fallbackError) {
      console.error(
        `[parse-receipt] Fallback model ${fallbackModel} also failed (HTTP ${getHttpStatus(fallbackError) ?? "unknown"}).`,
      );
      throw fallbackError;
    }
  }
}

function getSupabaseApiKey() {
  const keys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keys) {
    try {
      const parsed = JSON.parse(keys);
      if (typeof parsed.default === "string") return parsed.default;
    } catch {
      // Fall back to the legacy anon key below.
    }
  }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const extraOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([
    "capacitor://localhost",
    "https://localhost",
    "https://aamaly.vercel.app",
    "http://localhost",
    "http://localhost:3000",
    "http://localhost:5173",
    ...extraOrigins,
  ]);

  if (origin && !allowedOrigins.has(origin)) {
    return json({ error: "مصدر الطلب غير مسموح." }, 403);
  }
  if (req.method === "OPTIONS") return json({}, 200, origin);
  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseApiKey = getSupabaseApiKey();
  const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
  if (!supabaseUrl || !supabaseApiKey) {
    return json({ error: "إعداد التحقق من الحساب غير مكتمل على الخادم." }, 503, origin);
  }
  if (!geminiApiKey) {
    return json(
      { error: "مفتاح قراءة الفواتير (GEMINI_API_KEY) غير مضبوط في Supabase Secrets." },
      503,
      origin,
    );
  }

  const authorization = req.headers.get("authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return json({ error: "سجّل الدخول لاستخدام قراءة الفواتير." }, 401, origin);
  }

  let user: { id?: string };
  try {
    const authResponse = await fetchWithTimeout(
      `${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`,
      {
        method: "GET",
        headers: { apikey: supabaseApiKey, Authorization: `Bearer ${tokenMatch[1]}` },
      },
      AUTH_TIMEOUT_MS,
    );
    if (!authResponse.ok) {
      return json({ error: "انتهت جلسة الدخول. سجّل الدخول مرة أخرى." }, 401, origin);
    }
    user = await authResponse.json();
    if (!user?.id) return json({ error: "تعذر التحقق من حسابك." }, 401, origin);
  } catch {
    return json({ error: "تعذر التحقق من جلسة الدخول حاليًا." }, 503, origin);
  }

  const rateLimit = await consumeDistributedRateLimit(
    supabaseUrl,
    supabaseApiKey,
    tokenMatch[1],
    "parse_receipt",
  );
  if (!rateLimit.ok) {
    return json(
      { error: rateLimit.error },
      rateLimit.status,
      origin,
      rateLimit.retryAfterSeconds ? { "Retry-After": String(rateLimit.retryAfterSeconds) } : undefined,
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "تعذر قراءة بيانات الفاتورة المرسلة." }, 400, origin);
  }

  if (body?.mode === "rename-items") {
    const text = typeof body?.text === "string" ? body.text.trim().slice(0, 8000) : "";
    if (!text) return json({ error: "الصق طلبات البيت الأول." }, 400, origin);
    try {
      const ai = new GoogleGenAI({ apiKey: geminiApiKey, httpOptions: { headers: { "User-Agent": "aistudio-build" }, timeout: 25_000, retryOptions: { attempts: 1 } } });
      const response = await generateWithRetryAndFallback(ai,
        Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite",
        Deno.env.get("GEMINI_FALLBACK_MODEL") || "gemini-3.1-flash-lite",
        [{ role: "user" as const, parts: [{ text: `أعد تسمية طلبات البيت دي:\n${text}` }] }],
        { systemInstruction: RENAME_SYSTEM_INSTRUCTION, responseMimeType: "application/json", responseSchema: RENAME_SCHEMA });
      const rawText = response.text?.trim();
      if (!rawText) return json({ error: "تعذر إعادة تسمية الطلبات حاليًا." }, 502, origin);
      let parsed: { items?: Array<Record<string, unknown>> };
      try { parsed = JSON.parse(rawText); } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        if (!match) return json({ error: "تعذر تحليل استجابة إعادة التسمية." }, 502, origin);
        parsed = JSON.parse(match[0]);
      }
      const items = (Array.isArray(parsed.items) ? parsed.items : []).map((item) => ({
        name: typeof item?.name === "string" ? item.name.trim() : "",
        original: typeof item?.original === "string" ? item.original.trim() : "",
        category: sanitizeCategory(item?.category),
        quantity: Number.isFinite(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1,
      })).filter((item) => item.name.length > 0).slice(0, 100);
      if (!items.length) return json({ error: "لم يتم التعرف على طلبات واضحة." }, 502, origin);
      return json({ items }, 200, origin);
    } catch (error) {
      console.error("[parse-receipt rename] error:", error instanceof Error ? error.message : error);
      return json({ error: "تعذر إعادة تسمية الطلبات حاليًا." }, 502, origin);
    }
  }

  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, "KWD");
  const validatedUpload = validateReceiptUpload(body?.dataBase64, body?.mimeType);
  if (!validatedUpload.ok) {
    return json({ error: validatedUpload.error }, validatedUpload.status, origin);
  }
  const { mimeType, cleanBase64 } = validatedUpload;

  try {
    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
        timeout: 25_000,
        retryOptions: { attempts: 1 },
      },
    });

    const primaryModel = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
    const fallbackModel = Deno.env.get("GEMINI_FALLBACK_MODEL") || "gemini-3.1-flash-lite";
    const requestContents = [
      {
        role: "user" as const,
        parts: [
          {
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          },
          {
            text: `اقرأ هذه الفاتورة بالكامل واستخرج اسم المتجر، التاريخ، العملة (الافتراضية ${defaultCurrency} إذا لم تذكر)، الإجمالي قبل الخصم، قيمة الخصم، المبلغ النهائي المدفوع فعلياً بعد الخصم، وجميع البنود المفصلة بدقة.`,
          },
        ],
      },
    ];
    const requestConfig = {
      systemInstruction: RECEIPT_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: RECEIPT_SCHEMA,
    };
    const response = await generateWithRetryAndFallback(
      ai,
      primaryModel,
      fallbackModel,
      requestContents,
      requestConfig,
    );

    const rawText = response.text?.trim();
    if (!rawText) {
      return json(
        { error: "لم يتمكن النظام من قراءة بنود الفاتورة. تأكد من وضوح الصورة وحاول مرة أخرى." },
        502,
        origin,
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return json(
          { error: "تعذر تحليل استجابة قراءة الفاتورة. حاول بصورة أوضح." },
          502,
          origin,
        );
      }
      parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    }

    const currency = sanitizeCurrency(parsed.currency, defaultCurrency);
    const merchant = typeof parsed.merchant === "string" ? parsed.merchant.trim() : "";
    const rawDate = typeof parsed.date === "string" ? parsed.date.trim() : "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rawItems
      .map((entry) => {
        const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
        const name = typeof item.name === "string" ? item.name.trim() : "";
        const quantity = Number(item.quantity);
        const safeQty =
          Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity * 1000) / 1000 : 1;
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

    const computedTotal = Math.round(items.reduce((sum, item) => sum + item.totalPrice, 0) * 1000) / 1000;
    const rawSubtotal = Number(parsed.subtotal);
    const subtotal =
      Number.isFinite(rawSubtotal) && rawSubtotal > 0
        ? Math.round(rawSubtotal * 1000) / 1000
        : computedTotal;
    const rawDiscount = Math.abs(Number(parsed.discount));
    let discount =
      Number.isFinite(rawDiscount) && rawDiscount > 0 ? Math.round(rawDiscount * 1000) / 1000 : 0;
    const rawTotal = Number(parsed.total);
    let total =
      Number.isFinite(rawTotal) && rawTotal > 0
        ? Math.round(rawTotal * 1000) / 1000
        : Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);

    if (discount > 0 && Math.abs(total - subtotal) <= 0.005 && subtotal > discount) {
      total = Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);
    } else if (discount === 0 && subtotal > total + 0.005) {
      discount = Math.round((subtotal - total) * 1000) / 1000;
    }

    return json({ merchant, date, currency, subtotal, discount, total, items }, 200, origin);
  } catch (error) {
    const status =
      typeof (error as { status?: number })?.status === "number"
        ? (error as { status: number }).status
        : 502;
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[parse-receipt] Gemini API error:", message);
    if (status === 429) {
      return json(
        { error: "تم تجاوز حد الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة." },
        429,
        origin,
      );
    }
    if (status === 401 || status === 403) {
      return json(
        { error: "مفتاح GEMINI_API_KEY في Supabase Secrets غير صالح أو لا يملك الصلاحية." },
        502,
        origin,
      );
    }
    return json(
      { error: "تعذر قراءة الفاتورة حالياً. تأكد من وضوح الصورة أو الملف وحاول مجدداً." },
      502,
      origin,
    );
  }
});
