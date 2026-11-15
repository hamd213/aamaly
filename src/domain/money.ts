export type CurrencyCode = 'KWD' | 'EGP' | 'USD' | 'EUR' | 'SAR';

const CURRENCY_SCALE: Record<CurrencyCode, number> = {
  KWD: 3,
  EGP: 2,
  USD: 2,
  EUR: 2,
  SAR: 2,
};

const RATE_SCALE = 1_000_000_000n;

export function currencyScale(currency: CurrencyCode): number {
  return CURRENCY_SCALE[currency];
}

/** Parse a user-entered decimal string without passing through binary floating point. */
export function parseMoney(value: string, currency: CurrencyCode): bigint {
  const normalized = value.trim().replace(/,/g, '');
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) throw new Error('Enter a valid decimal amount.');

  const [, sign, whole, fraction = ''] = match;
  const scale = currencyScale(currency);
  if (fraction.length > scale) {
    throw new Error(`${currency} supports up to ${scale} decimal places.`);
  }

  const factor = 10n ** BigInt(scale);
  const fractionalMinor = BigInt((fraction + '0'.repeat(scale)).slice(0, scale) || '0');
  const absolute = BigInt(whole) * factor + fractionalMinor;
  return sign === '-' ? -absolute : absolute;
}

export function formatMoney(minor: bigint, currency: CurrencyCode): string {
  const scale = currencyScale(currency);
  const factor = 10n ** BigInt(scale);
  const absolute = minor < 0n ? -minor : minor;
  const whole = absolute / factor;
  const fraction = (absolute % factor).toString().padStart(scale, '0');
  return `${minor < 0n ? '-' : ''}${whole.toString()}.${fraction} ${currency}`;
}

export function addMoney(values: readonly bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}

function parseRate(value: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(value.trim());
  if (!match) throw new Error('Exchange rate must be a positive decimal with up to 9 places.');
  const [, whole, fraction = ''] = match;
  const rate = BigInt(whole) * RATE_SCALE + BigInt((fraction + '0'.repeat(9)).slice(0, 9));
  if (rate <= 0n) throw new Error('Exchange rate must be positive.');
  return rate;
}

function roundedDivision(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Invalid conversion denominator.');
  const sign = numerator < 0n ? -1n : 1n;
  const absolute = numerator < 0n ? -numerator : numerator;
  return sign * ((absolute + denominator / 2n) / denominator);
}

/**
 * Convert using a quote expressed as base-currency major units per one major unit
 * of the non-base currency. Cross conversions require two quotes and are rejected.
 */
export function convertMinor(
  amountMinor: bigint,
  from: CurrencyCode,
  to: CurrencyCode,
  rateToBase: string,
  baseCurrency: CurrencyCode,
): bigint {
  if (from === to) return amountMinor;
  if (from !== baseCurrency && to !== baseCurrency) {
    throw new Error('Cross-currency conversion requires a base-currency rate for each side.');
  }

  const rate = parseRate(rateToBase);
  const baseScale = 10n ** BigInt(currencyScale(baseCurrency));
  if (to === baseCurrency) {
    const fromScale = 10n ** BigInt(currencyScale(from));
    return roundedDivision(amountMinor * rate * baseScale, fromScale * RATE_SCALE);
  }

  const toScale = 10n ** BigInt(currencyScale(to));
  return roundedDivision(amountMinor * RATE_SCALE * toScale, baseScale * rate);
}
