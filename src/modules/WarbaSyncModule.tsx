import { useMemo, useState } from 'react';
import { Activity, AlertCircle, ArrowDownLeft, ArrowLeftRight, CheckCircle2, CreditCard, Landmark, RefreshCw, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import './warba-sync.css';

type CardKind = 'main' | 'prepaid' | 'credit';
type WarbaCard = { last4: string; kind: CardKind; label: string };
type ParsedMessage = {
  id: string; fingerprint: string; raw: string; receivedAt: string; type: 'purchase' | 'declined' | 'reload' | 'balance' | 'unknown';
  cardLast4: string; cardLabel: string; cardKind: CardKind | 'unknown'; amount?: number; currency?: string;
  merchant?: string; availableBalance?: number; balanceCurrency?: string; status: 'review' | 'saved';
};
const CARDS_KEY = 'aamaly-warba-cards-v1';
const EVENTS_KEY = 'aamaly-warba-events-v1';
const defaults: WarbaCard[] = [
  { last4: '8636', kind: 'main', label: 'الحساب الرئيسي' },
  { last4: '9163', kind: 'prepaid', label: 'بطاقة مسبقة الدفع' },
  { last4: '3262', kind: 'credit', label: 'بطاقة ائتمان' },
];
const readStored = <T,>(key: string, fallback: T): T => {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};
const fingerprint = (value: string) => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(16);
};
const amountFrom = (value?: string) => value ? Number(value.replace(/,/g, '')) : undefined;
function parseWarbaMessage(raw: string, cards: WarbaCard[]): Omit<ParsedMessage, 'id' | 'receivedAt' | 'status'> {
  const text = raw.trim();
  const cardMatch = text.match(/(?:card|credit card|debit card)\\s*x{2,}(\\d{4})/i);
  const cardLast4 = cardMatch?.[1] ?? '';
  const card = cards.find(item => item.last4 === cardLast4);
  const balanceMatch = text.match(/available balance is\\s+([A-Z]{3})\\s+([\\d,]+(?:\\.\\d{1,3})?)/i);
  const purchaseMatch = text.match(/purchase of\\s+([A-Z]{3})\\s+([\\d,]+(?:\\.\\d{1,3})?)/i)
    ?? text.match(/transaction of\\s+([A-Z]{3})\\s+([\\d,]+(?:\\.\\d{1,3})?)/i);
  const merchantMatch = text.match(/\\bat\\s+(.+?)\\s+using\\s+/i);
  const isDeclined = /declined|rejected/i.test(text);
  const isReload = /reload|top[ -]?up|topped up|added money|add money/i.test(text);
  const isPurchase = /purchase|payment|transaction/i.test(text) && !isDeclined && !isReload;
  const type: ParsedMessage['type'] = isDeclined ? 'declined' : isReload ? 'reload' : isPurchase ? 'purchase' : balanceMatch ? 'balance' : 'unknown';
  return {
    fingerprint: fingerprint(text.replace(/\\s+/g, ' ').toLowerCase()),
    raw: text,
    type,
    cardLast4,
    cardLabel: card?.label ?? (cardLast4 ? 'بطاقة غير معرفة' : 'غير محددة'),
    cardKind: card?.kind ?? 'unknown',
    amount: amountFrom(purchaseMatch?.[2]),
    currency: purchaseMatch?.[1]?.toUpperCase(),
    merchant: merchantMatch?.[1]?.trim().replace(/[.,]$/, ''),
    availableBalance: amountFrom(balanceMatch?.[2]),
    balanceCurrency: balanceMatch?.[1]?.toUpperCase(),
  };
}
const typeLabel = (type: ParsedMessage['type']) => ({ purchase: 'عملية شراء', declined: 'عملية مرفوضة', reload: 'شحن بطاقة', balance: 'تحديث رصيد', unknown: 'رسالة غير معروفة' })[type];
const cardKindLabel = (kind: WarbaCard['kind'] | 'unknown') => ({ main: 'حساب رئيسي', prepaid: 'Debit مسبقة الدفع', credit: 'Credit Card', unknown: 'غير معروف' })[kind];

