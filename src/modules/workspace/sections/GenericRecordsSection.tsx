import { useState } from 'react';
import {
  Activity,
  Building2,
  CalendarDays,
  Car,
  CirclePlus,
  FileSpreadsheet,
  Gem,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { PropertyExcelImporter } from '../../PropertyExcelImporter';
import { c, statusValues, STORAGE_KEY } from '../constants';
import type { RecordItem } from '../types';
import { currencyFormat } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function GenericHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    section,
    language,
    rtl,
    text,
    cfg,
    all,
    setAll,
    records,
    count,
    paid,
    totals,
    visible,
    query,
    setQuery,
    openCreate,
    showPropertyImporter,
    setShowPropertyImporter,
    setSelectedAssetId,
    setNotice,
    onOpenInstallmentsSchedule,
    assetDetailRef,
    wealthTotals,
    wealthCashTotals,
    wealthLiabilities,
    wealthNetWorth,
    accountingLedgers,
  } = ctrl;

  const Icon = cfg.icon;

  return (
    <>
      <header className="aw-hero">
        <div className="aw-icon">
          <Icon size={25} />
        </div>
        <div className="aw-heading">
          <span className="aw-eyebrow">{text(cfg.eyebrow)}</span>
          <h1>{text(cfg.title)}</h1>
          <p>{text(cfg.description)}</p>
        </div>
        {section === 'wealth' ? (
          <div className="aw-hero-actions">
            <button type="button" className="aw-import-trigger" onClick={() => setShowPropertyImporter(true)}>
              <FileSpreadsheet size={16} />
              <span>{text(c('استيراد من إكسل', 'Import Excel'))}</span>
            </button>
            <button type="button" className="aw-primary aw-head-action" onClick={openCreate}>
              <Plus size={17} />
              <span>{text(cfg.action)}</span>
            </button>
          </div>
        ) : (
          <button type="button" className="aw-primary aw-head-action" onClick={openCreate}>
            <Plus size={17} />
            {text(cfg.action)}
          </button>
        )}
      </header>

      {section === 'wealth' && showPropertyImporter && (
        <div
          className="aw-backdrop imp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={text(c('استيراد عقار من إكسل', 'Import property from Excel'))}
          onMouseDown={e => {
            if (e.target === e.currentTarget) setShowPropertyImporter(false);
          }}
        >
          <div className="imp-modal-shell" dir={rtl ? 'rtl' : 'ltr'}>
            <PropertyExcelImporter
              language={language}
              onClose={() => setShowPropertyImporter(false)}
              onImport={({ asset, installments }) => {
                const nextAll: Record<string, RecordItem[]> = {
                  ...all,
                  wealth: [asset, ...(all.wealth || [])],
                  installments: [...installments, ...(all.installments || [])],
                };
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAll));
                } catch {
                  /* fallback to effect persistence */
                }
                setAll(nextAll);
                setShowPropertyImporter(false);
                setQuery('');
                setSelectedAssetId(asset.id);
                setNotice(
                  text(
                    c(
                      `تم استيراد العقار «${asset.title}» وربط ${installments.length} قسط.`,
                      `Imported property "${asset.title}" with ${installments.length} linked installments.`
                    )
                  )
                );
              }}
              onOpenSchedule={scheduleId => {
                setShowPropertyImporter(false);
                onOpenInstallmentsSchedule?.(scheduleId);
              }}
              onViewAsset={assetId => {
                setShowPropertyImporter(false);
                setSelectedAssetId(assetId);
                requestAnimationFrame(() => {
                  assetDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
              }}
            />
          </div>
        </div>
      )}

      {section === 'wealth' ? (
        <div className="aw-metrics">
          <article>
            <span>{text(c('عدد الأصول', 'Assets'))}</span>
            <strong>{records.filter(r => !r.isDemo && r.status !== 'disposed').length}</strong>
          </article>
          <article>
            <span>{text(c('القيمة السوقية لنصيبك من الأصول', 'Your share of current asset values'))}</span>
            <strong>
              {Object.keys(wealthTotals).length
                ? Object.entries(wealthTotals)
                    .map(([cur, value]) => currencyFormat(String(value), cur, language))
                    .join(' · ')
                : '—'}
            </strong>
          </article>
          <article>
            <span>{text(c('الأرصدة النقدية والبنكية', 'Cash & bank balances'))}</span>
            <strong>
              {Object.keys(wealthCashTotals).length
                ? Object.entries(wealthCashTotals)
                    .map(([cur, value]) => currencyFormat(String(value), cur, language))
                    .join(' · ')
                : '—'}
            </strong>
          </article>
          <article>
            <span>{text(c('الالتزامات المتبقية', 'Outstanding liabilities'))}</span>
            <strong>
              {Object.keys(wealthLiabilities).length
                ? Object.entries(wealthLiabilities)
                    .map(([cur, value]) => currencyFormat(String(value), cur, language))
                    .join(' · ')
                : '—'}
            </strong>
          </article>
          {Object.keys(accountingLedgers.nonPersonalCashByCurrency).length > 0 && (
            <article>
              <span>{text(c('أمانات وأموال غير شخصية (مستبعدة)', 'Non-personal custody & company funds (excluded)'))}</span>
              <strong>
                {Object.entries(accountingLedgers.nonPersonalCashByCurrency)
                  .map(([cur, value]) => currencyFormat(String(value), cur, language))
                  .join(' · ')}
              </strong>
            </article>
          )}
          <article className="aw-total">
            <span>{text(c('صافي الثروة الشخصية', 'Personal net worth'))}</span>
            <strong>
              {Object.keys(wealthNetWorth).length
                ? Object.entries(wealthNetWorth)
                    .map(([cur, value]) => currencyFormat(String(value), cur, language))
                    .join(' · ')
                : '—'}
            </strong>
          </article>
        </div>
      ) : (
        <div className="aw-metrics">
          <article>
            <span>{text(c('إجمالي السجلات', 'Total records'))}</span>
            <strong>{count}</strong>
          </article>
          <article>
            <span>{text(c('المكتمل', 'Completed'))}</span>
            <strong>{paid}</strong>
          </article>
          <article className="aw-total">
            <span>{text(c('القيم المسجلة حسب العملة', 'Recorded amounts by currency'))}</span>
            <strong>
              {Object.keys(totals).length
                ? Object.entries(totals)
                    .map(([cur, amount]) => currencyFormat(String(amount), cur, language))
                    .join(' · ')
                : '—'}
            </strong>
          </article>
        </div>
      )}

      <div className="aw-toolbar">
        <label className="aw-search">
          <Search size={17} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في السجلات...', 'Search records...'))} />
        </label>
        <span>
          {visible.length} / {count}
        </span>
      </div>
    </>
  );
}

