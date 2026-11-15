export type CurrencyCode = 'KWD' | 'EGP' | 'USD' | 'EUR' | 'SAR';

const CURRENCY_SCALE: Record<CurrencyCode, number> = {
  KWD: 3,
  EGP: 2,
  USD: 2,
  EUR: 2,
  SAR: 2,
};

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

export function convertMinor(
  amountMinor: bigint,
  from: CurrencyCode,
  to: CurrencyCode,
  rateToBase: string,
  baseCurrency: CurrencyCode,
): bigint {
  if (from === to) return amountMinor;
  const rate = Number(rateToBase);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Exchange rate must be positive.');

  const fromScale = currencyScale(from);
  const toScale = currencyScale(to);
  const baseScale = currencyScale(baseCurrency);
  const amountMajor = Number(amountMinor) / 10 ** fromScale;
  const convertedMajor = from === baseCurrency
    ? amountMajor / rate
    : to === baseCurrency
      ? amountMajor * rate
      : (() => { throw new Error('Cross-currency conversion requires a base-currency rate for each side.'); })();

  return BigInt(Math.round(convertedMajor * 10 ** toScale));
}