export default function WarbaSyncModule({ language = 'ar' }: { language?: 'ar' | 'en' }) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  const [cards, setCards] = useState<WarbaCard[]>(() => readStored(CARDS_KEY, defaults));
  const [events, setEvents] = useState<ParsedMessage[]>(() => readStored(EVENTS_KEY, []));
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof parseWarbaMessage> | null>(null);
  const [notice, setNotice] = useState('');
  const [showCardEditor, setShowCardEditor] = useState(false);
  const [editingCards, setEditingCards] = useState<WarbaCard[]>(cards);
  const [saving, setSaving] = useState(false);
  const counts = useMemo(() => ({ total: events.length, purchases: events.filter(item => item.type === 'purchase').length, declined: events.filter(item => item.type === 'declined').length }), [events]);

  const analyze = () => {
    if (!message.trim()) { setNotice(t('الصق نص رسالة وربة أولاً.','Paste a Warba message first.')); return; }
    setPreview(parseWarbaMessage(message, cards));
    setNotice('');
  };
  const saveMessage = () => {
    if (!preview) return;
    if (events.some(item => item.fingerprint === preview.fingerprint)) { setNotice(t('هذه الرسالة مسجلة بالفعل؛ لم تتم إضافتها مرة أخرى.','This message is already recorded. No duplicate was added.')); return; }
    const next: ParsedMessage = { ...preview, id: fingerprint(preview.fingerprint + Date.now()), receivedAt: new Date().toISOString(), status: 'saved' };
    const updated = [next, ...events].slice(0, 100);
    setEvents(updated);
    try { localStorage.setItem(EVENTS_KEY, JSON.stringify(updated)); } catch { setNotice(t('تعذر الحفظ على هذا الجهاز.','Could not save on this device.')); return; }
    setMessage(''); setPreview(null); setNotice(t('تم حفظ الرسالة في سجل وربة. لم يتم ترحيل أي قيد مالي تلقائيًا.','Message saved to the Warba inbox. No financial entry was posted automatically.'));
  };
  const saveCards = () => {
    if (editingCards.some(card => !/^\\d{4}$/.test(card.last4))) { setNotice(t('كل بطاقة يجب أن تحتوي على آخر 4 أرقام.','Each card must have exactly 4 ending digits.')); return; }
    const updated = editingCards.map(card => ({ ...card, last4: card.last4.trim() }));
    setCards(updated);
    try { localStorage.setItem(CARDS_KEY, JSON.stringify(updated)); } catch { /* keep the current session */ }
    setShowCardEditor(false);
    setNotice(t('تم حفظ تعريف البطاقات.','Card mapping saved.'));
  };
  const updateCard = (index: number, field: keyof WarbaCard, value: string) => setEditingCards(current => current.map((card, i) => i === index ? { ...card, [field]: value } : card));
  const clearEvents = () => {
    if (!window.confirm(t('حذف سجل رسائل وربة من هذا الجهاز؟','Delete the Warba message history from this device?'))) return;
    setEvents([]);
    try { localStorage.removeItem(EVENTS_KEY); } catch { /* ignore */ }
    setNotice(t('تم مسح سجل الرسائل.','Message history cleared.'));
  };

  return <section className="warba-page screen-enter" dir={rtl ? 'rtl' : 'ltr'}>
    <header className="warba-hero">
      <div className="warba-hero-icon"><Landmark size={24}/></div>
      <div className="warba-hero-copy"><span>{t('الربط المصرفي الذكي','SMART BANKING INBOX')}</span><h2>Warba Smart Sync</h2><p>{t('افهم رسائل بنك وربة وصنّف عملياتك قبل ترحيلها إلى سجلاتك المالية.','Understand Warba notifications and classify transactions before posting them to your financial records.')}</p></div>
      <span className="warba-status"><span/> {t('المحلل جاهز','PARSER READY')}</span>
    </header>
    <div className="warba-stats">
      <article><Activity size={17}/><strong>{counts.total}</strong><span>{t('رسالة محفوظة','Saved messages')}</span></article>
      <article><ArrowDownLeft size={17}/><strong>{counts.purchases}</strong><span>{t('عمليات شراء','Purchases')}</span></article>
      <article><AlertCircle size={17}/><strong>{counts.declined}</strong><span>{t('عمليات مرفوضة','Declined')}</span></article>
    </div>
    <section className="warba-panel">
      <div className="warba-panel-heading"><div><span>{t('استيراد رسالة','MESSAGE IMPORT')}</span><h3>{t('حلّل رسالة من وربة','Analyze a Warba message')}</h3></div><Sparkles size={20}/></div>
      <p className="warba-help">{t('الصق نص الإشعار كما وصلك. سيحدد المحلل البطاقة والمبلغ والتاجر والرصيد المتاح إن وُجد.','Paste the notification text as received. The parser identifies the card, amount, merchant, and available balance when present.')}</p>
      <textarea value={message} onChange={event => setMessage(event.target.value)} rows={4} placeholder={t('الصق رسالة بنك وربة هنا...','Paste a Warba message here...')} />
      <div className="warba-actions"><button type="button" className="warba-primary" onClick={analyze}><Sparkles size={16}/>{t('تحليل الرسالة','Analyze message')}</button><button type="button" className="warba-secondary" onClick={() => { setMessage(''); setPreview(null); setNotice(''); }}>{t('مسح','Clear')}</button></div>
      {preview && <div className="warba-preview">
        <div className="warba-preview-title"><strong>{typeLabel(preview.type)}</strong><span className={preview.type === 'declined' ? 'is-warning' : 'is-ok'}>{preview.type === 'declined' ? t('مرفوضة — لا تُرحّل','Declined — do not post') : preview.type === 'unknown' ? t('تحتاج مراجعة','Needs review') : t('تم التعرف على الرسالة','Recognized')}</span></div>
        <div className="warba-detail-grid">
          <div><small>{t('البطاقة','Card')}</small><strong>•••• {preview.cardLast4 || '—'}</strong><span>{preview.cardLabel} · {cardKindLabel(preview.cardKind)}</span></div>
          <div><small>{t('العملية','Transaction')}</small><strong>{preview.amount !== undefined ? preview.amount.toFixed(3) + ' ' + (preview.currency ?? '') : typeLabel(preview.type)}</strong><span>{preview.merchant || t('لا يوجد تاجر محدد','No merchant detected')}</span></div>
          <div><small>{t('الرصيد المتاح','Available balance')}</small><strong>{preview.availableBalance !== undefined ? preview.availableBalance.toFixed(3) + ' ' + (preview.balanceCurrency ?? '') : '—'}</strong><span>{preview.cardKind === 'credit' ? t('حد ائتماني متاح، وليس المديونية','Available credit, not the amount owed') : t('قيمة واردة في نص الرسالة','Value found in the message')}</span></div>
        </div>
        {preview.type === 'unknown' && <p className="warba-caution">{t('لم أتعرف على نوع الرسالة. سيتم حفظها للمراجعة فقط دون إنشاء حركة مالية.','The message type is not recognized. It will be saved for review only, without creating a financial transaction.')}</p>}
        {preview.type === 'declined' && <p className="warba-caution">{t('العملية المرفوضة لا تخصم من الرصيد ولا تُسجل كمصروف.','A declined transaction does not reduce the balance and is not recorded as an expense.')}</p>}
        <button type="button" className="warba-primary warba-save" onClick={saveMessage}><CheckCircle2 size={16}/>{t('حفظ في سجل وربة','Save to Warba inbox')}</button>
      </div>}
      {notice && <p className="warba-notice" role="status">{notice}</p>}
    </section>
    <section className="warba-panel">
      <div className="warba-panel-heading"><div><span>{t('تعريف البطاقات','CARD MAPPING')}</span><h3>{t('بطاقاتك وحساباتك','Your cards & accounts')}</h3></div><button type="button" className="warba-text-button" onClick={() => { setEditingCards(cards.map(card => ({ ...card }))); setShowCardEditor(value => !value); }}>{showCardEditor ? t('إغلاق','Close') : t('تعديل','Edit')}</button></div>
      <div className="warba-card-list">{cards.map(card => <article key={card.last4} className="warba-card-row"><span className="warba-card-icon">{card.kind === 'credit' ? <CreditCard size={18}/> : card.kind === 'main' ? <Landmark size={18}/> : <Wallet size={18}/>}</span><div><strong>{card.label}</strong><small>•••• {card.last4} · {cardKindLabel(card.kind)}</small></div></article>)}</div>
      {showCardEditor && <div className="warba-card-editor">{editingCards.map((card, index) => <div className="warba-card-edit-row" key={index}><label>{t('آخر 4 أرقام','Last 4 digits')}<input inputMode="numeric" maxLength={4} value={card.last4} onChange={event => updateCard(index, 'last4', event.target.value.replace(/\\D/g, '').slice(0,4))}/></label><label>{t('الاسم','Label')}<input value={card.label} onChange={event => updateCard(index, 'label', event.target.value)}/></label><label>{t('النوع','Type')}<select value={card.kind} onChange={event => updateCard(index, 'kind', event.target.value)}><option value="main">{t('حساب رئيسي','Main account')}</option><option value="prepaid">{t('Debit مسبقة الدفع','Prepaid debit')}</option><option value="credit">{t('Credit Card','Credit card')}</option></select></label></div>)}<button type="button" className="warba-primary" onClick={saveCards}>{t('حفظ تعريف البطاقات','Save card mapping')}</button></div>}
      <p className="warba-help">{t('8636 الحساب الرئيسي · 9163 بطاقة Debit مستقلة تحتاج Reload · 3262 بطاقة Credit ضمن الالتزامات. يمكنك تعديل التعريفات لاحقًا.','8636 main account · 9163 separate prepaid debit requiring reload · 3262 credit card under liabilities. You can edit these mappings later.')}</p>
    </section>
    <section className="warba-panel">
      <div className="warba-panel-heading"><div><span>{t('سجل الرسائل','MESSAGE HISTORY')}</span><h3>{t('آخر الرسائل المحللة','Recently analyzed messages')}</h3></div><button type="button" className="warba-text-button" onClick={clearEvents} disabled={!events.length}>{t('مسح السجل','Clear history')}</button></div>
      {!events.length ? <div className="warba-empty"><RefreshCw size={22}/><strong>{t('لا توجد رسائل محفوظة بعد','No messages saved yet')}</strong><span>{t('حلّل أول رسالة من وربة لتظهر هنا.','Analyze your first Warba message to see it here.')}</span></div> : <div className="warba-event-list">{events.map(item => <article key={item.id} className="warba-event"><div className="warba-event-icon">{item.type === 'declined' ? <AlertCircle size={17}/> : item.type === 'reload' ? <ArrowLeftRight size={17}/> : item.type === 'purchase' ? <CreditCard size={17}/> : <Activity size={17}/>}</div><div className="warba-event-copy"><strong>{typeLabel(item.type)} · {item.cardLast4 ? '•••• ' + item.cardLast4 : t('بطاقة غير محددة','Unknown card')}</strong><span>{item.merchant || item.raw}</span><small>{new Date(item.receivedAt).toLocaleString(rtl ? 'ar-KW' : 'en-KW')}</small></div><div className="warba-event-amount">{item.amount !== undefined ? item.amount.toFixed(3) + ' ' + (item.currency ?? '') : item.availableBalance !== undefined ? item.availableBalance.toFixed(3) + ' ' + (item.balanceCurrency ?? '') : item.type === 'declined' ? t('مرفوضة','Declined') : t('مراجعة','Review')}</div></article>)}</div>}
    </section>
    <footer className="warba-disclaimer"><ShieldCheck size={16}/><span>{t('الرسائل محفوظة محليًا على هذا الجهاز. لا يتم إرسالها إلى خادم خارجي، ولا يتم ترحيل أي حركة مالية تلقائيًا. هذه المرحلة لا تقرأ SMS في الخلفية؛ يلزم إدخال الرسالة أو تمريرها عبر أتمتة iOS مدعومة.','Messages are stored locally on this device. They are not sent to an external server, and no financial transaction is posted automatically. This version does not read SMS in the background; message input or a supported iOS automation is required.')}</span></footer>
  </section>;
}
