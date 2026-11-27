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
    total: {
      type: Type.NUMBER,
      description: "Total receipt amount",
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

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 10;
const AUTH_TIMEOUT_MS = 10_000;
const requestWindows = new Map<string, { startedAt: number; count: number }>();

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

function json(body: Record<string, unknown>, status = 200, origin?: string | null) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function allowRequest(key: string) {
  const now = Date.now();
  if (requestWindows.size > 500) {
    for (const [entryKey, entry] of requestWindows.entries()) {
      if (now - entry.startedAt >= WINDOW_MS) requestWindows.delete(entryKey);
    }
  }
  const current = requestWindows.get(key);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestWindows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= MAX_REQUESTS_PER_WINDOW) return false;
  current.count += 1;
  return true;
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

  if (!allowRequest(user.id)) {
    return json(
      { error: "تجاوزت عدد محاولات قراءة الفواتير مؤقتًا. انتظر دقيقة ثم حاول." },
      429,
      origin,
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "تعذر قراءة بيانات الفاتورة المرسلة." }, 400, origin);
  }

  const rawMime = typeof body?.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "";
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const rawBase64 = typeof body?.dataBase64 === "string" ? body.dataBase64.trim() : "";
  const defaultCurrency = sanitizeCurrency(body?.defaultCurrency, "KWD");

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return json(
      { error: "نوع الملف غير مدعوم. ارفع صورة (JPG/PNG/WEBP/HEIC) أو ملف PDF." },
      400,
      origin,
    );
  }

  const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, "");
  if (!cleanBase64 || cleanBase64.length < 32) {
    return json({ error: "الملف المرفق فارغ أو غير صالح." }, 400, origin);
  }
  if (cleanBase64.length > 14_000_000) {
    return json(
      { error: "حجم الفاتورة كبير جداً. يرجى تقليل حجم الملف أو الصورة." },
      413,
      origin,
    );
  }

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
            text: `اقرأ هذه الفاتورة بالكامل واستخرج اسم المتجر، التاريخ، العملة (الافتراضية ${defaultCurrency} إذا لم تذكر)، الإجمالي، وجميع البنود المفصلة (مثل زيت، سكر، خضار، منظفات، بنزين، صيانة سيارة...) بدقة.`,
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

    const computedTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    const rawTotal = Number(parsed.total);
    const total =
      Number.isFinite(rawTotal) && rawTotal > 0
        ? Math.round(rawTotal * 1000) / 1000
        : Math.round(computedTotal * 1000) / 1000;

    return json({ merchant, date, currency, total, items }, 200, origin);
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
