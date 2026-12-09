import { CalendarDays, Check, Trash2, X } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computePropertyFinancials,
  isBankImportedMoneyMovement,
  isDirectBankImportedRow,
  readCreditCardStore,
} from '../../../domain/finance-selectors';
import type { StatementAccountingType } from '../../../domain/bank-statement-accounting';
import { convertInstallmentAmountForAccount, isCompatibleInstallmentAccount } from '../../../domain/installment-currency';
import { c, statusValues } from '../constants';
import type { RecordItem } from '../types';
import { calculateFirstInstallmentDate, currencyFormat } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';
import { CommitmentsModal } from '../sections/CommitmentsSection';

export function WorkspaceModals({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    section,
    language,
    rtl,
    text,
    cfg,
    all,
    egpToKwd,
    notice,
    modal,
    editing,
    draft,
    setDraft,
    schedule,
    setSchedule,
    calculatedLastDate,
    transferFromAccount,
    transferToAccount,
    moneyCategories,
    closeModal,
    openEdit,
    save,
    createSchedule,
    editingLinkedInstallment,
    setEditingLinkedInstallment,
    saveLinkedInstallment,
    installmentPaymentTarget,
    setInstallmentPaymentTarget,
    installmentPaymentAccountId,
    setInstallmentPaymentAccountId,
    installmentPaymentAmount,
    setInstallmentPaymentAmount,
    installmentPaymentConvertedAmount,
    setInstallmentPaymentConvertedAmount,
    installmentPaymentDate,
    setInstallmentPaymentDate,
    installmentPaymentPayer,
    setInstallmentPaymentPayer,
    confirmInstallmentPayment,
    installmentDeleteTarget,
    setInstallmentDeleteTarget,
    deletingInstallment,
    confirmInstallmentDelete,
    commitmentDeleteTarget,
    setCommitmentDeleteTarget,
    confirmCommitmentDelete,
    bankMoveDeleteTarget,
    setBankMoveDeleteTarget,
    confirmDeleteBankMove,
    confirmUnlinkBankMove,
    reclassifyMoveTarget,
    setReclassifyMoveTarget,
    reclassifyDraft,
    setReclassifyDraft,
    confirmReclassifyMove,
    editingSchedule,
    setEditingSchedule,
    saveScheduleEdit,
  } = ctrl;

  const linkedCreditCards = readCreditCardStore().cards.filter(card => card.active !== false);

  return (
    <>
      {editingLinkedInstallment && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setEditingLinkedInstallment(null);
          }}
        >
          <form className="aw-modal" onSubmit={saveLinkedInstallment} dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(c('تعديل قسط', 'EDIT PAYMENT'))}</span>
                <h2>{editingLinkedInstallment.title}</h2>
              </div>
              <button type="button" onClick={() => setEditingLinkedInstallment(null)} aria-label={text(c('إغلاق', 'Close'))}>
                <X size={20} />
              </button>
            </header>
            <label>
              {text(c('اسم الالتزام', 'Item name'))}
              <input
                required
                value={editingLinkedInstallment.title}
                onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, title: e.target.value })}
              />
            </label>
            <div className="aw-form-grid">
              <label>
                {text(c('قيمة القسط', 'Amount'))}
                <input
                  type="text"
                  inputMode="decimal"
                  value={editingLinkedInstallment.amount}
                  onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, amount: e.target.value })}
                />
              </label>
              <label>
                {text(c('العملة', 'Currency'))}
                <select
                  value={editingLinkedInstallment.currency}
                  onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, currency: e.target.value })}
                >
                  {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {text(c('تاريخ الاستحقاق (تغيير موعد السداد)', 'Due date (reschedule)'))}
                <input
                  type="date"
                  value={editingLinkedInstallment.date}
                  onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, date: e.target.value })}
                />
              </label>
              <label>
                {text(c('نوع البند', 'Row type'))}
                <select
                  value={editingLinkedInstallment.rowType || 'regular'}
                  onChange={e =>
                    setEditingLinkedInstallment({
                      ...editingLinkedInstallment,
                      rowType: e.target.value as 'regular' | 'annual' | 'maintenance',
                    })
                  }
                >
                  <option value="regular">{text(c('قسط عادي', 'Regular installment'))}</option>
                  <option value="annual">{text(c('قسط سنوي', 'Annual installment'))}</option>
                  <option value="maintenance">{text(c('وديعة صيانة', 'Maintenance deposit'))}</option>
                </select>
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {text(c('تاريخ الدفع الفعلي', 'Actual payment date'))}
                <input
                  type="date"
                  value={editingLinkedInstallment.paidDate || ''}
                  onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, paidDate: e.target.value })}
                />
              </label>
              <label>
                {text(c('طريقة الدفع', 'Payment method'))}
                <select
                  value={editingLinkedInstallment.paymentMethod || ''}
                  onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, paymentMethod: e.target.value })}
                >
                  <option value="">{text(c('غير محدد', 'Not specified'))}</option>
                  {editingLinkedInstallment.currency === 'EGP' ? (
                    <option value="qnb_bank">{text(c('بنك QNB', 'QNB Bank'))}</option>
                  ) : (
                    <>
                      <option value="cash">{text(c('كاش', 'Cash'))}</option>
                      <option value="warba_bank">{text(c('بنك وربة', 'Warba Bank'))}</option>
                      <option value="burgan_bank">{text(c('بنك برقان', 'Burgan Bank'))}</option>
                      <option value="warba_visa">{text(c('فيزا وربة', 'Warba Visa'))}</option>
                      <option value="kfh_visa">{text(c('فيزا بيت التمويل', 'KFH Visa'))}</option>
                    </>
                  )}
                  {editingLinkedInstallment.paymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(editingLinkedInstallment.paymentMethod) && (
                    <option value={editingLinkedInstallment.paymentMethod}>{editingLinkedInstallment.paymentMethod === 'bank' ? text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')) : editingLinkedInstallment.paymentMethod === 'card' ? text(c('بطاقة (قديمة)', 'Legacy card')) : editingLinkedInstallment.paymentMethod === 'visa' ? 'Visa (legacy)' : editingLinkedInstallment.paymentMethod}</option>
                  )}
                </select>
              </label>
            </div>
            <label>
              {text(c('ملاحظات', 'Notes'))}
              <textarea
                rows={3}
                value={editingLinkedInstallment.details || ''}
                onChange={e => setEditingLinkedInstallment({ ...editingLinkedInstallment, details: e.target.value })}
              />
            </label>
            <p className="aw-footnote">
              {text(
                c(
                  'تغيير تاريخ الاستحقاق لتاريخ قادم يزيل حالة التأخير تلقائياً. أما تسجيل السداد فيتم من زر الحالة في الجدول.',
                  'Moving the due date to a future date clears overdue status automatically. Use the table status button to record payment.'
                )
              )}
            </p>
            <footer>
              <button
                type="button"
                className="aw-secondary"
                onClick={() => {
                  const target = editingLinkedInstallment;
                  setEditingLinkedInstallment(null);
                  setInstallmentDeleteTarget({ kind: 'row', record: target });
                }}
              >
                <Trash2 size={14} />
                <span>{text(c('حذف القسط', 'Delete row'))}</span>
              </button>
              <button type="button" className="aw-secondary" onClick={() => setEditingLinkedInstallment(null)}>
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                {text(c('حفظ', 'Save'))}
              </button>
            </footer>
          </form>
        </div>
      )}

      {installmentPaymentTarget &&
        (() => {
          const selectedFundingAcc = (all.money ?? []).find(row => row.id === installmentPaymentAccountId);
          const isCrossCur = Boolean(selectedFundingAcc && selectedFundingAcc.currency !== installmentPaymentTarget.currency);
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setInstallmentPaymentTarget(null);
              }}
            >
              <section className="aw-modal" role="dialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('تسجيل سداد القسط', 'RECORD INSTALLMENT PAYMENT'))}</span>
                    <h2>{installmentPaymentTarget.title}</h2>
                  </div>
                  <button type="button" onClick={() => setInstallmentPaymentTarget(null)}>
                    <X size={20} />
                  </button>
                </header>
                <p>
                  {text(
                    c(
                      'سجّل السداد الفعلي بالتاريخ المطلوب، أو غيّر تاريخ استحقاق القسط إذا تم تأجيله.',
                      'Record the actual payment date, or reschedule the installment due date if postponed.'
                    )
                  )}
                </p>
                <label>
                  {text(c(`مبلغ الدفعة (${installmentPaymentTarget.currency})`, `Payment amount (${installmentPaymentTarget.currency})`))}
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={installmentPaymentAmount}
                    onChange={e => {
                      const nextVal = e.target.value;
                      setInstallmentPaymentAmount(nextVal);
                      if (selectedFundingAcc && selectedFundingAcc.currency !== installmentPaymentTarget.currency) {
                        const num = parseFlexibleNumber(nextVal);
                        const conv =
                          num > 0
                            ? convertInstallmentAmountForAccount(num, installmentPaymentTarget.currency, selectedFundingAcc.currency, egpToKwd)
                            : null;
                        setInstallmentPaymentConvertedAmount(conv !== null && conv > 0 ? String(conv) : '');
                      }
                    }}
                  />
                </label>
                <label>
                  {text(c('تاريخ السداد الفعلي', 'Actual payment date'))}
                  <input type="date" required value={installmentPaymentDate} onChange={e => setInstallmentPaymentDate(e.target.value)} />
                </label>
                {installmentPaymentTarget.assetId &&
                  (() => {
                    const asset = (all.wealth ?? []).find(row => row.id === installmentPaymentTarget.assetId);
                    const share = parseFlexibleNumber(asset?.ownershipSharePercent ?? '100');
                    return asset && share < 100 ? (
                      <label>
                        {text(c('من يسدد هذه الدفعة؟', 'Who is paying this amount?'))}
                        <select
                          value={installmentPaymentPayer}
                          onChange={e => {
                            const nextPayer = e.target.value as 'owner' | 'partner';
                            setInstallmentPaymentPayer(nextPayer);
                            const total = parseFlexibleNumber(installmentPaymentTarget.amount || 0);
                            const ownerShare = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
                            const paid = (installmentPaymentTarget.payments ?? [])
                              .filter(payment => payment.payer === nextPayer)
                              .reduce((sum, payment) => sum + parseFlexibleNumber(payment.amount || 0), 0);
                            setInstallmentPaymentAmount(
                              String(Math.max(0, total * (nextPayer === 'owner' ? ownerShare : 1 - ownerShare) - paid))
                            );
                          }}
                        >
                          <option value="owner">{text(c('حصتي أنا', 'My share'))}</option>
                          <option value="partner">{asset.partnerName || text(c('حصة الشريك', 'Partner share'))}</option>
                        </select>
                      </label>
                    ) : null;
                  })()}
                {installmentPaymentPayer === 'owner' && (
                  <label>
                    {text(c('السداد من حساب / كاش (مصري أو كويتي — اختياري)', 'Pay from bank / cash (EGP or KWD — optional)'))}
                    <select
                      value={installmentPaymentAccountId}
                      onChange={e => {
                        const nextId = e.target.value;
                        setInstallmentPaymentAccountId(nextId);
                        const acc = (all.money ?? []).find(r => r.id === nextId);
                        if (acc && acc.currency !== installmentPaymentTarget.currency) {
                          const num = parseFlexibleNumber(installmentPaymentAmount);
                          const conv =
                            num > 0
                              ? convertInstallmentAmountForAccount(num, installmentPaymentTarget.currency, acc.currency, egpToKwd)
                              : null;
                          setInstallmentPaymentConvertedAmount(conv !== null && conv > 0 ? String(conv) : '');
                        } else {
                          setInstallmentPaymentConvertedAmount('');
                        }
                      }}
                    >
                      <option value="">{text(c('بدون ربط بحساب (تسجيل السداد فقط)', 'No linked account (record payment only)'))}</option>
                      {(all.money ?? [])
                        .filter(
                          row =>
                            !row.isDemo &&
                            (row.kind === 'bank' || row.kind === 'cash') &&
                            isCompatibleInstallmentAccount(row.currency, installmentPaymentTarget.currency)
                        )
                        .map(row => (
                          <option key={row.id} value={row.id}>
                            {row.title} · {row.currency}
                            {row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {installmentPaymentPayer === 'owner' && isCrossCur && selectedFundingAcc && (
                  <label>
                    {text(
                      c(
                        `المبلغ المخصوم من الحساب (${selectedFundingAcc.currency})`,
                        `Amount deducted from account (${selectedFundingAcc.currency})`
                      )
                    )}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={installmentPaymentConvertedAmount}
                      onChange={e => setInstallmentPaymentConvertedAmount(e.target.value)}
                    />
                    {(() => {
                      const rawInstAmt = parseFlexibleNumber(installmentPaymentAmount);
                      const rawAccAmt = parseFlexibleNumber(installmentPaymentConvertedAmount);
                      const instCurUpper = (installmentPaymentTarget.currency || '').toUpperCase();
                      const accCurUpper = (selectedFundingAcc.currency || '').toUpperCase();
                      const egpPerKwd =
                        rawInstAmt > 0 && rawAccAmt > 0
                          ? instCurUpper === 'EGP' && accCurUpper === 'KWD'
                            ? rawInstAmt / rawAccAmt
                            : instCurUpper === 'KWD' && accCurUpper === 'EGP'
                              ? rawAccAmt / rawInstAmt
                              : null
                          : null;
                      return (
                        <>
                          {egpPerKwd && Number.isFinite(egpPerKwd) && (
                            <small className="aw-footnote" style={{ color: '#0f766e', fontWeight: 700 }}>
                              {text(
                                c(
                                  `سعر الصرف وقت الدفع: 1 د.ك = ${egpPerKwd.toFixed(2)} ج.م — يُعتمد سداد قيمة القسط المدخلة (${installmentPaymentAmount || '0'} ${installmentPaymentTarget.currency}) بالكامل وفق هذا السعر.`,
                                  `Payment exchange rate: 1 KWD = ${egpPerKwd.toFixed(2)} EGP — settles ${installmentPaymentAmount || '0'} ${installmentPaymentTarget.currency} at this rate.`
                                )
                              )}
                            </small>
                          )}
                          <small className="aw-footnote">
                            {text(
                              c(
                                `سداد بعملة مختلفة: سيتم خصم هذا المبلغ من «${selectedFundingAcc.title}» (${selectedFundingAcc.currency}) مع اعتماد القيمة المدخلة من القسط (${installmentPaymentTarget.currency}).`,
                                `Cross-currency payment: this amount will be deducted from "${selectedFundingAcc.title}" (${selectedFundingAcc.currency}) while settling the entered installment amount (${installmentPaymentTarget.currency}).`
                              )
                            )}
                          </small>
                        </>
                      );
                    })()}
                  </label>
                )}
                <footer>
                  <button
                    type="button"
                    className="aw-secondary"
                    onClick={() => {
                      const targetRow = installmentPaymentTarget;
                      setInstallmentPaymentTarget(null);
                      if (section === 'installments') openEdit(targetRow);
                      else setEditingLinkedInstallment(targetRow);
                    }}
                  >
                    <CalendarDays size={15} />
                    <span>{text(c('تغيير تاريخ القسط', 'Change due date'))}</span>
                  </button>
                  <button type="button" className="aw-secondary" onClick={() => setInstallmentPaymentTarget(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                  <button type="button" className="aw-primary" onClick={confirmInstallmentPayment}>
                    <Check size={16} />
                    {text(c('تأكيد السداد', 'Confirm payment'))}
                  </button>
                </footer>
              </section>
            </div>
          );
        })()}

      {installmentDeleteTarget && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget && !deletingInstallment) setInstallmentDeleteTarget(null);
          }}
        >
          <section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(c('تأكيد الحذف', 'CONFIRM DELETION'))}</span>
                <h2>{text(c('حذف من جدول الأقساط؟', 'Delete installment schedule data?'))}</h2>
              </div>
              <button
                type="button"
                aria-label={text(c('إغلاق', 'Close'))}
                disabled={deletingInstallment}
                onClick={() => setInstallmentDeleteTarget(null)}
              >
                <X size={20} />
              </button>
            </header>
            <p>
              {installmentDeleteTarget.kind === 'row'
                ? text(
                    c(
                      'سيتم حذف هذا القسط من جدول الشقة نفسه، وحذف أي حركة مالية مرتبطة به. لن يتم حذف الشقة من موديول الثروة.',
                      'This installment will be removed from the apartment schedule itself, along with linked ledger entries. The property will remain in Wealth.'
                    )
                  )
                : text(
                    c(
                      'سيتم حذف الجدول وكل أقساطه وحركاته المالية المرتبطة. سيظل الأصل العقاري محفوظاً في موديول الثروة.',
                      'This will delete the schedule, all its installments, and linked ledger entries. The property asset will remain in Wealth.'
                    )
                  )}
            </p>
            <strong>
              {installmentDeleteTarget.kind === 'row' ? installmentDeleteTarget.record.title : installmentDeleteTarget.group.head.title}
            </strong>
            <footer>
              <button type="button" className="aw-secondary" disabled={deletingInstallment} onClick={() => setInstallmentDeleteTarget(null)}>
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="button" className="aw-primary" disabled={deletingInstallment} onClick={() => void confirmInstallmentDelete()}>
                <Trash2 size={16} />
                {text(c(deletingInstallment ? 'جارٍ التحقق…' : 'تأكيد الحذف بالبصمة', deletingInstallment ? 'Verifying…' : 'Confirm with biometrics'))}
              </button>
            </footer>
          </section>
        </div>
      )}

      {commitmentDeleteTarget && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setCommitmentDeleteTarget(null);
          }}
        >
          <section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(c('تأكيد الحذف', 'CONFIRM DELETION'))}</span>
                <h2>{text(c('حذف الالتزام؟', 'Delete commitment?'))}</h2>
              </div>
              <button type="button" aria-label={text(c('إغلاق', 'Close'))} onClick={() => setCommitmentDeleteTarget(null)}>
                <X size={20} />
              </button>
            </header>
            <p>
              {text(
                c(
                  'سيتم حذف هذا الالتزام وتكراراته المرتبطة به نهائياً. لا يمكن التراجع عن الحذف.',
                  'This commitment and its linked recurrences will be permanently deleted. This cannot be undone.'
                )
              )}
            </p>
            <strong>{commitmentDeleteTarget.title}</strong>
            <footer>
              <button type="button" className="aw-secondary" onClick={() => setCommitmentDeleteTarget(null)}>
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="button" className="aw-primary" onClick={confirmCommitmentDelete}>
                <Trash2 size={16} />
                {text(c('تأكيد الحذف', 'Delete commitment'))}
              </button>
            </footer>
          </section>
        </div>
      )}

      {bankMoveDeleteTarget &&
        (() => {
          const isBankLinked = isBankImportedMoneyMovement(bankMoveDeleteTarget);
          const isDirectImport = isDirectBankImportedRow(bankMoveDeleteTarget);
          const isMatchedManual = isBankLinked && !isDirectImport;
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setBankMoveDeleteTarget(null);
              }}
            >
              <section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('تأكيد الحذف', 'CONFIRM DELETION'))}</span>
                    <h2>
                      {text(
                        isMatchedManual
                          ? c('إدارة الحركة المرتبطة برسالة البنك', 'Manage bank-linked transaction')
                          : isDirectImport
                            ? c('حذف الحركة المستوردة؟', 'Delete imported transaction?')
                            : c('حذف الحركة المالية؟', 'Delete transaction?')
                      )}
                    </h2>
                  </div>
                  <button type="button" aria-label={text(c('إغلاق', 'Close'))} onClick={() => setBankMoveDeleteTarget(null)}>
                    <X size={20} />
                  </button>
                </header>
                <p>
                  {text(
                    isMatchedManual
                      ? c(
                          'هذه حركة مسجلة مسبقاً وتم ربطها برسالة البنك. يمكنك إلغاء الربط فقط مع الاحتفاظ بالحركة، أو حذف الحركة نهائياً.',
                          'This transaction was previously recorded and matched to a bank message. You can unlink it while keeping the entry, or delete the transaction permanently.'
                        )
                      : c(
                          'سيتم حذف هذه الحركة نهائياً وإعادة احتساب رصيد الحساب فوراً.',
                          'This transaction will be permanently deleted and your account balance will recalculate immediately.'
                        )
                  )}
                </p>
                <strong>
                  {bankMoveDeleteTarget.title || bankMoveDeleteTarget.category || '—'} ·{' '}
                  <bdi dir="ltr">{currencyFormat(String(bankMoveDeleteTarget.amount || 0), bankMoveDeleteTarget.currency || 'KWD', language)}</bdi>
                </strong>
                <footer>
                  <button type="button" className="aw-secondary" onClick={() => setBankMoveDeleteTarget(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                  {isMatchedManual && (
                    <button type="button" className="aw-secondary" onClick={confirmUnlinkBankMove}>
                      {text(c('إلغاء الربط فقط', 'Unlink only'))}
                    </button>
                  )}
                  <button type="button" className="aw-primary" onClick={confirmDeleteBankMove}>
                    <Trash2 size={16} />
                    {text(c('حذف الحركة', 'Delete transaction'))}
                  </button>
                </footer>
              </section>
            </div>
          );
        })()}

      {reclassifyMoveTarget &&
        (() => {
          const entityList = (all.people ?? []).filter(item => !item.isDemo);
          const filteredEntities =
            reclassifyDraft.accountingType === 'company'
              ? entityList.filter(item => item.entityType === 'company')
              : entityList.filter(item => (item.entityType ?? 'person') !== 'company');
          const otherAccounts = (all.money ?? []).filter(
            row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.id !== reclassifyMoveTarget.accountId
          );
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setReclassifyMoveTarget(null);
              }}
            >
              <form className="aw-modal" onSubmit={confirmReclassifyMove} dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('التصنيف المحاسبي للحركة', 'TRANSACTION ACCOUNTING CLASSIFICATION'))}</span>
                    <h2>{reclassifyMoveTarget.title || '—'}</h2>
                  </div>
                  <button type="button" aria-label={text(c('إغلاق', 'Close'))} onClick={() => setReclassifyMoveTarget(null)}>
                    <X size={20} />
                  </button>
                </header>
                <p className="aw-footnote">
                  {reclassifyMoveTarget.date || '—'} ·{' '}
                  <bdi dir="ltr">{currencyFormat(String(reclassifyMoveTarget.amount || 0), reclassifyMoveTarget.currency || 'KWD', language)}</bdi>
                </p>
                <label>
                  {text(c('التصنيف المحاسبي', 'Accounting class'))}
                  <select
                    value={reclassifyDraft.accountingType}
                    onChange={e => {
                      const nextType = e.target.value as StatementAccountingType;
                      setReclassifyDraft(prev => ({
                        ...prev,
                        accountingType: nextType,
                        category:
                          nextType === 'personal_expense'
                            ? moneyCategories.expense[0] || 'أخرى'
                            : nextType === 'personal_income'
                              ? moneyCategories.income[0] || 'أخرى'
                              : '',
                        counterpartyId: '',
                        counterpartyName: '',
                        transferAccountId: '',
                      }));
                    }}
                  >
                    <option value="unclassified">{text(c('غير مصنفة', 'Unclassified'))}</option>
                    <option value="personal_expense">{text(c('مصروف شخصي', 'Personal expense'))}</option>
                    <option value="personal_income">{text(c('إيراد شخصي', 'Personal income'))}</option>
                    <option value="person">{text(c('حركة تخص شخصًا', 'Person ledger'))}</option>
                    <option value="company">{text(c('أموال تخص الشركة', 'Company funds'))}</option>
                    <option value="custody">{text(c('أمانات وأموال للغير', 'Third-party custody'))}</option>
                    <option value="internal_transfer">{text(c('تحويل بين حساباتي', 'Internal transfer'))}</option>
                  </select>
                </label>
                {(reclassifyDraft.accountingType === 'personal_expense' || reclassifyDraft.accountingType === 'personal_income') && (
                  <label>
                    {text(c('التصنيف', 'Category'))}
                    <select
                      value={reclassifyDraft.category}
                      onChange={e => setReclassifyDraft(prev => ({ ...prev, category: e.target.value }))}
                    >
                      {(reclassifyDraft.accountingType === 'personal_expense' ? moneyCategories.expense : moneyCategories.income).map(cat => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(reclassifyDraft.accountingType === 'person' ||
                  reclassifyDraft.accountingType === 'custody' ||
                  reclassifyDraft.accountingType === 'company') && (
                  <>
                    <label>
                      {text(reclassifyDraft.accountingType === 'company' ? c('اختر الشركة / الجهة', 'Select company / entity') : c('اختر الشخص', 'Select person'))}
                      <select
                        value={reclassifyDraft.counterpartyId}
                        onChange={e => {
                          const picked = entityList.find(item => item.id === e.target.value);
                          setReclassifyDraft(prev => ({
                            ...prev,
                            counterpartyId: e.target.value,
                            counterpartyName: picked?.title || prev.counterpartyName,
                          }));
                        }}
                      >
                        <option value="">{text(c('— أو اكتب اسمًا جديدًا أدناه —', '— or enter a new name below —'))}</option>
                        {filteredEntities.map(item => (
                          <option key={item.id} value={item.id}>
                            {item.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {text(reclassifyDraft.accountingType === 'company' ? c('أو اسم شركة جديدة', 'Or new company name') : c('أو اسم شخص جديد', 'Or new person name'))}
                      <input
                        value={reclassifyDraft.counterpartyName}
                        onChange={e => setReclassifyDraft(prev => ({ ...prev, counterpartyId: '', counterpartyName: e.target.value }))}
                        placeholder={text(reclassifyDraft.accountingType === 'company' ? c('اسم الشركة', 'Company name') : c('اسم الشخص', 'Person name'))}
                      />
                    </label>
                  </>
                )}
                {reclassifyDraft.accountingType === 'internal_transfer' && (
                  <label>
                    {text(c('الحساب المقابل', 'Counterpart account'))}
                    <select
                      value={reclassifyDraft.transferAccountId}
                      onChange={e => setReclassifyDraft(prev => ({ ...prev, transferAccountId: e.target.value }))}
                    >
                      <option value="">{text(c('اختر الحساب المقابل', 'Select counterpart account'))}</option>
                      {otherAccounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.title} · {acc.currency}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <footer>
                  <button type="button" className="aw-secondary" onClick={() => setReclassifyMoveTarget(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                  <button type="submit" className="aw-primary">
                    <Check size={16} />
                    {text(c('حفظ التصنيف', 'Save classification'))}
                  </button>
                </footer>
              </form>
            </div>
          );
        })()}

      {editingSchedule &&
        (() => {
          const scheduleRowsForEdit = (all.installments ?? [])
            .filter(row => (row.scheduleId ?? row.id) === editingSchedule.id)
            .slice()
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
          const editCur = editingSchedule.currency || 'EGP';
          const fmtEditRowOption = (row: RecordItem, idx: number) => {
            const amt = new Intl.NumberFormat('en-US', { maximumFractionDigits: editCur === 'KWD' ? 3 : 0 }).format(
              parseFlexibleNumber(row.amount || 0)
            );
            const st = row.status === 'paid' ? text(c('مدفوع', 'Paid')) : text(c('متبقي', 'Unpaid'));
            return `#${idx + 1} · ${row.date || '—'} · ${amt} ${editCur} (${st})`;
          };
          const linkedPropAsset = scheduleRowsForEdit[0]?.assetId
            ? (all.wealth ?? []).find(a => a.id === scheduleRowsForEdit[0].assetId)
            : undefined;
          const editUnitVal = computePropertyFinancials(linkedPropAsset, scheduleRowsForEdit).propertyValue;
          const editAreaNum = parseFlexibleNumber(editingSchedule.area || 0);
          const autoPpmPreview = editAreaNum > 0 && editUnitVal > 0 ? Math.round(editUnitVal / editAreaNum) : 0;
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setEditingSchedule(null);
              }}
            >
              <form className="aw-modal" onSubmit={saveScheduleEdit} dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('تعديل الجدول', 'EDIT SCHEDULE'))}</span>
                    <h2>{editingSchedule.title || text(c('تعديل جدول الأقساط', 'Edit installment schedule'))}</h2>
                  </div>
                  <button type="button" onClick={() => setEditingSchedule(null)} aria-label={text(c('إغلاق', 'Close'))}>
                    <X size={20} />
                  </button>
                </header>
                <label>
                  {text(c('اسم الجدول / العقار', 'Schedule / property name'))}
                  <input required value={editingSchedule.title} onChange={e => setEditingSchedule({ ...editingSchedule, title: e.target.value })} />
                </label>
                <div className="aw-form-grid">
                  <label>
                    {text(c('نوع الجدول', 'Schedule type'))}
                    <select
                      value={editingSchedule.scheduleType}
                      onChange={e => {
                        const t = e.target.value as 'property' | 'association' | 'other';
                        setEditingSchedule({ ...editingSchedule, scheduleType: t, currency: t === 'association' ? 'EGP' : editingSchedule.currency });
                      }}
                    >
                      <option value="property">{text(c('شقة / عقار', 'Property'))}</option>
                      <option value="association">{text(c('جمعية', 'Association'))}</option>
                      <option value="other">{text(c('أقساط أخرى', 'Other installments'))}</option>
                    </select>
                  </label>
                  <label>
                    {text(c('العملة', 'Currency'))}
                    <select
                      value={editingSchedule.currency}
                      onChange={e => setEditingSchedule({ ...editingSchedule, currency: e.target.value, accountId: '' })}
                      disabled={editingSchedule.scheduleType === 'association'}
                    >
                      {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)', 'Funding / collection account (EGP or KWD — optional)'))}
                  <select value={editingSchedule.accountId} onChange={e => setEditingSchedule({ ...editingSchedule, accountId: e.target.value })}>
                    <option value="">{text(c('بدون ربط بحساب', 'No linked account'))}</option>
                    {(all.money ?? [])
                      .filter(row => (row.kind === 'bank' || row.kind === 'cash') && isCompatibleInstallmentAccount(row.currency, editingSchedule.currency))
                      .map(row => (
                        <option key={row.id} value={row.id}>
                          {row.title} · {row.currency}
                          {row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}
                        </option>
                      ))}
                  </select>
                </label>
                {editingSchedule.scheduleType === 'property' && (
                  <>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المساحة (م²)', 'Area (m²)'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.area}
                          onChange={e => setEditingSchedule({ ...editingSchedule, area: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('سعر المتر دون الوديعة', 'Price per m² (excl. deposit)'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.pricePerMeter}
                          onChange={e => setEditingSchedule({ ...editingSchedule, pricePerMeter: e.target.value })}
                          placeholder={
                            autoPpmPreview > 0
                              ? text(
                                  c(
                                    `تلقائي: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`,
                                    `Auto: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`
                                  )
                                )
                              : text(c('يُحسب تلقائياً من المساحة', 'Auto-calculated from area'))
                          }
                        />
                      </label>
                    </div>
                    <label>
                      {text(c('تحديد الدفعة المقدمة (المقدم)', 'Select down payment source'))}
                      <select
                        value={editingSchedule.downPaymentSourceRowId}
                        onChange={e => {
                          const rowId = e.target.value;
                          const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                          if (picked) {
                            setEditingSchedule({
                              ...editingSchedule,
                              downPaymentSourceRowId: rowId,
                              downPayment: String(parseFlexibleNumber(picked.amount || 0)),
                              downPaymentDate: picked.paidDate || picked.date || '',
                              downPaymentStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                              downPaymentPaymentMethod: picked.paymentMethod || editingSchedule.downPaymentPaymentMethod,
                            });
                          } else {
                            setEditingSchedule({ ...editingSchedule, downPaymentSourceRowId: '' });
                          }
                        }}
                      >
                        <option value="">{text(c('إدخال يدوي (أو تعديل المقدم الحالي)', 'Manual entry (or keep current)'))}</option>
                        {scheduleRowsForEdit
                          .filter(r => r.id !== editingSchedule.maintenanceSourceRowId)
                          .map((r, idx) => (
                            <option key={r.id} value={r.id}>
                              {text(c('من الجدول: ', 'From schedule: '))}
                              {fmtEditRowOption(r, idx)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('قيمة المقدم', 'Down payment'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.downPayment}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPayment: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة المقدم', 'Down payment status'))}
                        <select
                          value={editingSchedule.downPaymentStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('متوقع / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('تاريخ المقدم', 'Down payment date'))}
                        <input
                          type="date"
                          value={editingSchedule.downPaymentDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentDate: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('طريقة دفع المقدم', 'Down payment method'))}
                        <select
                          value={editingSchedule.downPaymentPaymentMethod}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentPaymentMethod: e.target.value })}
                        >
                          <option value="">{text(c('غير محدد', 'Not specified'))}</option>
                          {editingSchedule.currency === 'EGP' ? (
                            <option value="qnb_bank">{text(c('بنك QNB', 'QNB Bank'))}</option>
                          ) : (
                            <>
                              <option value="cash">{text(c('كاش', 'Cash'))}</option>
                              <option value="warba_bank">{text(c('بنك وربة', 'Warba Bank'))}</option>
                              <option value="burgan_bank">{text(c('بنك برقان', 'Burgan Bank'))}</option>
                              <option value="warba_visa">{text(c('فيزا وربة', 'Warba Visa'))}</option>
                              <option value="kfh_visa">{text(c('فيزا بيت التمويل', 'KFH Visa'))}</option>
                            </>
                          )}
                          {editingSchedule.downPaymentPaymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(editingSchedule.downPaymentPaymentMethod) && (
                            <option value={editingSchedule.downPaymentPaymentMethod}>{editingSchedule.downPaymentPaymentMethod === 'bank' ? text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')) : editingSchedule.downPaymentPaymentMethod === 'card' ? text(c('بطاقة (قديمة)', 'Legacy card')) : editingSchedule.downPaymentPaymentMethod === 'visa' ? 'Visa (legacy)' : editingSchedule.downPaymentPaymentMethod}</option>
                          )}
                        </select>
                      </label>
                    </div>
                    <label>
                      {text(c('ملاحظات المقدم', 'Down payment notes'))}
                      <input
                        value={editingSchedule.downPaymentNotes}
                        onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentNotes: e.target.value })}
                        placeholder={text(c('ملاحظات اختيارية', 'Optional notes'))}
                      />
                    </label>
                    <label>
                      {text(c('تحديد وديعة الصيانة', 'Select maintenance deposit source'))}
                      <select
                        value={editingSchedule.maintenanceSourceRowId}
                        onChange={e => {
                          const rowId = e.target.value;
                          const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                          if (picked) {
                            setEditingSchedule({
                              ...editingSchedule,
                              maintenanceSourceRowId: rowId,
                              maintenanceDeposit: String(parseFlexibleNumber(picked.amount || 0)),
                              maintenanceDate: picked.paidDate || picked.date || '',
                              maintenanceDepositStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                            });
                          } else {
                            setEditingSchedule({ ...editingSchedule, maintenanceSourceRowId: '' });
                          }
                        }}
                      >
                        <option value="">{text(c('إدخال يدوي (أو بدون ربط بصف)', 'Manual entry (not linked to a row)'))}</option>
                        {scheduleRowsForEdit
                          .filter(r => r.id !== editingSchedule.downPaymentSourceRowId)
                          .map((r, idx) => (
                            <option key={r.id} value={r.id}>
                              {text(c('من الجدول: ', 'From schedule: '))}
                              {fmtEditRowOption(r, idx)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('وديعة الصيانة', 'Maintenance deposit'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.maintenanceDeposit}
                          onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDeposit: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('تاريخ الوديعة', 'Maintenance date'))}
                        <input
                          type="date"
                          value={editingSchedule.maintenanceDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDate: e.target.value })}
                        />
                      </label>
                    </div>
                    <label>
                      {text(c('حالة الوديعة', 'Maintenance status'))}
                      <select
                        value={editingSchedule.maintenanceDepositStatus}
                        onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDepositStatus: e.target.value as 'paid' | 'upcoming' })}
                      >
                        <option value="upcoming">{text(c('متوقع / غير مدفوع', 'Upcoming / unpaid'))}</option>
                        <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المصاريف الإدارية', 'Administrative fees'))}
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={editingSchedule.adminFees}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFees: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة الرسوم الإدارية', 'Administrative fees status'))}
                        <select
                          value={editingSchedule.adminFeesStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFeesStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('تاريخ الرسوم الإدارية', 'Administrative fees date'))}
                        <input
                          type="date"
                          value={editingSchedule.adminFeesDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFeesDate: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('رسوم التأمين', 'Insurance fee'))}
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={editingSchedule.insuranceFee}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceFee: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('حالة التأمين', 'Insurance status'))}
                        <select
                          value={editingSchedule.insuranceStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                      <label>
                        {text(c('تاريخ التأمين', 'Insurance date'))}
                        <input
                          type="date"
                          value={editingSchedule.insuranceDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceDate: e.target.value })}
                        />
                      </label>
                    </div>
                  </>
                )}
                <label>
                  {text(c('تحديث قيمة كل الأقساط غير المدفوعة (اختياري)', 'Update all unpaid installments amount (optional)'))}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingSchedule.unpaidAmountOverride}
                    onChange={e => setEditingSchedule({ ...editingSchedule, unpaidAmountOverride: e.target.value })}
                    placeholder={text(c('اتركه فارغاً للإبقاء على المبالغ الحالية', 'Leave empty to keep current amounts'))}
                  />
                </label>
                <footer>
                  <button type="button" className="aw-secondary" onClick={() => setEditingSchedule(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                  <button type="submit" className="aw-primary">
                    <Check size={16} />
                    {text(c('حفظ التعديلات', 'Save changes'))}
                  </button>
                </footer>
              </form>
            </div>
          );
        })()}

      {modal && section === 'commitments' ? (
        <CommitmentsModal ctrl={ctrl} />
      ) : modal ? (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <form className="aw-modal" noValidate onSubmit={section === 'installments' && !editing ? createSchedule : save} dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(cfg.item)}</span>
                <h2>{text(editing ? c('تعديل السجل', 'Edit record') : cfg.action)}</h2>
              </div>
              <button type="button" onClick={closeModal} aria-label={text(c('إغلاق', 'Close'))}>
                <X size={20} />
              </button>
            </header>
            {section === 'money' && (
              <label>
                {text(c('نوع السجل المالي', 'Financial record type'))}
                <select
                  value={draft.kind ?? 'bank'}
                  onChange={e => {
                    const kind = e.target.value;
                    setDraft({
                      ...draft,
                      kind,
                      title:
                        kind === 'bank'
                          ? 'حساب بنكي جديد'
                          : kind === 'cash'
                            ? 'حساب كاش جديد'
                            : kind === 'income'
                              ? 'إيراد جديد'
                              : kind === 'expense'
                                ? 'مصروف جديد'
                                : 'تحويل جديد',
                      openingBalance: kind === 'bank' || kind === 'cash' ? draft.openingBalance || draft.amount || '0' : draft.openingBalance,
                      accountId: kind === 'income' || kind === 'expense' ? draft.accountId : '',
                      accountName: kind === 'income' || kind === 'expense' ? draft.accountName : '',
                      creditCardId: kind === 'income' || kind === 'expense' ? draft.creditCardId : '',
                      fromAccountId: kind === 'transfer' ? draft.fromAccountId : '',
                      fromAccount: kind === 'transfer' ? draft.fromAccount : '',
                      toAccountId: kind === 'transfer' ? draft.toAccountId : '',
                      toAccount: kind === 'transfer' ? draft.toAccount : '',
                      toCurrency: kind === 'transfer' ? draft.toCurrency : undefined,
                      convertedAmount: kind === 'transfer' ? draft.convertedAmount : undefined,
                      transferFee: kind === 'transfer' ? draft.transferFee : undefined,
                    });
                  }}
                >
                  <option value="bank">{text(c('حساب بنكي', 'Bank account'))}</option>
                  <option value="cash">{text(c('محفظة نقدية', 'Cash wallet'))}</option>
                  <option value="income">{text(c('إيراد', 'Income'))}</option>
                  <option value="expense">{text(c('مصروف', 'Expense'))}</option>
                  <option value="transfer">{text(c('تحويل بين الحسابات', 'Between my accounts'))}</option>
                  <option value="party_transfer">{text(c('تحويل مع شخص / شركة', 'Transfer with person / company'))}</option>
                </select>
              </label>
            )}
            <label>
              {text(
                section === 'money'
                  ? draft.kind === 'bank'
                    ? c('اسم البنك', 'Bank name')
                    : draft.kind === 'cash'
                      ? c('اسم المحفظة النقدية', 'Cash wallet name')
                      : draft.kind === 'expense'
                        ? c('بيان المصروف', 'Expense description')
                        : draft.kind === 'income'
                          ? c('بيان الإيراد', 'Income description')
                          : draft.kind === 'transfer'
                            ? c('بيان التحويل', 'Transfer description')
                            : c('اسم الحركة', 'Transaction name')
                  : cfg.fields
              )}
              <input
                autoFocus
                required
                value={draft.title}
                onChange={e => setDraft({ ...draft, title: e.target.value })}
                placeholder={text(c('اكتب الاسم هنا', 'Enter a name'))}
              />
            </label>
            {section === 'goals' && (
              <>
                <div className="aw-form-grid">
                  <label>
                    {text(c('المبلغ المدخر حالياً', 'Already saved'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft.goalSavedAmount ?? '0'}
                      onChange={e => setDraft({ ...draft, goalSavedAmount: e.target.value })}
                    />
                  </label>
                  <label>
                    {text(c('الموعد المستهدف', 'Target date'))}
                    <input
                      type="date"
                      value={draft.goalDeadline ?? draft.date}
                      onChange={e => setDraft({ ...draft, goalDeadline: e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  {text(c('أولوية الهدف', 'Goal priority'))}
                  <select
                    value={draft.priority ?? 'important'}
                    onChange={e => setDraft({ ...draft, priority: e.target.value as RecordItem['priority'] })}
                  >
                    <option value="essential">{text(c('أساسي', 'Essential'))}</option>
                    <option value="important">{text(c('مهم', 'Important'))}</option>
                    <option value="flexible">{text(c('مرن', 'Flexible'))}</option>
                  </select>
                </label>
              </>
            )}
            {section === 'wealth' && (
              <>
                <div className="aw-form-grid">
                  <label>
                    {text(c('نوع الأصل', 'Asset type'))}
                    <select
                      value={draft.assetType ?? 'property'}
                      onChange={e => setDraft({ ...draft, assetType: e.target.value as RecordItem['assetType'] })}
                    >
                      <option value="property">{text(c('عقار', 'Property'))}</option>
                      <option value="vehicle">{text(c('سيارة', 'Vehicle'))}</option>
                      <option value="gold">{text(c('ذهب ومجوهرات', 'Gold & jewellery'))}</option>
                      <option value="investment">{text(c('استثمار', 'Investment'))}</option>
                      <option value="other">{text(c('أصل آخر', 'Other asset'))}</option>
                    </select>
                  </label>
                  <label>
                    {text(c('الالتزامات المتبقية المرتبطة', 'Outstanding linked liabilities'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft.liabilityAmount ?? ''}
                      onChange={e => setDraft({ ...draft, liabilityAmount: e.target.value })}
                      placeholder="0"
                    />
                    <small className="aw-footnote">
                      {text(
                        c(
                          'لغير العقارات أو عند عدم وجود جدول أقساط مرتبط. لا تكرر التزامًا مسجلًا في جدول العقار.',
                          'For non-property assets or when no linked installment schedule exists. Do not duplicate a liability already recorded in a property schedule.'
                        )
                      )}
                    </small>
                  </label>
                </div>
                <div className="aw-form-grid">
                  <label>
                    {text(c('سعر الشراء الأصلي', 'Original purchase price'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft.purchaseAmount ?? ''}
                      onChange={e => setDraft({ ...draft, purchaseAmount: e.target.value })}
                      placeholder="0"
                    />
                  </label>
                  <label>
                    {text(c('تاريخ الشراء', 'Purchase date'))}
                    <input type="date" value={draft.purchaseDate ?? ''} onChange={e => setDraft({ ...draft, purchaseDate: e.target.value })} />
                  </label>
                </div>
                {(draft.assetType ?? 'property') === 'property' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('الإيجار الشهري المتوقع', 'Expected monthly rent'))}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draft.rentalIncomeMonthly ?? ''}
                        onChange={e => setDraft({ ...draft, rentalIncomeMonthly: e.target.value })}
                        placeholder="0"
                      />
                    </label>
                    <label>
                      {text(c('المساحة (م²)', 'Area (m²)'))}
                      <input type="text" inputMode="decimal" value={draft.area ?? ''} onChange={e => setDraft({ ...draft, area: e.target.value })} />
                    </label>
                  </div>
                )}
                {draft.assetType === 'vehicle' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('الشركة المصنعة', 'Make'))}
                      <input value={draft.vehicleMake ?? ''} onChange={e => setDraft({ ...draft, vehicleMake: e.target.value })} />
                    </label>
                    <label>
                      {text(c('الموديل', 'Model'))}
                      <input value={draft.vehicleModel ?? ''} onChange={e => setDraft({ ...draft, vehicleModel: e.target.value })} />
                    </label>
                    <label>
                      {text(c('سنة الصنع', 'Model year'))}
                      <input
                        type="text"
                        inputMode="numeric"
                        value={draft.vehicleYear ?? ''}
                        onChange={e => setDraft({ ...draft, vehicleYear: e.target.value })}
                      />
                    </label>
                    <label>
                      {text(c('عداد الكيلومترات', 'Odometer (km)'))}
                      <input
                        type="text"
                        inputMode="numeric"
                        value={draft.vehicleOdometer ?? ''}
                        onChange={e => setDraft({ ...draft, vehicleOdometer: e.target.value })}
                      />
                    </label>
                  </div>
                )}
                {draft.assetType === 'gold' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('الوزن بالجرام', 'Weight (grams)'))}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draft.goldWeightGrams ?? ''}
                        onChange={e => setDraft({ ...draft, goldWeightGrams: e.target.value })}
                      />
                    </label>
                    <label>
                      {text(c('العيار', 'Karat'))}
                      <select value={draft.goldKarat ?? '21'} onChange={e => setDraft({ ...draft, goldKarat: e.target.value })}>
                        <option value="24">24</option>
                        <option value="22">22</option>
                        <option value="21">21</option>
                        <option value="18">18</option>
                        <option value="14">14</option>
                      </select>
                    </label>
                  </div>
                )}
                {draft.assetType === 'investment' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('عدد الوحدات / الأسهم', 'Units / shares'))}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draft.investmentUnits ?? ''}
                        onChange={e => setDraft({ ...draft, investmentUnits: e.target.value })}
                      />
                    </label>
                    <label>
                      {text(c('العائد السنوي المتوقع (%)', 'Expected annual return (%)'))}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draft.investmentAnnualReturn ?? ''}
                        onChange={e => setDraft({ ...draft, investmentAnnualReturn: e.target.value })}
                      />
                    </label>
                  </div>
                )}
                <div className="aw-form-grid">
                  <label>
                    {text(c('نسبة ملكيتي في الأصل (%)', 'My ownership share (%)'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft.ownershipSharePercent ?? '100'}
                      onChange={e => setDraft({ ...draft, ownershipSharePercent: e.target.value })}
                      placeholder="100"
                    />
                  </label>
                  <label>
                    {text(c('اسم الشريك (اختياري)', 'Partner name (optional)'))}
                    <input
                      value={draft.partnerName ?? ''}
                      onChange={e => setDraft({ ...draft, partnerName: e.target.value })}
                      placeholder={text(c('اسم الشريك', 'Partner name'))}
                    />
                  </label>
                </div>
                <div className="aw-form-grid">
                  <label>
                    {text(c('تاريخ آخر تقييم', 'Last valuation date'))}
                    <input
                      type="date"
                      value={draft.valuationDate ?? draft.date}
                      onChange={e => setDraft({ ...draft, valuationDate: e.target.value })}
                    />
                  </label>
                  <label>
                    {text(c('مصدر التقييم', 'Valuation source'))}
                    <input
                      value={draft.valuationSource ?? ''}
                      onChange={e => setDraft({ ...draft, valuationSource: e.target.value })}
                      placeholder={text(c('مثال: سعر السوق / مثمن', 'e.g. Market price / appraiser'))}
                    />
                  </label>
                </div>
              </>
            )}
            {section === 'people' && (
              <label>
                {text(c('نوع الحساب / الجهة', 'Entity type'))}
                <select
                  value={draft.entityType ?? 'person'}
                  onChange={e =>
                    setDraft({
                      ...draft,
                      entityType: e.target.value as 'person' | 'company',
                      category: e.target.value === 'company' ? 'شركة / جهة' : 'شخص',
                    })
                  }
                >
                  <option value="person">{text(c('شخص', 'Person'))}</option>
                  <option value="company">{text(c('شركة / جهة مستقلة', 'Independent company / entity'))}</option>
                </select>
              </label>
            )}
            {section === 'money' && (
              <>
                <div className="aw-form-grid">
                  <label>
                    {text(
                      c(
                        draft.kind === 'bank' || draft.kind === 'cash'
                          ? 'الرصيد الافتتاحي'
                          : draft.kind === 'transfer'
                            ? 'المبلغ الخارج من حساب المصدر'
                            : 'المبلغ',
                        draft.kind === 'bank' || draft.kind === 'cash'
                          ? 'Opening balance'
                          : draft.kind === 'transfer'
                            ? 'Amount sent from source account'
                            : 'Amount'
                      )
                    )}
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={draft.kind === 'bank' || draft.kind === 'cash' ? (draft.openingBalance ?? draft.amount) : draft.amount}
                      onChange={e =>
                        setDraft({
                          ...draft,
                          amount: e.target.value,
                          openingBalance: draft.kind === 'bank' || draft.kind === 'cash' ? e.target.value : draft.openingBalance,
                          convertedAmount: draft.kind === 'transfer' ? '' : draft.convertedAmount,
                        })
                      }
                    />
                  </label>
                  <label>
                    {text(c('العملة', 'Currency'))}
                    <select disabled={draft.kind === 'transfer' || draft.kind === 'party_transfer'} value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>
                      {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {draft.kind === 'bank' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('الدولة', 'Country'))}
                      <select value={draft.country ?? 'KW'} onChange={e => setDraft({ ...draft, country: e.target.value as 'EG' | 'KW' })}>
                        <option value="KW">{text(c('الكويت', 'Kuwait'))}</option>
                        <option value="EG">{text(c('مصر', 'Egypt'))}</option>
                      </select>
                    </label>
                    <label>
                      {text(c('آخر 4 أرقام من الحساب (اختياري)', 'Last 4 account digits (optional)'))}
                      <input
                        inputMode="numeric"
                        maxLength={4}
                        value={draft.accountNumber ?? ''}
                        onChange={e => setDraft({ ...draft, accountNumber: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                      />
                    </label>
                  </div>
                )}
                {(draft.kind === 'expense' || draft.kind === 'income') && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('التصنيف', 'Category'))}
                      <select value={draft.category ?? ''} onChange={e => setDraft({ ...draft, category: e.target.value })}>
                        <option value="">{text(c('اختر التصنيف', 'Choose category'))}</option>
                        {(draft.kind === 'expense' ? moneyCategories.expense : moneyCategories.income).map(x => (
                          <option key={x} value={x}>
                            {text(c(x, x))}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {text(c(draft.kind === 'expense' ? 'طريقة الدفع' : 'طريقة التحصيل', draft.kind === 'expense' ? 'Payment method' : 'Collection method'))}
                      <select value={draft.paymentMethod ?? ''} onChange={e => setDraft({ ...draft, paymentMethod: e.target.value })}>
                        <option value="">{text(c('غير محدد', 'Not specified'))}</option>
                        {draft.currency === 'EGP' ? (
                          <option value="qnb_bank">{text(c('بنك QNB', 'QNB Bank'))}</option>
                        ) : (
                          <>
                            <option value="cash">{text(c('كاش', 'Cash'))}</option>
                            <option value="warba_bank">{text(c('بنك وربة', 'Warba Bank'))}</option>
                            <option value="burgan_bank">{text(c('بنك برقان', 'Burgan Bank'))}</option>
                            <option value="warba_visa">{text(c('فيزا وربة', 'Warba Visa'))}</option>
                            <option value="kfh_visa">{text(c('فيزا بيت التمويل', 'KFH Visa'))}</option>
                          </>
                        )}
                        {draft.paymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(draft.paymentMethod) && (
                          <option value={draft.paymentMethod}>{draft.paymentMethod === 'bank' ? text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')) : draft.paymentMethod === 'card' ? text(c('بطاقة (قديمة)', 'Legacy card')) : draft.paymentMethod === 'visa' ? 'Visa (legacy)' : draft.paymentMethod}</option>
                        )}
                      </select>
                    </label>
                    <label>
                      {text(c('الحساب المرتبط', 'Linked account'))}
                      <select
                        required={draft.kind === 'income' || draft.kind === 'expense'}
                        value={draft.creditCardId ? 'card:' + draft.creditCardId : (draft.accountId ?? '')}
                        onChange={e => {
                          const value = e.target.value;
                          if (value.startsWith('card:')) {
                            const cardId = value.slice(5);
                            const card = linkedCreditCards.find(item => item.id === cardId);
                            setDraft({ ...draft, accountId: '', accountName: card ? 'بطاقة ائتمانية · ' + card.bank : '', creditCardId: cardId });
                          } else {
                            const account = (all.money ?? []).find(row => row.id === value);
                            setDraft({ ...draft, accountId: value, accountName: account?.title ?? '', creditCardId: '' });
                          }
                        }}
                      >
                        <option value="">{text(c('اختر البنك أو الكاش أو الفيزا', 'Select bank, cash, or credit card'))}</option>
                        <optgroup label={text(c('البنك والمحافظ النقدية', 'Bank and cash accounts'))}>
                          {(all.money ?? [])
                            .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.currency === draft.currency)
                            .map(row => (
                              <option key={row.id} value={row.id}>
                                {row.title} · {row.currency}
                              </option>
                            ))}
                        </optgroup>
                        {draft.currency === 'KWD' && linkedCreditCards.length > 0 && (
                          <optgroup label={text(c('البطاقات الائتمانية', 'Credit cards'))}>
                            {linkedCreditCards.map(card => (
                              <option key={card.id} value={'card:' + card.id}>
                                {card.bank} · {text(c('بطاقة ائتمانية', 'Credit card'))}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>
                  </div>
                )}
                {draft.kind === 'transfer' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('من حساب', 'From account'))}
                      <select
                        value={draft.fromAccountId ?? ''}
                        onChange={e => {
                          const account = (all.money ?? []).find(row => row.id === e.target.value);
                          setDraft({
                            ...draft,
                            fromAccountId: e.target.value,
                            fromAccount: account?.title ?? '',
                            currency: account?.currency ?? draft.currency,
                            convertedAmount: '',
                          });
                        }}
                      >
                        <option value="">{text(c('اختر الحساب', 'Select account'))}</option>
                        {(all.money ?? [])
                          .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
                          .map(row => (
                            <option key={row.id} value={row.id}>
                              {row.title} · {row.currency}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      {text(c('إلى حساب', 'To account'))}
                      <select
                        value={draft.toAccountId ?? ''}
                        onChange={e => {
                          const account = (all.money ?? []).find(row => row.id === e.target.value);
                          setDraft({
                            ...draft,
                            toAccountId: e.target.value,
                            toAccount: account?.title ?? '',
                            toCurrency: account?.currency ?? '',
                            convertedAmount: '',
                          });
                        }}
                      >
                        <option value="">{text(c('اختر الحساب', 'Select account'))}</option>
                        {(all.money ?? [])
                          .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
                          .map(row => (
                            <option key={row.id} value={row.id}>
                              {row.title} · {row.currency}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                )}
                {draft.kind === 'party_transfer' && (
                  <div className="aw-form-grid">
                    <label>
                      {text(c('اتجاه الحركة', 'Direction'))}
                      <select value={draft.transferPartyDirection ?? 'to'} onChange={e => setDraft({ ...draft, transferPartyDirection: e.target.value as 'from' | 'to', fromAccountId: '', toAccountId: '' })}>
                        <option value="to">{text(c('من حسابي إلى الطرف', 'My account to the party'))}</option>
                        <option value="from">{text(c('من الطرف إلى حسابي', 'Party to my account'))}</option>
                      </select>
                    </label>
                    <label>
                      {text(c('الحساب البنكي / النقدي', 'Bank / cash account'))}
                      <select required value={(draft.transferPartyDirection ?? 'to') === 'to' ? draft.fromAccountId ?? '' : draft.toAccountId ?? ''} onChange={e => {
                        const account = (all.money ?? []).find(row => row.id === e.target.value);
                        const direction = draft.transferPartyDirection ?? 'to';
                        setDraft({ ...draft, fromAccountId: direction === 'to' ? e.target.value : '', toAccountId: direction === 'from' ? e.target.value : '', fromAccount: direction === 'to' ? account?.title ?? '' : '', toAccount: direction === 'from' ? account?.title ?? '' : '', currency: account?.currency ?? draft.currency, convertedAmount: '' });
                      }}>
                        <option value="">{text(c('اختر الحساب', 'Select account'))}</option>
                        {(all.money ?? []).filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash')).map(row => <option key={row.id} value={row.id}>{row.title} · {row.currency}</option>)}
                      </select>
                    </label>
                    <label>
                      {text(c('نوع الطرف', 'Party type'))}
                      <select value={draft.counterpartyType === 'company' ? 'company' : 'person'} onChange={e => setDraft({ ...draft, counterpartyId: '', counterpartyName: '', counterpartyType: e.target.value as 'person' | 'company' })}>
                        <option value="person">{text(c('شخص', 'Person'))}</option>
                        <option value="company">{text(c('شركة / جهة', 'Company / entity'))}</option>
                      </select>
                    </label>
                    <label>
                      {text(c('اختر الطرف من الدليل', 'Select party from directory'))}
                      <select required value={draft.counterpartyId ?? ''} onChange={e => { const party = (all.people ?? []).find(item => item.id === e.target.value); setDraft({ ...draft, counterpartyId: e.target.value, counterpartyName: party?.title ?? '', counterpartyType: party?.entityType === 'company' ? 'company' : 'person' }); }}>
                        <option value="">{text(c('اختر شخصاً أو شركة', 'Select a person or company'))}</option>
                        {(all.people ?? []).filter(item => !item.isDemo && ((draft.counterpartyType === 'company') === (item.entityType === 'company'))).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                {draft.kind === 'transfer' && transferFromAccount && transferToAccount && (
                  <label>
                    {text(c('رسوم التحويل (بعملة حساب المصدر)', 'Transfer fee (source account currency)'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft.transferFee ?? ''}
                      onChange={e => setDraft({ ...draft, transferFee: e.target.value })}
                    />
                  </label>
                )}
                {transferFromAccount && transferToAccount && transferFromAccount.currency !== transferToAccount.currency && (
                  <label>
                    {text(c('المبلغ المستلم في حساب الوجهة', 'Amount received in destination account'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={draft.convertedAmount ?? ''}
                      onChange={e => setDraft({ ...draft, convertedAmount: e.target.value, toCurrency: transferToAccount.currency })}
                    />
                    <small className="aw-footnote">
                      {text(
                        c(
                          'أدخل المبلغ الفعلي بعد تحويل العملة. سيتم خصم مبلغ المصدر وإضافة مبلغ الوجهة بعملته.',
                          'Enter the actual amount received after conversion. The source amount is deducted and the destination amount is credited in its own currency.'
                        )
                      )}
                    </small>
                  </label>
                )}
              </>
            )}
            {section === 'installments' && !editing ? (
              <>
                <label>
                  {text(c('نوع الجدول', 'Schedule type'))}
                  <select
                    value={schedule.type}
                    onChange={e => {
                      const type = e.target.value as 'property' | 'association' | 'other';
                      setSchedule({ ...schedule, type, assetId: type === 'property' ? 'new' : '' });
                      if (type === 'association') setDraft(prev => ({ ...prev, currency: 'EGP' }));
                    }}
                  >
                    <option value="property">{text(c('شقة / عقار', 'Apartment / property'))}</option>
                    <option value="association">{text(c('جمعية', 'Association'))}</option>
                    <option value="other">{text(c('أقساط أخرى', 'Other installments'))}</option>
                  </select>
                </label>
                <label>
                  {text(c('إجمالي قيمة الجدول', 'Schedule total'))}
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={schedule.total}
                    onChange={e => {
                      const totalStr = e.target.value;
                      const totalNum = parseFlexibleNumber(totalStr);
                      const areaNum = parseFlexibleNumber(schedule.area);
                      setSchedule({
                        ...schedule,
                        total: totalStr,
                        pricePerMeter: areaNum > 0 && totalNum > 0 ? (Math.round((totalNum / areaNum) * 100) / 100).toString() : schedule.pricePerMeter,
                      });
                    }}
                  />
                </label>
                <label>
                  {text(c('العملة', 'Currency'))}
                  <select
                    value={draft.currency}
                    onChange={e => setDraft({ ...draft, currency: schedule.type === 'association' ? 'EGP' : e.target.value, accountId: '' })}
                  >
                    {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)', 'Payment / collection account (EGP or KWD — optional)'))}
                  <select value={schedule.accountId} onChange={e => setSchedule({ ...schedule, accountId: e.target.value })}>
                    <option value="">{text(c('بدون ربط بحساب', 'No linked account'))}</option>
                    {(all.money ?? [])
                      .filter(
                        row =>
                          (row.kind === 'bank' || row.kind === 'cash') &&
                          isCompatibleInstallmentAccount(row.currency, schedule.type === 'association' ? 'EGP' : draft.currency)
                      )
                      .map(row => (
                        <option key={row.id} value={row.id}>
                          {row.title} · {row.currency}
                          {row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="aw-form-grid">
                  <label>
                    {text(c(schedule.type === 'association' ? 'عدد الشهور' : 'عدد الأقساط', schedule.type === 'association' ? 'Number of months' : 'Number of installments'))}
                    <input
                      required
                      type="number"
                      min="1"
                      max="600"
                      step="1"
                      value={schedule.count}
                      onChange={e => setSchedule({ ...schedule, count: e.target.value })}
                    />
                  </label>
                  {schedule.type !== 'association' && (
                    <label>
                      {text(c('دورية السداد', 'Frequency'))}
                      <select value={schedule.frequency} onChange={e => setSchedule({ ...schedule, frequency: e.target.value })}>
                        <option value="monthly">{text(c('شهري', 'Monthly'))}</option>
                        <option value="quarterly">{text(c('ربع سنوي', 'Quarterly'))}</option>
                        <option value="yearly">{text(c('سنوي', 'Yearly'))}</option>
                      </select>
                    </label>
                  )}
                </div>
                <div className="aw-form-grid">
                  <label>
                    {text(c('قيمة آخر قسط (اختياري)', 'Final installment amount (optional)'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      min="0"
                      value={schedule.lastInstallmentAmount}
                      onChange={e => setSchedule({ ...schedule, lastInstallmentAmount: e.target.value })}
                      placeholder={text(c('اتركه فارغًا للحساب التلقائي', 'Leave blank for automatic calculation'))}
                    />
                  </label>
                </div>
                <p className="aw-footnote">
                  {text(
                    c(
                      'سيتم حساب الأقساط السابقة تلقائيًا على أساس قيمة آخر قسط التي أدخلتها.',
                      'Earlier installments will be calculated automatically based on your final installment amount.'
                    )
                  )}
                </p>
                {schedule.type === 'property' && (
                  <>
                    <label>
                      {text(c('ربط بالأصل العقاري', 'Link to property asset'))}
                      <select
                        value={schedule.assetId}
                        onChange={e => {
                          const asset = (all.wealth ?? []).find(item => item.id === e.target.value);
                          setSchedule({
                            ...schedule,
                            assetId: e.target.value,
                            total: asset?.amount || schedule.total,
                            area: asset?.area || '',
                            pricePerMeter: asset?.pricePerMeter || '',
                            downPayment: asset?.downPayment || '',
                            downPaymentStatus: asset?.downPaymentStatus || 'upcoming',
                            adminFees: asset?.adminFees || '',
                            adminFeesDate: asset?.adminFeesDate || '',
                            adminFeesStatus: asset?.adminFeesStatus || (asset?.adminFees ? 'paid' : 'upcoming'),
                            insuranceFee: asset?.insuranceFee || '',
                            insuranceDate: asset?.insuranceDate || '',
                            insuranceStatus: asset?.insuranceStatus || 'upcoming',
                            maintenanceDeposit: asset?.maintenanceDeposit || '',
                            maintenanceDepositStatus: asset?.maintenanceDepositStatus || 'upcoming',
                            maintenanceDate: asset?.maintenanceDate || '',
                            downPaymentDate: asset?.downPaymentDate || '',
                          });
                          if (asset) setDraft(prev => ({ ...prev, currency: asset.currency || prev.currency, title: asset.title || prev.title }));
                        }}
                      >
                        <option value="new">{text(c('إضافة أصل جديد تلقائياً', 'Create a new asset automatically'))}</option>
                        {(all.wealth ?? []).map(asset => (
                          <option key={asset.id} value={asset.id}>
                            {asset.title}
                            {parseFlexibleNumber(asset.ownershipSharePercent ?? '100') < 100 ? ` (${asset.ownershipSharePercent}%)` : ''}
                            {asset.isDemo ? ' · DEMO' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(() => {
                      const linkedAsset =
                        schedule.assetId && schedule.assetId !== 'new' ? (all.wealth ?? []).find(item => item.id === schedule.assetId) : undefined;
                      const linkedShare = linkedAsset ? parseFlexibleNumber(linkedAsset.ownershipSharePercent ?? '100') : 100;
                      return linkedAsset && linkedShare > 0 && linkedShare < 100 ? (
                        <div className="sch-share-banner" role="note">
                          <strong>
                            {text(c(`نسبة ملكيتك في «${linkedAsset.title}»: ${linkedShare}%`, `Your share in "${linkedAsset.title}": ${linkedShare}%`))}
                          </strong>
                          <span>
                            {text(
                              c(
                                'أدخل إجمالي قيمة الجدول بالكامل، وسيتم احتساب وعرض الأقساط المرتبطة بك حسب نصيبك فقط تلقائياً.',
                                'Enter the full schedule total — linked installments will automatically be calculated and shown for your share only.'
                              )
                            )}
                          </span>
                        </div>
                      ) : null;
                    })()}
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المساحة (م²)', 'Area (m²)'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.area}
                          onChange={e => {
                            const areaStr = e.target.value;
                            const areaNum = parseFlexibleNumber(areaStr);
                            const totalNum = parseFlexibleNumber(schedule.total);
                            setSchedule({
                              ...schedule,
                              area: areaStr,
                              pricePerMeter:
                                areaNum > 0 && totalNum > 0 ? (Math.round((totalNum / areaNum) * 100) / 100).toString() : schedule.pricePerMeter,
                            });
                          }}
                        />
                      </label>
                      <label>
                        {text(c('سعر المتر', 'Price per m²'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.pricePerMeter}
                          onChange={e => setSchedule({ ...schedule, pricePerMeter: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المقدم', 'Down payment'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.downPayment}
                          onChange={e => setSchedule({ ...schedule, downPayment: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة المقدم', 'Down payment status'))}
                        <select
                          value={schedule.downPaymentStatus}
                          onChange={e => setSchedule({ ...schedule, downPaymentStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم', 'Upcoming'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المصاريف الإدارية', 'Admin fees'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.adminFees || ''}
                          onChange={e => setSchedule({ ...schedule, adminFees: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('حالة الرسوم الإدارية', 'Admin fees status'))}
                        <select
                          value={schedule.adminFeesStatus || 'upcoming'}
                          onChange={e => setSchedule({ ...schedule, adminFeesStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم', 'Upcoming'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                      <label>
                        {text(c('تاريخ الرسوم الإدارية', 'Admin fees date'))}
                        <input
                          type="date"
                          value={schedule.adminFeesDate || draft.date}
                          onChange={e => setSchedule({ ...schedule, adminFeesDate: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('رسوم التأمين', 'Insurance fee'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.insuranceFee || ''}
                          onChange={e => setSchedule({ ...schedule, insuranceFee: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة التأمين', 'Insurance status'))}
                        <select
                          value={schedule.insuranceStatus || 'upcoming'}
                          onChange={e => setSchedule({ ...schedule, insuranceStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم', 'Upcoming'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      {text(c('تاريخ التأمين', 'Insurance date'))}
                      <input
                        type="date"
                        value={schedule.insuranceDate || draft.date}
                        onChange={e => setSchedule({ ...schedule, insuranceDate: e.target.value })}
                      />
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('وديعة الصيانة', 'Maintenance deposit'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={schedule.maintenanceDeposit}
                          onChange={e => setSchedule({ ...schedule, maintenanceDeposit: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة وديعة الصيانة', 'Maintenance deposit status'))}
                        <select
                          value={schedule.maintenanceDepositStatus}
                          onChange={e => setSchedule({ ...schedule, maintenanceDepositStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم', 'Upcoming'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('تاريخ دفع المقدم', 'Down payment date'))}
                        <input
                          type="date"
                          value={schedule.downPaymentDate}
                          onChange={e => setSchedule({ ...schedule, downPaymentDate: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('تاريخ وديعة الصيانة', 'Maintenance deposit date'))}
                        <input
                          type="date"
                          value={schedule.maintenanceDate}
                          onChange={e => setSchedule({ ...schedule, maintenanceDate: e.target.value })}
                        />
                      </label>
                    </div>
                    {!(all.wealth ?? []).length && (
                      <p className="aw-notice">
                        {text(
                          c(
                            'لا يوجد أصل عقاري مسجل؛ سيتم إنشاء الأصل وربطه تلقائياً بعد الحفظ.',
                            'No property is registered; a new asset will be created and linked automatically on save.'
                          )
                        )}
                      </p>
                    )}
                  </>
                )}
                {schedule.type === 'other' && (
                  <>
                    <label>
                      {text(c('ربط القسط بأصل مسجل (اختياري)', 'Link installments to an existing asset (optional)'))}
                      <select
                        value={schedule.assetId === 'new' ? '' : schedule.assetId}
                        onChange={e => {
                          const asset = (all.wealth ?? []).find(item => item.id === e.target.value);
                          setSchedule({ ...schedule, assetId: e.target.value });
                          if (asset) setDraft(prev => ({ ...prev, title: asset.title, currency: asset.currency || prev.currency }));
                        }}
                      >
                        <option value="">{text(c('بدون ربط بأصل', 'No linked asset'))}</option>
                        {(all.wealth ?? [])
                          .filter(asset => !asset.isDemo && asset.status !== 'disposed')
                          .map(asset => (
                            <option key={asset.id} value={asset.id}>
                              {asset.title}
                              {parseFlexibleNumber(asset.ownershipSharePercent ?? '100') < 100 ? ` (${asset.ownershipSharePercent}%)` : ''}
                            </option>
                          ))}
                      </select>
                    </label>
                    {(() => {
                      const linkedAsset =
                        schedule.assetId && schedule.assetId !== 'new' ? (all.wealth ?? []).find(item => item.id === schedule.assetId) : undefined;
                      const linkedShare = linkedAsset ? parseFlexibleNumber(linkedAsset.ownershipSharePercent ?? '100') : 100;
                      return linkedAsset && linkedShare > 0 && linkedShare < 100 ? (
                        <div className="sch-share-banner" role="note">
                          <strong>
                            {text(c(`نسبة ملكيتك في «${linkedAsset.title}»: ${linkedShare}%`, `Your share in "${linkedAsset.title}": ${linkedShare}%`))}
                          </strong>
                          <span>
                            {text(
                              c(
                                'سيتم احتساب وعرض الأقساط المرتبطة بهذا الأصل حسب نصيبك فقط تلقائياً.',
                                'Installments linked to this asset will automatically reflect your ownership share only.'
                              )
                            )}
                          </span>
                        </div>
                      ) : null;
                    })()}
                  </>
                )}
                {schedule.type === 'association' && (
                  <>
                    <label>
                      {text(c('عدد دفعات التحصيل لكل شهر', 'Collection tranches per month'))}
                      <input
                        type="number"
                        min="1"
                        max="6"
                        value={schedule.trancheCount}
                        onChange={e => setSchedule({ ...schedule, trancheCount: e.target.value })}
                      />
                    </label>
                    <p className="aw-footnote">
                      {text(
                        c(
                          'سيتم إنشاء دفعات تحصيل مستقلة لكل شهر، مع إمكانية تسجيل تاريخ التحصيل الفعلي.',
                          'Separate collection tranches will be created for each month, with actual collection dates tracked.'
                        )
                      )}
                    </p>
                  </>
                )}
                <div className="aw-form-grid">
                  <label>
                    {text(c('الدفعة السنوية (اختياري)', 'Annual payment (optional)'))}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={schedule.annualAmount}
                      onChange={e => setSchedule({ ...schedule, annualAmount: e.target.value })}
                      placeholder="0"
                    />
                  </label>
                  <label>
                    {text(c('تاريخ أول دفعة سنوية', 'First annual payment date'))}
                    <input type="date" value={schedule.annualDate} onChange={e => setSchedule({ ...schedule, annualDate: e.target.value })} />
                  </label>
                </div>
                <label>
                  {text(c('تاريخ آخر قسط', 'Final installment date'))}
                  <input
                    type="date"
                    value={schedule.lastDate || calculatedLastDate}
                    onChange={e => {
                      const lastDate = e.target.value;
                      setSchedule({ ...schedule, lastDate });
                      if (lastDate)
                        setDraft(prev => ({
                          ...prev,
                          date: calculateFirstInstallmentDate(lastDate, Math.max(1, Number(schedule.count) || 1), schedule.frequency),
                        }));
                    }}
                  />
                </label>
                <label>
                  {text(c('تاريخ آخر قسط تم سداده (اختياري)', 'Date of last installment already paid (optional)'))}
                  <input
                    type="date"
                    value={schedule.lastPaidDate}
                    min={draft.date}
                    max={schedule.lastDate || calculatedLastDate}
                    onChange={e => setSchedule({ ...schedule, lastPaidDate: e.target.value })}
                  />
                </label>
                <p className="aw-footnote">
                  {text(
                    c(
                      'الدفعة السنوية اختيارية وتُضاف بشكل مستقل مرة كل سنة. تاريخ آخر قسط يُطبّق على القسط الدوري الأخير فقط.',
                      'Annual payments are optional and added separately once per year. The final date applies only to the last recurring installment.'
                    )
                  )}
                </p>
              </>
            ) : section !== 'money' ? (
              <div className="aw-form-grid">
                <label>
                  {text(section === 'wealth' ? c('القيمة الحالية للأصل', 'Current asset value') : c('المبلغ', 'Amount'))}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.amount}
                    onChange={e => setDraft({ ...draft, amount: e.target.value })}
                    placeholder="0"
                  />
                </label>
                <label>
                  {text(c('العملة', 'Currency'))}
                  <select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>
                    {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
            <div className="aw-form-grid">
              <label>
                {text(
                  c(
                    section === 'installments' && !editing ? 'تاريخ أول قسط' : 'التاريخ / الاستحقاق',
                    section === 'installments' && !editing ? 'First installment date' : 'Date / due date'
                  )
                )}
                <input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} />
              </label>
              {!(section === 'installments' && !editing) && (
                <label>
                  {text(c('الحالة', 'Status'))}
                  <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
                    {cfg.status.map((s, i) => (
                      <option key={i} value={statusValues[section][i] ?? 'active'}>
                        {text(s)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <label>
              {text(
                section === 'money' && draft.kind === 'expense'
                  ? c('المستفيد / المورد', 'Payee / vendor')
                  : section === 'money' && draft.kind === 'income'
                    ? c('مصدر الإيراد', 'Income source')
                    : section === 'money' && draft.kind === 'transfer'
                      ? c('مرجع التحويل (اختياري)', 'Transfer reference (optional)')
                      : c('مرتبط بـ (اختياري)', 'Related to (optional)')
              )}
              <input
                value={draft.related}
                onChange={e => setDraft({ ...draft, related: e.target.value })}
                placeholder={text(c('اكتب التفاصيل هنا', 'Enter details here'))}
              />
            </label>
            <label>
              {text(c('ملاحظات', 'Notes'))}
              <textarea rows={3} value={draft.details} onChange={e => setDraft({ ...draft, details: e.target.value })} />
            </label>
            {notice && (
              <p className="aw-notice" role="alert">
                {notice}
              </p>
            )}
            <footer>
              <button type="button" className="aw-secondary" onClick={closeModal}>
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                {text(c('حفظ', 'Save'))}
              </button>
            </footer>
          </form>
        </div>
      ) : null}
    </>
  );
}
