export const ALLOWED_RECEIPT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export const MIN_RECEIPT_BASE64_LENGTH = 32;
export const MAX_RECEIPT_BASE64_LENGTH = 14_000_000;
const RATE_LIMIT_TIMEOUT_MS = 5_000;

const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis']);

/**
 * Detects the true binary format strictly from the decoded leading magic bytes.
 * Never trusts client-declared MIME types or file extensions.
 */
export function detectMagicBytesMime(bytes) {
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
    return 'application/pdf';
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
    return 'image/png';
  }

  // JPEG: FF D8 FF followed by valid JPEG marker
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
    return 'image/jpeg';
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
    return 'image/webp';
  }

  // HEIC / HEIF ISO BMFF: .... "ftyp" <brand>
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (HEIF_BRANDS.has(brand)) {
      return brand.startsWith('hei') || brand.startsWith('hev') ? 'image/heic' : 'image/heif';
    }
  }

  return null;
}

function isMimeFamilyCompatible(declaredMime, detectedMime) {
  if (declaredMime === detectedMime) return true;
  if (
    (declaredMime === 'image/heic' || declaredMime === 'image/heif') &&
    (detectedMime === 'image/heic' || detectedMime === 'image/heif')
  ) {
    return true;
  }
  return false;
}

/**
 * Validates receipt payload size BEFORE decoding, enforces strict Base64 syntax,
 * inspects decoded magic bytes, and verifies compatibility with the declared MIME type.
 * Returns the server-detected MIME type (never trusting client MIME alone).
 */
export function validateReceiptUpload(rawBase64Input, rawMimeInput) {
  const rawMime = typeof rawMimeInput === 'string' ? rawMimeInput.trim().toLowerCase() : '';
  const declaredMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_RECEIPT_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      status: 400,
      error: 'نوع الملف غير مدعوم. ارفع صورة (JPG/PNG/WEBP/HEIC) أو ملف PDF.',
    };
  }

  if (typeof rawBase64Input !== 'string') {
    return { ok: false, status: 400, error: 'الملف المرفق فارغ أو غير صالح.' };
  }

  const trimmed = rawBase64Input.trim();
  const strippedPrefix = trimmed.replace(/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i, '');
  const cleanBase64 = strippedPrefix.replace(/[\r\n]+/g, '');

  // Check payload bounds BEFORE any Base64 decoding
  if (!cleanBase64 || cleanBase64.length < MIN_RECEIPT_BASE64_LENGTH) {
    return { ok: false, status: 400, error: 'الملف المرفق فارغ أو غير صالح.' };
  }
  if (cleanBase64.length > MAX_RECEIPT_BASE64_LENGTH) {
    return { ok: false, status: 413, error: 'حجم الفاتورة كبير جداً. يرجى تقليل حجم الملف أو الصورة.' };
  }

  // Strict Base64 format check (standard RFC 4648 alphabet, proper padding, length multiple of 4)
  if (cleanBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return { ok: false, status: 400, error: 'تنسيق الملف المرفق (Base64) غير صالح أو تالف.' };
  }

  // Decode only the leading header window (up to 64 Base64 chars = 48 bytes) to verify magic bytes in O(1) memory
  const headerSlice = cleanBase64.slice(0, 64);
  let headerBytes;
  try {
    headerBytes = Buffer.from(headerSlice, 'base64');
  } catch {
    return { ok: false, status: 400, error: 'تعذر فك ترميز الملف المرفق.' };
  }

  if (!headerBytes || headerBytes.length < 12) {
    return { ok: false, status: 400, error: 'الملف المرفق فارغ أو تالف.' };
  }

  const detectedMime = detectMagicBytesMime(headerBytes);
  if (!detectedMime || !ALLOWED_RECEIPT_MIME_TYPES.has(detectedMime)) {
    return {
      ok: false,
      status: 400,
      error: 'محتوى الملف لا يطابق صورة أو ملف PDF صالحاً.',
    };
  }

  if (!isMimeFamilyCompatible(declaredMime, detectedMime)) {
    return {
      ok: false,
      status: 400,
      error: 'نوع الملف المرسل لا يطابق توقيع المحتوى الفعلي.',
    };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    cleanBase64,
  };
}

/**
 * Enforces distributed atomic rate limiting via Supabase PostgreSQL RPC (`consume_rate_limit`).
 * - Derives the user exclusively from the verified Supabase JWT (`auth.uid()` inside PostgreSQL).
 * - Never trusts X-Forwarded-For or caller-supplied user IDs or caller-supplied quotas.
 * - Fails CLOSED (HTTP 503) if the rate-limit store is unreachable, times out, or returns malformed data.
 */
export async function consumeDistributedRateLimit({
  supabaseUrl,
  supabaseKey,
  accessToken,
  action,
  timeoutMs = RATE_LIMIT_TIMEOUT_MS,
}) {
  if (!supabaseUrl || !supabaseKey || !accessToken || !action) {
    return {
      ok: false,
      status: 503,
      error: 'خدمة التحقق من حد الاستخدام غير مكتملة الإعداد حالياً.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/consume_rate_limit`, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_action: action }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        error: 'تعذر التحقق من حد الاستخدام حالياً. أعد المحاولة بعد قليل.',
      };
    }

    const payload = await response.json();
    const row = Array.isArray(payload) ? payload[0] : payload;
    if (!row || typeof row.allowed !== 'boolean') {
      return {
        ok: false,
        status: 503,
        error: 'استجابة خدمة حد الاستخدام غير صالحة. أعد المحاولة لاحقاً.',
      };
    }

    if (!row.allowed) {
      const retryAfterSeconds = Math.max(1, Math.min(3600, Math.ceil(Number(row.retry_after_seconds) || 60)));
      return {
        ok: false,
        status: 429,
        retryAfterSeconds,
        error: 'تجاوزت عدد الطلبات المسموح مؤقتاً. انتظر دقيقة ثم أعد المحاولة.',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'خدمة التحقق من حد الاستخدام غير متاحة مؤقتاً. حاول لاحقاً.',
    };
  } finally {
    clearTimeout(timer);
  }
}
