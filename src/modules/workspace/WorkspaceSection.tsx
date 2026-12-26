import { EgyptTransferTracker } from '../EgyptTransferTracker';
import { HouseholdExpensesTracker } from '../HouseholdExpensesTracker';
import { HomeRequests } from '../HomeRequests';
import { c } from './constants';
import type { WorkspaceSectionProps } from './types';
import { useWorkspaceController } from './hooks/useWorkspaceController';
import { SettingsSection } from './sections/SettingsSection';
import { InstallmentScheduleDetailView } from './sections/InstallmentScheduleDetailView';
import { SalaryPlannerSection } from './sections/SalaryPlannerSection';
import { ReportsSection } from './sections/ReportsSection';
import { CommitmentsHeader, CommitmentsBody } from './sections/CommitmentsSection';
import { InstallmentsHeader, InstallmentsBody } from './sections/InstallmentsSection';
import { MoneyHeader, MoneyBody } from './sections/MoneySection';
import { GoalsHeader } from './sections/GoalsSection';
import { GenericHeader, GenericRecordsBody } from './sections/GenericRecordsSection';
import { AssetDetailView } from './sections/AssetDetailView';
import { WorkspaceModals } from './components/WorkspaceModals';

export function WorkspaceSection(props: WorkspaceSectionProps) {
  const { section, language, salarySubview = 'planning' } = props;
  const ctrl = useWorkspaceController(props);
  const {
    cfg,
    rtl,
    text,
    all,
    count,
    notice,
    selectedGroup,
    selectedAssetId,
    egpToKwd,
    fxUpdatedAt,
    salaryDay,
    bankAccountOptions,
    postTableBankEntry,
    removeTableBankEntry,
  } = ctrl;

  if (section === 'settings') {
    return <SettingsSection ctx={ctrl} />;
  }

  if (section === 'installments' && selectedGroup) {
    return <InstallmentScheduleDetailView ctx={ctrl} />;
  }

  if (section === 'commitments' && salarySubview === 'egypt-transfer') {
    return (
      <EgyptTransferTracker
        language={language}
        egpToKwd={egpToKwd}
        fxUpdatedAt={fxUpdatedAt}
        salaryDay={salaryDay}
        workspaceRecords={all}
        bankAccounts={bankAccountOptions}
        onPostBankExpense={postTableBankEntry}
        onRemoveBankExpense={removeTableBankEntry}
      />
    );
  }

  if (section === 'commitments' && salarySubview === 'household') {
    return (
      <HouseholdExpensesTracker
        language={language}
        egpToKwd={egpToKwd}
        salaryDay={salaryDay}
        workspaceRecords={all}
        bankAccounts={bankAccountOptions}
        onPostBankExpense={postTableBankEntry}
        onRemoveBankExpense={removeTableBankEntry}
      />
    );
  }

  // طلبات البيت قسم مستقل لوحده: قائمة شراء بس، من غير أي تأثير على المصاريف أو الفلوس.
  if (section === 'commitments' && salarySubview === 'home-requests') {
    return (
      <section className="aw-workspace" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <HomeRequests language={language} />
      </section>
    );
  }

  if (section === 'salary') {
    return <SalaryPlannerSection ctrl={ctrl} />;
  }

  if (section === 'reports') {
    return <ReportsSection ctx={ctrl} />;
  }

  return (
    <section
      className={'aw-workspace aw-' + cfg.accent + (section === 'commitments' ? ' cm-workspace' : '')}
      dir={rtl ? 'rtl' : 'ltr'}
    >
      {section === 'commitments' ? (
        <CommitmentsHeader ctrl={ctrl} />
      ) : section === 'installments' ? (
        <InstallmentsHeader ctrl={ctrl} />
      ) : section === 'money' ? (
        <MoneyHeader ctrl={ctrl} />
      ) : section === 'goals' ? (
        <GoalsHeader ctrl={ctrl} />
      ) : section === 'wealth' && selectedAssetId ? null : (
        <GenericHeader ctrl={ctrl} />
      )}

      {!(section === 'wealth' && selectedAssetId) && section !== 'goals' && notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      {section === 'wealth' && selectedAssetId && <AssetDetailView ctx={ctrl} />}

      {section === 'wealth' && selectedAssetId ? null : section === 'installments' ? (
        <InstallmentsBody ctrl={ctrl} />
      ) : section === 'commitments' ? (
        <CommitmentsBody ctrl={ctrl} />
      ) : section === 'money' ? (
        <MoneyBody ctrl={ctrl} />
      ) : (
        <GenericRecordsBody ctrl={ctrl} />
      )}

      {section === 'installments' && count > 0 && (
        <p className="aw-footnote">
          {text(
            c(
              'كل قسط محفوظ كسجل مستقل. يمكنك تعديل قيمة أو تاريخ أو حالة أي قسط، بما في ذلك القسط الأخير.',
              'Each installment is stored independently. You can edit the amount, date, or status of any payment, including the final one.',
            ),
          )}
        </p>
      )}

      <WorkspaceModals ctrl={ctrl} />
    </section>
  );
}
