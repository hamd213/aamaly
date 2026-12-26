import { useCallback, useEffect, useState } from 'react';
import { useCloudSync } from '../../lib/cloud-sync';
import type { Lang, ModuleSection, SalarySubview } from './types';
import { CreditCardsPanel } from './components/CreditCardsPanel';
import { WorkspaceSection } from './WorkspaceSection';

export interface FinanceHubProps {
  language: Lang;
  openCreateSignal?: number;
  quickAddType?: string;
  onCreateSignalHandled?: (signal: number) => void;
}

export function FinanceHub({
  language,
  openCreateSignal = 0,
  quickAddType = '',
  onCreateSignalHandled,
}: FinanceHubProps) {
  const { syncNow } = useCloudSync();
  const rtl = language === 'ar';
  const [salarySubview, setSalarySubview] = useState<SalarySubview>(() => {
    try {
      const sub = localStorage.getItem('aamaly-finance-last-subview');
      const validSubs: SalarySubview[] = ['planning', 'egypt-transfer', 'household', 'home-requests', 'end-service'];
      return sub && validSubs.includes(sub as SalarySubview) ? (sub as SalarySubview) : 'planning';
    } catch {
      return 'planning';
    }
  });
  const [pendingScheduleId, setPendingScheduleId] = useState<string | null>(null);
  const [tab, setTab] = useState<ModuleSection | 'cards'>(() => {
    try {
      const saved = localStorage.getItem('aamaly-finance-last-tab');
      const valid: (ModuleSection | 'cards')[] = ['money', 'cards', 'commitments', 'installments', 'salary', 'wealth', 'goals'];
      return saved && valid.includes(saved as ModuleSection | 'cards') ? (saved as ModuleSection | 'cards') : 'money';
    } catch {
      return 'money';
    }
  });

  useEffect(() => {
    try {
      if (localStorage.getItem('aamaly-finance-last-tab') !== tab) {
        localStorage.setItem('aamaly-finance-last-tab', tab);
        syncNow();
      }
    } catch {
      /* optional navigation preference */
    }
  }, [tab, syncNow]);

  useEffect(() => {
    const refreshTabFromStorage = () => {
      try {
        const saved = localStorage.getItem('aamaly-finance-last-tab');
        const valid: (ModuleSection | 'cards')[] = ['money', 'cards', 'commitments', 'installments', 'salary', 'wealth', 'goals'];
        if (saved && valid.includes(saved as ModuleSection | 'cards')) {
          setTab(saved as ModuleSection | 'cards');
        }
        const sub = localStorage.getItem('aamaly-finance-last-subview');
        const validSubs: SalarySubview[] = ['planning', 'egypt-transfer', 'household', 'home-requests', 'end-service'];
        if (sub && validSubs.includes(sub as SalarySubview)) {
          setSalarySubview(sub as SalarySubview);
          localStorage.removeItem('aamaly-finance-last-subview');
        }
      } catch {
        /* Keep the current tab if the synced preference is malformed. */
      }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshTabFromStorage);
    window.addEventListener('aamaly-finance-tab-request', refreshTabFromStorage);
    return () => {
      window.removeEventListener('aamaly-cloud-data-updated', refreshTabFromStorage);
      window.removeEventListener('aamaly-finance-tab-request', refreshTabFromStorage);
    };
  }, []);

  const targetTab: ModuleSection =
    quickAddType === 'goal'
      ? 'goals'
      : quickAddType === 'asset'
        ? 'wealth'
        : quickAddType === 'installment' || quickAddType === 'association'
          ? 'installments'
          : quickAddType === 'commitment'
            ? 'commitments'
            : quickAddType === 'salary' || quickAddType === 'income'
              ? 'salary'
              : 'money';

  const [pendingCreateSignal, setPendingCreateSignal] = useState(0);

  useEffect(() => {
    if (!openCreateSignal) return;
    setTab(targetTab);
    setPendingCreateSignal(openCreateSignal);
  }, [openCreateSignal, targetTab]);

  const childCreateSignal = tab === targetTab ? pendingCreateSignal : 0;

  const handleCreateSignalHandled = (signal: number) => {
    setPendingCreateSignal(current => (current === signal ? 0 : current));
    onCreateSignalHandled?.(signal);
  };

  const handlePendingScheduleHandled = useCallback(() => setPendingScheduleId(null), []);

  const handleOpenInstallmentsSchedule = useCallback((scheduleId: string) => {
    try {
      localStorage.setItem('aamaly-last-open-schedule', scheduleId);
    } catch {
      /* optional */
    }
    setPendingScheduleId(scheduleId);
    setTab('installments');
  }, []);

  const tabs: { id: ModuleSection | 'cards'; ar: string; en: string }[] = [
    { id: 'money', ar: 'الحسابات', en: 'Accounts' },
    { id: 'cards', ar: 'الفيز', en: 'Cards' },
    { id: 'commitments', ar: 'الالتزامات', en: 'Obligations' },
    { id: 'salary', ar: 'الراتب', en: 'Salary' },
    { id: 'wealth', ar: 'الأصول', en: 'Assets' },
    { id: 'goals', ar: 'الأهداف', en: 'Goals' },
  ];

  const obligationsActive = tab === 'commitments' || tab === 'installments';

  return (
    <div className="aw-finance-hub" dir={rtl ? 'rtl' : 'ltr'}>
      <div className="aw-finance-sticky-dock">
        <nav className="aw-finance-tabs aw-finance-main-tabs" aria-label={rtl ? 'أقسام الإدارة المالية' : 'Finance sections'}>
          {tabs.map(item => (
            <button
              type="button"
              key={item.id}
              className={(item.id === 'commitments' ? obligationsActive : tab === item.id) ? 'is-active' : ''}
              onClick={() => setTab(item.id)}
            >
              {rtl ? item.ar : item.en}
            </button>
          ))}
        </nav>
        {tab === 'salary' && (
          <nav className="aw-finance-tabs aw-finance-subtabs" aria-label={rtl ? 'أقسام الراتب والتخطيط' : 'Salary & planning sections'}>
            <button
              type="button"
              className={salarySubview === 'planning' ? 'is-active' : ''}
              onClick={() => setSalarySubview('planning')}
            >
              {rtl ? 'الراتب والتخطيط' : 'Salary & planning'}
            </button>
            <button
              type="button"
              className={salarySubview === 'end-service' ? 'is-active' : ''}
              onClick={() => setSalarySubview('end-service')}
            >
              {rtl ? 'نهاية الخدمة' : 'End of service'}
            </button>
          </nav>
        )}
        {obligationsActive && (
          <nav className="aw-finance-tabs aw-finance-subtabs" aria-label={rtl ? 'أنواع الالتزامات' : 'Obligation types'}>
            <button
              type="button"
              className={tab === 'commitments' && salarySubview === 'planning' ? 'is-active' : ''}
              onClick={() => {
                setTab('commitments');
                setSalarySubview('planning');
              }}
            >
              {rtl ? 'المصروفات والالتزامات' : 'Expenses & obligations'}
            </button>
            <button
              type="button"
              className={tab === 'commitments' && salarySubview === 'egypt-transfer' ? 'is-active' : ''}
              onClick={() => {
                setTab('commitments');
                setSalarySubview('egypt-transfer');
              }}
            >
              {rtl ? 'تحويل مصر' : 'Egypt transfer'}
            </button>
            <button
              type="button"
              className={tab === 'commitments' && salarySubview === 'household' ? 'is-active' : ''}
              onClick={() => {
                setTab('commitments');
                setSalarySubview('household');
              }}
            >
              {rtl ? 'مصاريف البيت' : 'Household & car'}
            </button>
            <button
              type="button"
              className={tab === 'commitments' && salarySubview === 'home-requests' ? 'is-active' : ''}
              onClick={() => {
                setTab('commitments');
                setSalarySubview('home-requests');
              }}
            >
              {rtl ? 'طلبات البيت' : 'Home requests'}
            </button>
            <button
              type="button"
              className={tab === 'installments' ? 'is-active' : ''}
              onClick={() => setTab('installments')}
            >
              {rtl ? 'الأقساط والجداول' : 'Installments & schedules'}
            </button>
          </nav>
        )}
      </div>
      <div className="aw-finance-body">
        {tab === 'cards' ? <CreditCardsPanel language={language} /> : null}
        {tab !== 'cards' && (
          <WorkspaceSection
            key={tab}
            section={tab}
            language={language}
            openCreateSignal={childCreateSignal}
            quickAddType={quickAddType}
            onCreateSignalHandled={handleCreateSignalHandled}
            salarySubview={salarySubview}
            pendingScheduleId={pendingScheduleId}
            onPendingScheduleHandled={handlePendingScheduleHandled}
            onOpenInstallmentsSchedule={handleOpenInstallmentsSchedule}
          />
        )}
      </div>
    </div>
  );
}
