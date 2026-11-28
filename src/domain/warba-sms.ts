export type WarbaSmsDirection = 'debit' | 'credit';

export interface WarbaSmsTransaction {
  bank: 'warba';
  direction: WarbaSmsDirection;
  amount: number;
  currency: 'KWD';
  availableBalance: number | null;
  accountSuffix: string | null;
  description: string;
  rawMessage: string;
  fingerprint: string;
}

const normalizeDigits = (value: string): string => value
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/٫/g, '.')
  .replace(/٬/g, ',');

const parseAmount = (value: string): number | null => {
  const normalized = normalizeDigits(value).replace(/,/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const fingerprintMessage = (message: string): string => {
  // Stable non-cryptographic fingerprint for local duplicate detection.
  let hash = 2166136261;
  for (const char of normalizeDigits(message).replace(/\\s+/g, ' ').trim()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `warba-${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

/** Parses the Arabic/English Warba SMS formats confirmed by the user. */
export function parseWarbaSms(rawMessage: string): WarbaSmsTransaction | null {
  const message = normalizeDigits(rawMessage).replace(/\u00a0/g, ' ').trim();
  if (!message || !/(?:وربة|warba|ومض|\bxx\d{3,}\b)/i.test(message)) return null;

  const isDebit = /خصم|شراء|سحب|دفع/i.test(message);
  const isCredit = /إيداع|ايداع|تحويل\s*وارد|إيداع\s*ومض|ايداع\s*ومض/i.test(message);
  if (isDebit === isCredit) return null;

  const amountMatch = message.match(/(?:مبلغ\s*)?([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,3})?)\s*(?:KD|د\.ك|KWD)/i)
    ?? message.match(/(?:خصم|إيداع|ايداع)\s*([0-9]+(?:\.[0-9]{1,3})?)\s*(?:KD|د\.ك|KWD)/i);
  if (!amountMatch) return null;
  const amount = parseAmount(amountMatch[1]);
  if (amount === null) return null;

  const balanceMatch = message.match(/(?:الرصيد\s*(?:المتوفر)?|available\s*balance)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,3})?)\s*(?:KD|د\.ك|KWD)?/i);
  const availableBalance = balanceMatch ? parseAmount(balanceMatch[1]) : null;
  const accountMatch = message.match(/xx\s*(\d{3,})/i);
  const accountSuffix = accountMatch ? accountMatch[1] : null;

  let description = message
    .replace(/(?:مبلغ\s*)?[0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,3})?\s*(?:KD|د\.ك|KWD)/ig, ' ')
    .replace(/(?:الرصيد\s*(?:المتوفر)?|available\s*balance)\s*[0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,3})?\s*(?:KD|د\.ك|KWD)?/ig, ' ')
    .replace(/\bxx\s*\d{3,}\b/ig, ' ')
    .replace(/\b(?:خصم|إيداع|ايداع|حساب|مبلغ|الرصيد|المتوفر|KD|KWD)\b|د\.ك/ig, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!description) description = isDebit ? 'خصم من حساب وربة' : 'إيداع في حساب وربة';

  return {
    bank: 'warba',
    direction: isDebit ? 'debit' : 'credit',
    amount,
    currency: 'KWD',
    availableBalance,
    accountSuffix,
    description,
    rawMessage,
    fingerprint: fingerprintMessage(rawMessage),
  };
}
