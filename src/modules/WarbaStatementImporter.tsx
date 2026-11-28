import { useState } from 'react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { FileUp, LoaderCircle, ShieldCheck, Upload } from 'lucide-react';
import { parseWarbaStatementPages, type WarbaStatement, type WarbaStatementTransaction } from '../domain/warba-statement';
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
type Props = { language: 'ar' | 'en'; accounts: Array<{ id: string; title: string; accountNumber?: string }>; onImport: (statement: WarbaStatement, selectedAccountId?: string) => { added: number; accountCreated: boolean; accountUpdated: boolean; message?: string } };
function extractPageLines(items: unknown[]): string {
  const groups: Array<{ y: number; parts: Array<{ x: number; text: string }> }> = [];
  for (const raw of items) {
    const item = raw as { str?: string; transform?: number[] };
    if (!item.str?.trim() || !item.transform) continue;
    const x = item.transform[4] ?? 0;
    const y = Math.round((item.transform[5] ?? 0) * 2) / 2;
    let group = groups.find(entry => Math.abs(entry.y - y) <= 1);
    if (!group) { group = { y, parts: [] }; groups.push(group); }
    group.parts.push({ x, text: item.str.trim() });
  }
  return groups.sort((a, b) => b.y - a.y)
    .map(group => group.parts.sort((a, b) => a.x - b.x).map(part => part.text).join(' ')).join('\n');
}
const fmt = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
export default function WarbaStatementImporter({ language, accounts, onImport }: Props) {
  const ar = language === 'ar';
  const [busy, setBusy] = useState(false);
  const [statement, setStatement] = useState<WarbaStatement | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [fileName, setFileName] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const t = (a: string, e: string) => ar ? a : e;
  const readFile = async (file?: File) => {
    if (!file) return;
    setBusy(true); setError(''); setResult(''); setStatement(null); setFileName(file.name); setSelectedAccountId('');
    try {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) throw new Error('pdf-only');
      if (file.size > 25 * 1024 * 1024) throw new Error('too-large');
      const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      if (pdf.numPages > 100) throw new Error('too-many-pages');
      const pages: string[] = [];
      for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const content = await page.getTextContent();
        pages.push(extractPageLines(content.items as unknown[]));
      }
      const parsed = parseWarbaStatementPages(pages);
      if (!parsed) throw new Error('unrecognized');
      if (parsed.currency !== 'KWD') throw new Error('currency');
      setStatement(parsed);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      const messages: Record<string, string> = {
        'pdf-only': t('اختار ملف PDF صادر من البنك.','Choose a bank-issued PDF file.'),
        'too-large': t('حجم الملف أكبر من 25 ميجابايت.','The file exceeds 25 MB.'),
        'too-many-pages': t('عدد صفحات الملف أكبر من الحد المسموح.','The PDF has too many pages.'),
        'unrecognized': t('لم أتعرف على تنسيق كشف وربة. لم يتم استيراد أي بيانات.','This Warba statement format was not recognized. Nothing was imported.'),
        'currency': t('الكشف ليس بالدينار الكويتي.','The statement is not in KWD.'),
      };
      setError(messages[message] || t('تعذر قراءة الملف. تأكد أنه كشف PDF غير محمي بكلمة مرور.','Could not read the PDF. Make sure it is not password-protected.'));
    } finally { setBusy(false); }
  };
  return <section className="fc-panel" style={{ marginBottom: 16 }}>
    <div className="fc-panel-head"><div>
      <h2>{t('استيراد كشف حساب PDF','Import bank statement PDF')}</h2>
      <p className="fc-panel-sub">{t('ارفع كشف وربة الأصلي. تتم القراءة داخل الجهاز، وتظهر الحركات للمراجعة قبل إضافتها.','Upload the original Warba statement. The PDF is read on-device and transactions are reviewed before import.')}</p>
    </div></div>
    <label className="aw-commitment-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: busy ? 'wait' : 'pointer' }}>
      {busy ? <LoaderCircle size={16} className="animate-spin"/> : <FileUp size={16}/>}
      {busy ? t('جارٍ قراءة الكشف...','Reading statement...') : t('اختيار ملف PDF','Choose PDF file')}
      <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => void readFile(event.target.files?.[0])} style={{ display: 'none' }}/>
    </label>
    {fileName && <p className="fc-panel-sub" style={{ marginTop: 8 }}>{fileName}</p>}
    {error && <p className="fc-panel-sub" role="alert" style={{ marginTop: 10, color: 'var(--aw-danger, #b42318)' }}>{error}</p>}
    {statement && <>
      <div className="fc-metrics-grid" style={{ marginTop: 14 }}>
        <div><small>{t('الرصيد الافتتاحي','Opening balance')}</small><strong dir="ltr">{fmt(statement.openingBalance)} KWD</strong></div>
        <div><small>{t('الرصيد الختامي','Closing balance')}</small><strong dir="ltr">{fmt(statement.closingBalance)} KWD</strong></div>
        <div><small>{t('إجمالي المدين','Total debit')}</small><strong dir="ltr">{fmt(statement.totalDebit)} KWD</strong></div>
        <div><small>{t('إجمالي الدائن','Total credit')}</small><strong dir="ltr">{fmt(statement.totalCredit)} KWD</strong></div>
      </div>
      <p className="fc-panel-sub" style={{ marginTop: 10 }}>{t('الحساب: ','Account: ')}{statement.accountNumber ? '•••• ' + statement.accountNumber.replace(/\D/g, '').slice(-4) : t('رقم الحساب غير واضح','Account number not detected')}{' · '}{t('عدد الحركات: ','Transactions: ')}{statement.transactions.length}{' · '}{statement.fromDate} — {statement.toDate}</p>
      {accounts.length > 0 && <label style={{ display: 'block', marginTop: 12 }}>{t('اختيار حساب موجود (اختياري إذا كان رقم الحساب واضحًا)','Choose an existing account (optional when the account number is clear)')}<select value={selectedAccountId} onChange={event => setSelectedAccountId(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 6, minHeight: 42, padding: 8, borderRadius: 10, border: '1px solid var(--aw-border, #d8d0d5)', background: 'var(--aw-surface, #fff)', color: 'inherit' }}><option value="">{t('تحديد تلقائي من رقم الحساب / إنشاء حساب جديد','Auto-match by account number / create a new account')}</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.title}{account.accountNumber ? ' · •••• ' + account.accountNumber : ''}</option>)}</select></label>}
      <p className="fc-panel-sub" role="status" style={{ color: statement.reconciled ? 'var(--aw-success, #16804a)' : 'var(--aw-danger, #b42318)' }}>
        {statement.reconciled ? <><ShieldCheck size={15} style={{ verticalAlign: 'middle' }}/> {t('مطابقة الرصيد ناجحة','Balance reconciliation passed')}</> : t('الرصيد أو إجماليات الحركات غير متطابقة؛ لن نسمح بالاستيراد.','Statement totals do not reconcile; import is disabled.')}
      </p>
      <div className="fc-table-wrap" style={{ marginTop: 12, maxHeight: 320, overflow: 'auto' }}>
        <table><thead><tr><th>{t('التاريخ','Date')}</th><th>{t('البيان','Description')}</th><th>{t('مدين','Debit')}</th><th>{t('دائن','Credit')}</th><th>{t('الرصيد','Balance')}</th></tr></thead>
          <tbody>{statement.transactions.map((row, index) => <tr key={row.fingerprint + index}>
            <td>{row.date}</td><td>{row.description}</td><td dir="ltr">{row.debit ? fmt(row.debit) : '—'}</td><td dir="ltr">{row.credit ? fmt(row.credit) : '—'}</td><td dir="ltr">{fmt(row.balance)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button type="button" className="aw-primary" disabled={!statement.reconciled || busy} style={{ marginTop: 12 }} onClick={() => {
        const imported = onImport(statement, selectedAccountId || undefined);
        setResult(imported.message || (imported.accountCreated ? t('تم إنشاء حساب وربة وإضافة ','Created a Warba account and imported ') : imported.accountUpdated ? t('تم استكمال بيانات حساب وربة وإضافة ','Completed missing Warba account details and imported ') : t('تم تحديث الحركات في حساب وربة: ','Updated transactions in the Warba account: ')) + imported.added + t(' حركة جديدة. تم تجاهل الحركات المسجلة مسبقًا.',' new transactions. Previously recorded entries were skipped.'));
        if (!imported.message) setStatement(null);
      }}><Upload size={16}/>{t('تأكيد استيراد الحركات','Confirm transaction import')}</button>
    </>}
    {result && <p className="fc-panel-sub" role="status" style={{ marginTop: 10 }}>{result}</p>}
  </section>;
}
