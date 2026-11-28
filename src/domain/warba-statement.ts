export type WarbaStatementTransaction = {
  date: string; description: string; debit: number; credit: number; balance: number;
  direction: 'debit' | 'credit'; amount: number; fingerprint: string;
};
export type WarbaStatement = {
  accountNumber: string; currency: string; fromDate: string; toDate: string;
  openingBalance: number; closingBalance: number; totalDebit: number; totalCredit: number;
  transactions: WarbaStatementTransaction[]; reconciled: boolean; difference: number;
};
const normalizeDigits = (value: string) => value
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const amountValue = (value: string) => {
  const parsed = Number(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};
const moneyToken = /(?:^|\s)(-|[\d,]+\.\d{2,3})(?=\s|$)/g;
const datePattern = /^(\d{2})[-/](\d{2})[-/](\d{4})\b/;
function readLabelNumber(text: string, label: string): number | null {
  const match = text.match(new RegExp(label + '\\s*:?\\s*([\\d,]+\\.\\d{2,3})', 'i'));
  return match ? amountValue(match[1]) : null;
}
function readLabelText(text: string, label: string): string {
  const match = text.match(new RegExp(label + '\\s*:?\\s*([A-Z0-9]+)', 'i'));
  return match ? match[1] : '';
}
function fingerprint(row: Omit<WarbaStatementTransaction, 'fingerprint'>): string {
  const normalized = row.description.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return ['warba-pdf', row.date, row.debit.toFixed(3), row.credit.toFixed(3), row.balance.toFixed(3), normalized].join('|');
}
export function parseWarbaStatementPages(pages: string[]): WarbaStatement | null {
  const allText = normalizeDigits(pages.join('\n'));
  if (!/warba\s+bank/i.test(allText) && !/statement/i.test(allText)) return null;
  const openingBalance = readLabelNumber(allText, 'Opening Balance');
  const closingBalance = readLabelNumber(allText, 'Closing Balance');
  const totalDebit = readLabelNumber(allText, 'Total Debit');
  const totalCredit = readLabelNumber(allText, 'Total Credit');
  if (openingBalance === null || closingBalance === null || totalDebit === null || totalCredit === null) return null;
  const accountNumber = readLabelText(allText, 'Account\\s+(?:No\\.?|Number)');
  const currencyMatch = allText.match(/Currency\s*:?\s*([A-Z]{3})/i);
  const dateRange = allText.match(/From\s+(\d{2}[-/]\d{2}[-/]\d{4})[\s\S]{0,100}?To\s+(\d{2}[-/]\d{2}[-/]\d{4})/i);
  const fromDate = dateRange ? dateRange[1].replace(/(\d{2})[-/](\d{2})[-/](\d{4})/, '$3-$2-$1') : '';
  const toDate = dateRange ? dateRange[2].replace(/(\d{2})[-/](\d{2})[-/](\d{4})/, '$3-$2-$1') : '';
  const transactions: WarbaStatementTransaction[] = [];
  let current: { date: string; debit: number; credit: number; balance: number; description: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const description = current.description.join(' ').replace(/\s+/g, ' ').trim();
    if ((current.debit > 0) !== (current.credit > 0) && current.balance >= 0) {
      const base = {
        date: current.date, description: description || (current.debit > 0 ? 'Bank debit' : 'Bank credit'),
        debit: current.debit, credit: current.credit, balance: current.balance,
        direction: current.debit > 0 ? 'debit' as const : 'credit' as const,
        amount: current.debit > 0 ? current.debit : current.credit,
      };
      transactions.push({ ...base, fingerprint: fingerprint(base) });
    }
    current = null;
  };
  for (const page of pages) {
    for (const rawLine of normalizeDigits(page).split(/\r?\n/)) {
      const line = rawLine.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      const dateMatch = line.match(datePattern);
      if (dateMatch) {
        const rest = line.slice(dateMatch[0].length).trim();
        const tokens = [...rest.matchAll(moneyToken)].map(match => match[1]);
        if (tokens.length >= 3) {
          flush();
          const firstToken = rest.search(/(?:^|\s)(?:-|[\d,]+\.\d{2,3})(?=\s|$)/);
          const prefix = firstToken >= 0 ? rest.slice(0, firstToken).trim() : '';
          current = {
            date: dateMatch[3] + '-' + dateMatch[2] + '-' + dateMatch[1],
            debit: tokens[0] === '-' ? 0 : amountValue(tokens[0]),
            credit: tokens[1] === '-' ? 0 : amountValue(tokens[1]),
            balance: amountValue(tokens[2]),
            description: prefix ? [prefix] : [],
          };
          continue;
        }
      }
      if (!current || /^(?:page\s+\d+|total\b|date\s+description|thank you|statement of your account)/i.test(line)) continue;
      if (/^card no:/i.test(line)) continue;
      current.description.push(line);
    }
  }
  flush();
  const difference = Number((openingBalance + totalCredit - totalDebit - closingBalance).toFixed(3));
  const extractedDebit = Number(transactions.reduce((sum, row) => sum + row.debit, 0).toFixed(3));
  const extractedCredit = Number(transactions.reduce((sum, row) => sum + row.credit, 0).toFixed(3));
  const allRowsMatchTotals = Math.abs(extractedDebit - totalDebit) <= 0.001 && Math.abs(extractedCredit - totalCredit) <= 0.001;
  return {
    accountNumber, currency: currencyMatch ? currencyMatch[1].toUpperCase() : 'KWD',
    fromDate, toDate, openingBalance, closingBalance, totalDebit, totalCredit,
    transactions, reconciled: Math.abs(difference) <= 0.001 && allRowsMatchTotals && transactions.length > 0, difference,
  };
}