export function GenericRecordsBody({ ctrl }: { ctrl: WorkspaceController }) {
  const [openPersonStatementId, setOpenPersonStatementId] = useState<string | null>(null);
  const {
    section,
    language,
    text,
    cfg,
    visible,
    egpToKwd,
    accountingLedgers,
    setSelectedAssetId,
    openCreate,
    openEdit,
    remove,
  } = ctrl;

  const Icon = cfg.icon;

  return (
    <>
      {section === 'people' &&
        (accountingLedgers.custodyLedgers.length > 0 ||
          accountingLedgers.companyLedgers.length > 0 ||
          accountingLedgers.personLedgers.length > 0) && (
          <div style={{ display: 'grid', gap: 14, marginBottom: 16 }}>
            {accountingLedgers.custodyLedgers.length > 0 && (
              <div className="aw-panel">
                <h2>{text(c('أمانات وأموال للغير', 'Third-party custody & trusts'))}</h2>
                <div className="aw-report-list">
                  {accountingLedgers.custodyLedgers.map(item => (
                    <div key={`ppl-cust-${item.counterpartyId}-${item.currency}`}>
                      <span>
                        <strong>{item.counterpartyName}</strong>
                        <small>
                          {text(c('المستلم: ', 'Received: '))}
                          {currencyFormat(String(item.received), item.currency, language)} ·{' '}
                          {text(c('المردود / المصروف: ', 'Returned / spent: '))}
                          {currencyFormat(String(item.returnedOrSpent), item.currency, language)} · {item.transactions.length}{' '}
                          {text(c('حركة', 'entries'))}
                        </small>
                      </span>
                      <strong>
                        {text(c('المتبقي لهم: ', 'Owed to them: '))}
                        {currencyFormat(String(item.remainingBalance), item.currency, language)}
                      </strong>
                    </div>
                  ))}
                </div>
                <p className="aw-footnote">
                  {text(
                    c(
                      'الأمانات التزام للغير ولا تُحتسب ضمن الدخل الشخصي أو المصروف الشخصي أو صافي الثروة.',
                      'Custody balances are liabilities owed to others and never enter personal income, expenses, or net worth.'
                    )
                  )}
                </p>
              </div>
            )}
            {accountingLedgers.companyLedgers.length > 0 && (
              <div className="aw-panel">
                <h2>{text(c('حسابات الشركات والجهات المستقلة', 'Independent company & entity accounts'))}</h2>
                <div className="aw-report-list">
                  {accountingLedgers.companyLedgers.map(item => (
                    <div key={`ppl-comp-${item.counterpartyId}-${item.currency}`}>
                      <span>
                        <strong>{item.counterpartyName}</strong>
                        <small>
                          {text(c('الوارد: ', 'Inflows: '))}
                          {currencyFormat(String(item.inflows), item.currency, language)} · {text(c('الصادر: ', 'Outflows: '))}
                          {currencyFormat(String(item.outflows), item.currency, language)} · {item.transactions.length}{' '}
                          {text(c('حركة', 'entries'))}
                        </small>
                      </span>
                      <strong>
                        {text(c('الرصيد المستقل: ', 'Balance: '))}
                        {currencyFormat(String(item.balance), item.currency, language)}
                      </strong>
                    </div>
                  ))}
                </div>
                <p className="aw-footnote">
                  {text(
                    c(
                      'حسابات الشركات مفصولة تماماً عن دخلك ومصروفاتك وصافي ثروتك الشخصية.',
                      'Company accounts are completely separated from your personal income, expenses, and net worth.'
                    )
                  )}
                </p>
              </div>
            )}
            {accountingLedgers.personLedgers.length > 0 && (
              <div className="aw-panel">
                <h2>{text(c('حسابات الأشخاص من كشوف الحساب', 'Person ledgers from bank statements'))}</h2>
                <div className="aw-report-list">
                  {accountingLedgers.personLedgers.map(item => (
                    <div key={`ppl-pers-${item.counterpartyId}-${item.currency}`}>
                      <span>
                        <strong>{item.counterpartyName}</strong>
                        <small>
                          {text(c('وارد: ', 'Received: '))}
                          {currencyFormat(String(item.received), item.currency, language)} · {text(c('صادر: ', 'Paid: '))}
                          {currencyFormat(String(item.paid), item.currency, language)} · {item.transactions.length}{' '}
                          {text(c('حركة', 'entries'))}
                        </small>
                      </span>
                      <strong>
                        {text(c('الصافي: ', 'Net: '))}
                        {currencyFormat(String(item.netBalance), item.currency, language)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      {visible.length ? (
        <div className="aw-records">
          {visible.map(record => (
            <article
              className={'aw-record' + (section === 'wealth' ? ' aw-asset-record' : '')}
              key={record.id}
              onClick={section === 'wealth' ? () => setSelectedAssetId(record.id) : undefined}
              onKeyDown={
                section === 'wealth'
                  ? e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedAssetId(record.id);
                      }
                    }
                  : undefined
              }
              tabIndex={section === 'wealth' ? 0 : undefined}
              role={section === 'wealth' ? 'button' : undefined}
            >
              <div className="aw-record-icon">
                {section === 'wealth' ? (
                  record.assetType === 'property' ? (
                    <Building2 size={19} />
                  ) : record.assetType === 'vehicle' ? (
                    <Car size={19} />
                  ) : record.assetType === 'gold' ? (
                    <Gem size={19} />
                  ) : record.assetType === 'investment' ? (
                    <Activity size={19} />
                  ) : (
                    <Wallet size={19} />
                  )
                ) : (
                  <Receipt size={19} />
                )}
              </div>
              <div className="aw-record-main">
                <div className="aw-record-title">
                  <h3>{record.title}</h3>
                  <span className={'aw-status ' + record.status}>
                    {text(cfg.status[Math.max(0, statusValues[section].indexOf(record.status))] ?? c(record.status, record.status))}
                  </span>
                  {record.isDemo && <span className="aw-demo-tag">{text(c('تجريبي', 'DEMO'))}</span>}
                </div>
                <p>
                  {[
                    record.entityType
                      ? text(c(record.entityType === 'company' ? 'شركة / جهة' : 'شخص', record.entityType === 'company' ? 'Company / entity' : 'Person'))
                      : '',
                    record.kind
                      ? text(
                          c(
                            record.kind === 'bank'
                              ? 'حساب بنكي'
                              : record.kind === 'cash'
                                ? 'حساب كاش'
                                : record.kind === 'expense'
                                  ? 'مصروف'
                                  : record.kind === 'income'
                                    ? 'إيراد'
                                    : record.kind === 'transfer'
                                      ? 'تحويل'
                                      : 'حركة أخرى',
                            record.kind === 'bank'
                              ? 'Bank account'
                              : record.kind === 'cash'
                                ? 'Cash account'
                                : record.kind === 'expense'
                                  ? 'Expense'
                                  : record.kind === 'income'
                                    ? 'Income'
                                    : record.kind === 'transfer'
                                      ? 'Transfer'
                                      : 'Transaction'
                          )
                        )
                      : '',
                    record.country ? text(c(record.country === 'EG' ? 'مصر' : 'الكويت', record.country === 'EG' ? 'Egypt' : 'Kuwait')) : '',
                    record.accountNumber,
                    record.category,
                    record.paymentMethod,
                    record.accountName,
                    record.fromAccount,
                    record.toAccount,
                    record.related,
                    record.assetType
                      ? text(
                          c(
                            record.assetType === 'property'
                              ? 'عقار'
                              : record.assetType === 'vehicle'
                                ? 'سيارة'
                                : record.assetType === 'gold'
                                  ? 'ذهب ومجوهرات'
                                  : record.assetType === 'investment'
                                    ? 'استثمار'
                                    : 'أصل آخر',
                            record.assetType === 'property'
                              ? 'Property'
                              : record.assetType === 'vehicle'
                                ? 'Vehicle'
                                : record.assetType === 'gold'
                                  ? 'Gold & jewellery'
                                  : record.assetType === 'investment'
                                    ? 'Investment'
                                    : 'Other asset'
                          )
                        )
                      : '',
                    record.liabilityAmount && Number(record.liabilityAmount) > 0
                      ? text(c('التزامات مرتبطة: ', 'Linked liabilities: ')) + currencyFormat(record.liabilityAmount, record.currency, language)
                      : '',
                    record.valuationDate ? text(c('آخر تقييم: ', 'Last valuation: ')) + record.valuationDate : '',
                    section === 'wealth' ? text(c('نسبة ملكيتك: ', 'Your ownership: ')) + (record.ownershipSharePercent || '100') + '%' : '',
                    record.partnerName ? text(c('الشريك: ', 'Partner: ')) + record.partnerName : '',
                    record.related,
                    record.details,
                  ]
                    .filter(Boolean)
                    .join(' · ') || text(c('بدون تفاصيل إضافية', 'No additional details'))}
                </p>
                {section === 'people' && (() => {
                  const isCompany = record.entityType === 'company';
                  const ledgers = isCompany
                    ? accountingLedgers.companyLedgers.filter(item => item.counterpartyId === record.id)
                    : accountingLedgers.personLedgers.filter(item => item.counterpartyId === record.id);
                  const currencies = Array.from(new Set([record.currency || 'KWD', ...ledgers.map(item => item.currency)]));
                  const isOpen = openPersonStatementId === record.id;
                  return <div className="aw-person-financial-widget" style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'var(--aw-panel-soft, rgba(120,120,120,.08))' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div><small>{text(c(isCompany ? 'رصيد الشركة / الجهة' : 'الرصيد الحالي', isCompany ? 'Company / entity balance' : 'Current balance'))}</small><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontWeight: 700 }}>
                        {currencies.map(currency => { const ledger = ledgers.find(item => item.currency === currency); const company = ledger as typeof accountingLedgers.companyLedgers[number] | undefined; const balance = isCompany ? (company?.receivableBalance ?? 0) - (company?.advanceBalance ?? 0) : (ledger as typeof accountingLedgers.personLedgers[number] | undefined)?.netBalance ?? 0; return <span key={currency}>{currencyFormat(String(balance), currency, language)}</span>; })}
                      </div><small>{text(c(isCompany ? 'صافي التسوية · الموجب مستحق لي والسالب مستحق للشركة' : 'صافي التعاملات · الموجب استلمت منه والسالب دفعت له', isCompany ? 'Net settlement · positive means they owe me, negative means I owe the company' : 'Net activity · positive received from them, negative paid to them'))}</small>
                      {isCompany ? ledgers.map(ledger => { const company = ledger as typeof accountingLedgers.companyLedgers[number]; return <small key={'due-' + ledger.currency} style={{ display: 'block', marginTop: 3 }}>{ledger.currency}: {text(c('مستحق لي ', 'Receivable '))}{currencyFormat(String(company.receivableBalance), ledger.currency, language)} · {text(c('دفعات الشركة ', 'Company payments '))}{currencyFormat(String(company.advanceBalance), ledger.currency, language)}</small>; }) : ledgers.map(ledger => { const person = ledger as typeof accountingLedgers.personLedgers[number]; return <small key={'due-' + person.currency} style={{ display: 'block', marginTop: 3 }}>{person.currency}: {text(c('عليه لي ', 'They owe me '))}{currencyFormat(String(person.receivableBalance), person.currency, language)} · {text(c('له عندي ', 'I owe them '))}{currencyFormat(String(person.payableBalance), person.currency, language)}</small>; })}
                    </div>
                      <button type="button" className="aw-secondary" onClick={e => { e.stopPropagation(); setOpenPersonStatementId(isOpen ? null : record.id); }}>{text(isOpen ? c('إخفاء كشف الحساب', 'Hide statement') : c('كشف الحساب', 'Account statement'))}</button>
                    </div>
                    {isOpen && <div style={{ marginTop: 12 }}>
                      {ledgers.length === 0 ? <p className="aw-footnote">{text(c('لا توجد حركات مالية لهذا الطرف حتى الآن.', 'No financial transactions for this party yet.'))}</p> : ledgers.map(ledger => <div key={ledger.currency} style={{ marginTop: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 700 }}><span>{text(c('الرصيد', 'Balance'))} · {ledger.currency}</span><span>{currencyFormat(String(isCompany ? ((ledger as typeof accountingLedgers.companyLedgers[number]).receivableBalance - (ledger as typeof accountingLedgers.companyLedgers[number]).advanceBalance) : (ledger as typeof accountingLedgers.personLedgers[number]).netBalance), ledger.currency, language)}</span></div>
                        <div className="aw-report-list">{ledger.transactions.map(tx => <div key={tx.id}><span><strong>{tx.title || tx.category || text(c('حركة مالية', 'Transaction'))}</strong><small>{tx.date} · {tx.details || tx.category || ''}</small></span><strong>{(tx.movementDirection === 'in' ? '+ ' : '− ') + currencyFormat(tx.amount, tx.currency, language)}</strong></div>)}</div>
                      </div>)}
                    </div>}
                  </div>;
                })()}
                {section === 'wealth' && (
                  <div className="aw-asset-share-grid">
                    <div>
                      <span>{text(c('القيمة الإجمالية', 'Full asset value'))}</span>
                      <strong>{currencyFormat(record.amount, record.currency, language)}</strong>
                    </div>
                    <div>
                      <span>{text(c('نسبة ملكيتك', 'Your ownership'))}</span>
                      <strong>{record.ownershipSharePercent || '100'}%</strong>
                    </div>
                    <div>
                      <span>{text(c('نصيبك من الأصل', 'Your share value'))}</span>
                      <strong>
                        {currencyFormat(
                          String(
                            (parseFlexibleNumber(record.amount || '0') *
                              Math.max(0, Math.min(100, parseFlexibleNumber(record.ownershipSharePercent ?? '100')))) /
                              100
                          ),
                          record.currency,
                          language
                        )}
                      </strong>
                    </div>
                    {record.partnerName && (
                      <div>
                        <span>{text(c('الشريك', 'Partner'))}</span>
                        <strong>{record.partnerName}</strong>
                      </div>
                    )}
                  </div>
                )}
                <div className="aw-record-meta">
                  <span>
                    <CalendarDays size={13} />
                    {record.date || '—'}
                  </span>
                  {record.amount && (
                    <strong>
                      {section === 'wealth' && (
                        <small className="aw-footnote">
                          {text(c('نصيبك: ', 'Your share: '))}
                          {currencyFormat(
                            String(
                              (parseFlexibleNumber(record.amount) *
                                Math.max(0, Math.min(100, parseFlexibleNumber(record.ownershipSharePercent ?? '100')))) /
                                100
                            ),
                            record.currency,
                            language
                          )}
                        </small>
                      )}
                      {record.sourceInstallmentId && record.currency === 'EGP' ? (
                        record.historicalKwdAmount ? (
                          <>
                            <small className="aw-footnote">
                              ≈ {currencyFormat(record.historicalKwdAmount, 'KWD', language)} · سعر تاريخي
                            </small>
                            {currencyFormat(record.amount, record.currency, language)}
                          </>
                        ) : egpToKwd ? (
                          <>
                            <small className="aw-footnote">
                              ≈ {currencyFormat(String(parseFlexibleNumber(record.amount) * egpToKwd), 'KWD', language)}
                            </small>
                            {currencyFormat(record.amount, record.currency, language)}
                          </>
                        ) : (
                          currencyFormat(record.amount, record.currency, language)
                        )
                      ) : (
                        currencyFormat(record.amount, record.currency, language)
                      )}
                      {section === 'wealth' && record.valuationHistory?.length ? (
                        <small className="aw-footnote">
                          {text(c('سجل تقييمات: ', 'Valuation entries: '))}
                          {record.valuationHistory.length}
                        </small>
                      ) : null}
                    </strong>
                  )}
                </div>
                {section === 'wealth' && record.valuationHistory?.length ? (
                  <div className="aw-record-meta aw-valuation-history">
                    {record.valuationHistory
                      .slice(-5)
                      .reverse()
                      .map((valuation, index) => (
                        <span key={valuation.date + '-' + valuation.value + '-' + index}>
                          <CalendarDays size={12} />
                          {valuation.date} · {currencyFormat(valuation.value, record.currency, language)} · {valuation.source}
                        </span>
                      ))}
                  </div>
                ) : null}
              </div>
              <div className="aw-record-actions">
                <button
                  aria-label={text(c('تعديل', 'Edit'))}
                  onClick={e => {
                    e.stopPropagation();
                    openEdit(record);
                  }}
                >
                  <Pencil size={16} />
                </button>
                <button
                  aria-label={text(c('حذف', 'Delete'))}
                  onClick={e => {
                    e.stopPropagation();
                    remove(record);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="aw-empty">
          <div>
            <Icon size={27} />
          </div>
          <h2>{text(cfg.empty)}</h2>
          <p>{text(c('يمكنك إضافة سجل جديد من الزر أعلى الصفحة.', 'Use the action button above to add a new record.'))}</p>
          <button className="aw-primary" onClick={openCreate}>
            <CirclePlus size={17} />
            {text(cfg.action)}
          </button>
        </div>
      )}
    </>
  );
}
