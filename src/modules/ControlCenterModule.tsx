import { useEffect, useMemo, useRef, useState } from 'react';
import { readAuditLog, type AuditEntry } from '../lib/audit-log';
import { isValidControlCenterAppearance, isValidControlCenterHomePreferences, isValidControlCenterModulePreferences, isValidControlCenterModuleStyles } from '../lib/control-center-validation';
import { Archive, Boxes, Plus, Pencil, Type, Palette, Layers3, SlidersHorizontal, ShieldCheck, FilePlus2, RotateCcw, Wallet, Home, Users, FolderOpen, Target, CalendarDays, Star, Eye, EyeOff, ChevronUp, ChevronDown, Download, Upload, Trash2 } from 'lucide-react';

type Language = 'ar' | 'en';
type FieldType = 'text' | 'number' | 'date' | 'select' | 'checkbox' | 'relation';
type CustomField = { id: string; label: string; type: FieldType; required: boolean; options: string[]; relationTo?: string; archived?: boolean };
type CustomRecord = { id: string; values: Record<string, string | number | boolean>; createdAt: string; updatedAt: string; deletedAt?: string };
type CustomSection = { id: string; name: string; fields: CustomField[]; createdAt: string; archived?: boolean; parentId?: string; order?: number; icon?: string; color?: string; background?: string; hiddenHome?: boolean };
type Appearance = { fontFamily: string; fontSize: number; accent: string; radius: number; fontWeight: number; background: string };
type ModuleStyle = Partial<Appearance> & { cardBackground?: string; borderColor?: string };
type NavigationModule = { id: string; ar: string; en: string };
type ModulePreferences = { hiddenNavigation: string[]; order: string[] };
type HomeCardPreferences = { hiddenCards: string[]; order: string[]; showBalances: boolean };
type Config = { version: 4; sections: CustomSection[]; records: Record<string, CustomRecord[]>; appearance: Appearance; moduleStyles: Record<string, ModuleStyle>; modules: ModulePreferences; moduleFields: Record<string, CustomField[]>; home: HomeCardPreferences };
type HistoryEntry = { id: string; at: string; snapshot: string };
type ControlCenterDraft = { isOpen: true; sectionId: string; editingRecordId: string; values: Record<string, string | number | boolean> };
const STORAGE_KEY = 'aamaly-control-center-v1';
const RECORD_DRAFT_KEY = 'aamaly-control-center-record-draft-v1';
function readControlCenterDraft(): ControlCenterDraft | null {
  try {
    const raw = localStorage.getItem(RECORD_DRAFT_KEY);
    const value = raw ? JSON.parse(raw) as Partial<ControlCenterDraft> : null;
    if (!value || value.isOpen !== true || typeof value.sectionId !== 'string' || !value.values || typeof value.values !== 'object' || Array.isArray(value.values)) return null;
    return { isOpen: true, sectionId: value.sectionId, editingRecordId: typeof value.editingRecordId === 'string' ? value.editingRecordId : '', values: value.values as Record<string, string | number | boolean> };
  } catch { return null; }
}
const HISTORY_KEY = 'aamaly-control-center-history-v1';
const HOME_CARD_ORDER = ['finance','goals','people','wealth','family','documents'];
const HOME_CARD_LABELS = { finance: ['الإدارة المالية','Finance management'], goals: ['الأهداف المالية','Financial goals'], people: ['الأشخاص والجهات','People & entities'], wealth: ['الأصول والثروة','Assets & wealth'], family: ['العائلة والحياة','Family & life'], documents: ['المستندات والفواتير','Documents & bills'] } as const;
function readHomePreferences(saved?: Partial<HomeCardPreferences>): HomeCardPreferences {
  const readArray = (key: string, fallback: string[]): string[] => {
    try { const raw = localStorage.getItem(key); if (raw === null) return fallback; const value = JSON.parse(raw) as unknown; return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : fallback; } catch { return fallback; }
  };
  const hasSavedHome = Boolean(saved && Array.isArray(saved.hiddenCards) && Array.isArray(saved.order));
  let hiddenCards = readArray('aamaly-dashboard-hidden-cards', Array.isArray(saved?.hiddenCards) ? saved.hiddenCards : ['wealth']).filter(id => HOME_CARD_ORDER.includes(id));
  try {
    if (localStorage.getItem('aamaly-wealth-home-hidden-v1') !== '1') {
      localStorage.setItem('aamaly-wealth-home-hidden-v1', '1');
      if (!hasSavedHome && !hiddenCards.includes('wealth')) hiddenCards = [...hiddenCards, 'wealth'];
    }
  } catch { /* Keep the current visibility preference if storage is unavailable. */ }
  const savedOrder = readArray('aamaly-dashboard-order-v1', Array.isArray(saved?.order) ? saved.order : []).filter(id => HOME_CARD_ORDER.includes(id));
  let showBalances = saved?.showBalances !== false;
  try { const raw = localStorage.getItem('aamaly-show-balances'); if (raw !== null) showBalances = JSON.parse(raw) !== false; } catch { /* use default */ }
  const order = [...savedOrder, ...HOME_CARD_ORDER.filter(id => !savedOrder.includes(id))];
  try {
    if (localStorage.getItem('aamaly-dashboard-hidden-cards') === null) localStorage.setItem('aamaly-dashboard-hidden-cards', JSON.stringify(hiddenCards));
    if (localStorage.getItem('aamaly-dashboard-order-v1') === null) localStorage.setItem('aamaly-dashboard-order-v1', JSON.stringify(order));
    if (localStorage.getItem('aamaly-show-balances') === null) localStorage.setItem('aamaly-show-balances', JSON.stringify(showBalances));
  } catch { /* Keep the in-memory preferences when storage is unavailable. */ }
  return { hiddenCards, order, showBalances };
}
function writeHomePreferences(home: HomeCardPreferences): void {
  localStorage.setItem('aamaly-dashboard-hidden-cards', JSON.stringify(home.hiddenCards));
  localStorage.setItem('aamaly-dashboard-order-v1', JSON.stringify(home.order));
  localStorage.setItem('aamaly-show-balances', JSON.stringify(home.showBalances));
  localStorage.setItem('aamaly-wealth-home-hidden-v1', '1');
}
const MAX_HISTORY_ENTRIES = 8;
const MAX_HISTORY_CHARS = 600_000;
function limitHistory(entries: HistoryEntry[]): HistoryEntry[] {
  let total = 0;
  const kept: HistoryEntry[] = [];
  for (let index = entries.length - 1; index >= 0 && kept.length < MAX_HISTORY_ENTRIES; index--) {
    const entry = entries[index];
    if (entry.snapshot.length > MAX_HISTORY_CHARS || total + entry.snapshot.length > MAX_HISTORY_CHARS) continue;
    kept.unshift(entry); total += entry.snapshot.length;
  }
  return kept;
}
function readHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) as HistoryEntry[] : [];
    return Array.isArray(parsed) ? limitHistory(parsed.filter(item => item && typeof item.id === 'string' && typeof item.at === 'string' && typeof item.snapshot === 'string')) : [];
  } catch { return []; }
}
const defaults: Config = { version: 4, sections: [], records: {}, appearance: { fontFamily: 'system', fontSize: 16, accent: '#1b8f79', radius: 16, fontWeight: 400, background: '#FAF7F0' }, moduleStyles: {}, modules: { hiddenNavigation: [], order: ['finance','people','goals','family','life','documents','reports','islamic','assistant','settings'] }, moduleFields: {}, home: { hiddenCards: ['wealth'], order: HOME_CARD_ORDER, showBalances: true } };
const navigationModules: NavigationModule[] = [
  { id: 'finance', ar: 'الإدارة المالية', en: 'Finance management' }, { id: 'people', ar: 'الأشخاص والجهات', en: 'People & entities' },
  { id: 'goals', ar: 'الأهداف المالية', en: 'Financial goals' }, { id: 'family', ar: 'العائلة', en: 'Family' },
  { id: 'life', ar: 'الحياة والفواتير', en: 'Life & bills' }, { id: 'documents', ar: 'المستندات', en: 'Documents' },
  { id: 'reports', ar: 'التقارير', en: 'Reports' }, { id: 'islamic', ar: 'الصلاة والعبادات', en: 'Prayer & worship' },
  { id: 'assistant', ar: 'المساعد الذكي', en: 'AI assistant' }, { id: 'settings', ar: 'الإعدادات', en: 'Settings' },
];
const builtIns = [
  ['finance', 'الإدارة المالية', 'Finance management'], ['money', 'الحسابات والأموال', 'Money & accounts'],
  ['people', 'الأشخاص والجهات', 'People & entities'], ['commitments', 'الالتزامات', 'Commitments'],
  ['installments', 'الأقساط', 'Installments'], ['salary', 'الراتب والتخطيط', 'Salary & planning'],
  ['wealth', 'الأصول', 'Assets'], ['goals', 'الأهداف المالية', 'Financial goals'],
  ['family', 'العائلة', 'Family'], ['life', 'الحياة والفواتير', 'Life & home'],
  ['documents', 'المستندات', 'Documents'], ['reports', 'التقارير', 'Reports'],
] as const;
const fonts = [
  { value: 'system', ar: 'خط النظام', en: 'System font' },
  { value: 'Arial, sans-serif', ar: 'Arial', en: 'Arial' },
  { value: '"Tahoma", sans-serif', ar: 'Tahoma', en: 'Tahoma' },
  { value: '"Georgia", serif', ar: 'Georgia', en: 'Georgia' },
];
const colors = ['#1b8f79', '#2563eb', '#7c3aed', '#d97706', '#db4777', '#475569'];
const makeId = (prefix: string) => prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

function readConfig(): Config {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaults, home: readHomePreferences(defaults.home) };
    const value = JSON.parse(raw) as Partial<Config> & { sections?: CustomSection[] };
    const sections = Array.isArray(value.sections) ? value.sections.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && Array.isArray(s.fields)).map(s => ({
      ...s, fields: s.fields.map(f => ({ ...f, options: Array.isArray(f.options) ? f.options : [] })),
    })) : [];
    const records = value.records && typeof value.records === 'object' && !Array.isArray(value.records) ? value.records : {};
    const savedModules = (value as Partial<Config>).modules;
    const modules: ModulePreferences = {
      hiddenNavigation: Array.isArray(savedModules?.hiddenNavigation) ? savedModules.hiddenNavigation.filter(id => navigationModules.some(module => module.id === id) && id !== 'settings') : [],
      order: Array.isArray(savedModules?.order) ? [...savedModules.order.filter(id => navigationModules.some(module => module.id === id)), ...navigationModules.map(module => module.id).filter(id => !savedModules.order?.includes(id))] : navigationModules.map(module => module.id),
    };
    const rawModuleFields = (value as Partial<Config>).moduleFields;
    const moduleFields: Record<string, CustomField[]> = {};
    if (rawModuleFields && typeof rawModuleFields === 'object' && !Array.isArray(rawModuleFields)) {
      for (const [moduleId, fields] of Object.entries(rawModuleFields)) {
        if (!builtIns.some(([id]) => id === moduleId) || !Array.isArray(fields)) continue;
        const targetId = moduleId === 'finance' ? 'money' : moduleId;
        const normalized = fields.filter(field => field && typeof field.id === 'string' && typeof field.label === 'string').map(field => ({ ...field, options: Array.isArray(field.options) ? field.options : [] }));
        moduleFields[targetId] = [...(moduleFields[targetId] || []), ...normalized];
      }
    }
    const rawStyles = (value as Partial<Config>).moduleStyles;
    const moduleStyles: Record<string, ModuleStyle> = {};
    if (rawStyles && typeof rawStyles === 'object' && !Array.isArray(rawStyles)) {
      for (const [moduleId, style] of Object.entries(rawStyles)) {
        if (!builtIns.some(([id]) => id === moduleId) || !style || typeof style !== 'object' || Array.isArray(style)) continue;
        const candidate = style as Record<string, unknown>;
        const validColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
        const clean: ModuleStyle = {};
        if (validColor(candidate.accent)) clean.accent = candidate.accent;
        if (validColor(candidate.background)) clean.background = candidate.background;
        if (validColor(candidate.cardBackground)) clean.cardBackground = candidate.cardBackground;
        if (validColor(candidate.borderColor)) clean.borderColor = candidate.borderColor;
        if (validColor(candidate.cardBackground)) clean.cardBackground = candidate.cardBackground;
        if (validColor(candidate.borderColor)) clean.borderColor = candidate.borderColor;
        if (Number.isInteger(candidate.radius) && Number(candidate.radius) >= 6 && Number(candidate.radius) <= 28) clean.radius = Number(candidate.radius);
        if (Number.isInteger(candidate.fontSize) && Number(candidate.fontSize) >= 13 && Number(candidate.fontSize) <= 22) clean.fontSize = Number(candidate.fontSize);
        if (typeof candidate.fontFamily === 'string' && fonts.some(font => font.value === candidate.fontFamily)) clean.fontFamily = candidate.fontFamily;
        if ([400,500,600,700,800].includes(Number(candidate.fontWeight))) clean.fontWeight = Number(candidate.fontWeight);
        if (Object.keys(clean).length) moduleStyles[moduleId] = clean;
      }
    }
    return { version: 4, sections, records, appearance: { ...defaults.appearance, ...(value.appearance || {}) }, moduleStyles, modules, moduleFields, home: readHomePreferences(value.home) };
  } catch { return defaults; }
}

export default function ControlCenterModule({ language = 'ar', initialSectionId = '' }: { language?: Language; initialSectionId?: string }) {
  const ar = language === 'ar';
  const t = (a: string, e: string) => ar ? a : e;
  const [config, setConfig] = useState<Config>(readConfig);
  const [restoredRecordDraft] = useState<ControlCenterDraft | null>(readControlCenterDraft);
  const draftSectionExists = Boolean(restoredRecordDraft && config.sections.some(section => section.id === restoredRecordDraft.sectionId));
  const draftMatchesInitialSection = (!restoredRecordDraft || draftSectionExists) && (!initialSectionId || restoredRecordDraft?.sectionId === initialSectionId);
  const lastSavedConfigRef = useRef(JSON.stringify(config));
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>(readHistory);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>(readAuditLog);
  const [tab, setTab] = useState<'sections' | 'records' | 'fields' | 'appearance' | 'modules' | 'history' | 'home'>('sections');
  const [newSection, setNewSection] = useState('');
  const [newSectionParent, setNewSectionParent] = useState('');
  const [newSectionIcon, setNewSectionIcon] = useState('boxes');
  const [newSectionColor, setNewSectionColor] = useState('#1b8f79');
  const [newSectionBackground, setNewSectionBackground] = useState('#F2F7F5');
  const [selectedId, setSelectedId] = useState(() => initialSectionId || (draftSectionExists ? restoredRecordDraft?.sectionId || '' : ''));
  const [fieldName, setFieldName] = useState('');
  const [fieldModuleId, setFieldModuleId] = useState('');
  const [styleModuleId, setStyleModuleId] = useState('finance');
  const [fieldType, setFieldType] = useState<FieldType>('text');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldOptions, setFieldOptions] = useState('');
  const [relationTo, setRelationTo] = useState('');
  const [recordValues, setRecordValues] = useState<Record<string, string | number | boolean>>(() => draftMatchesInitialSection ? restoredRecordDraft?.values || {} : {});
  const [editingRecordId, setEditingRecordId] = useState(() => draftMatchesInitialSection ? restoredRecordDraft?.editingRecordId || '' : '');
  const [recordFormOpen, setRecordFormOpen] = useState(() => draftMatchesInitialSection && Boolean(restoredRecordDraft?.isOpen));
  const [recordSearch, setRecordSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [editingSectionName, setEditingSectionName] = useState('');
  const [editingSectionColor, setEditingSectionColor] = useState('#1b8f79');
  const [editingSectionBackground, setEditingSectionBackground] = useState('#F2F7F5');
  const [editingSectionIcon, setEditingSectionIcon] = useState('boxes');
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [draggedNavigationId, setDraggedNavigationId] = useState<string | null>(null);
  const [draggedHomeCardId, setDraggedHomeCardId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (initialSectionId) { setSelectedId(initialSectionId); setTab('records'); if (restoredRecordDraft && restoredRecordDraft.sectionId !== initialSectionId) { setRecordFormOpen(false); setEditingRecordId(''); setRecordValues({}); } } }, [initialSectionId, restoredRecordDraft]);
  const orderedSections = useMemo(() => [...config.sections].sort((a, b) => (a.order ?? config.sections.indexOf(a)) - (b.order ?? config.sections.indexOf(b))), [config.sections]);
  const selected = config.sections.find(s => s.id === selectedId) || orderedSections.find(s => !s.archived) || null;
  useEffect(() => {
    try {
      if (recordFormOpen && selected) localStorage.setItem(RECORD_DRAFT_KEY, JSON.stringify({ isOpen: true, sectionId: selected.id, editingRecordId, values: recordValues }));
      else if (!restoredRecordDraft || !draftSectionExists || draftMatchesInitialSection) localStorage.removeItem(RECORD_DRAFT_KEY);
    } catch { /* Keep the form usable if local storage is unavailable. */ }
  }, [recordFormOpen, selectedId, editingRecordId, recordValues, restoredRecordDraft, draftMatchesInitialSection]);
  const selectedRecords = selected ? (config.records[selected.id] || []) : [];
  const activeFields = selected?.fields.filter(f => !f.archived) || [];
  const targetFields = (fieldModuleId ? config.moduleFields[fieldModuleId] || [] : selected?.fields || []).filter(field => !field.archived);
  const fieldTargetName = fieldModuleId ? (builtIns.find(([id]) => id === fieldModuleId)?.[1] || fieldModuleId) : selected?.name || '';
  const orderedNavigationModules = config.modules.order.map(id => navigationModules.find(module => module.id === id)).filter((module): module is NavigationModule => Boolean(module));

  useEffect(() => {
    const serialized = JSON.stringify(config);
    if (serialized === lastSavedConfigRef.current) return;
    try {
      const previousSnapshot = lastSavedConfigRef.current;
      localStorage.setItem(STORAGE_KEY, serialized);
      try { writeHomePreferences(config.home); } catch { /* Preserve the main Control Center configuration if a preference key cannot be saved. */ }
      lastSavedConfigRef.current = serialized;
      const nextHistory = limitHistory([...readHistory(), { id: makeId('change'), at: new Date().toISOString(), snapshot: previousSnapshot }]);
      let historySaved = false;
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory)); setHistoryEntries(nextHistory); historySaved = true; } catch { /* Keep the primary configuration save successful if history storage is full. */ }
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setNotice(historySaved ? t('تم الحفظ مع الاحتفاظ بنقطة استعادة.','Saved with a restore point.') : t('تم حفظ الإعدادات، لكن تعذر حفظ نقطة التراجع بسبب مساحة التخزين.','Settings saved, but the undo point could not be stored because storage is full.'));
    } catch { setNotice(t('تعذر الحفظ على هذا الجهاز.','Could not save settings on this device.')); }
  }, [config, ar]);

  useEffect(() => {
    const refresh = () => {
      const next = readConfig();
      lastSavedConfigRef.current = JSON.stringify(next);
      setConfig(next);
      setHistoryEntries(readHistory());
    };
    const refreshAudit = () => setAuditEntries(readAuditLog());
    window.addEventListener('aamaly-cloud-data-updated', refresh);
    window.addEventListener('aamaly-workspace-updated', refreshAudit);
    window.addEventListener('aamaly-cloud-data-updated', refreshAudit);
    return () => {
      window.removeEventListener('aamaly-cloud-data-updated', refresh);
      window.removeEventListener('aamaly-workspace-updated', refreshAudit);
      window.removeEventListener('aamaly-cloud-data-updated', refreshAudit);
    };
  }, []);

  const tabs = useMemo(() => [
    { id: 'sections' as const, label: t('الأقسام','Sections'), icon: Boxes },
    { id: 'records' as const, label: t('السجلات','Records'), icon: FilePlus2 },
    { id: 'fields' as const, label: t('الحقول والربط','Fields & links'), icon: SlidersHorizontal },
    { id: 'appearance' as const, label: t('الشكل والخطوط','Appearance'), icon: Palette },
    { id: 'modules' as const, label: t('التنقل','Navigation'), icon: Layers3 },
    { id: 'history' as const, label: t('السجل والتراجع','History & undo'), icon: RotateCcw },
    { id: 'home' as const, label: t('الرئيسية','Home'), icon: Home },
  ], [ar]);

  const addSection = () => {
    const name = newSection.trim(); if (!name) return;
    const item: CustomSection = { id: makeId('section'), name, fields: [], createdAt: new Date().toISOString(), order: orderedSections.length, icon: newSectionIcon, color: newSectionColor, background: newSectionBackground, ...(newSectionParent ? { parentId: newSectionParent } : {}) };
    setConfig(current => ({ ...current, sections: [...current.sections, item], records: { ...current.records, [item.id]: [] } }));
    setSelectedId(item.id); setNewSection(''); setNewSectionParent(''); setNewSectionIcon('boxes'); setNewSectionColor('#1b8f79'); setNewSectionBackground('#F2F7F5'); setTab('fields');
  };
  const renameSection = (id: string) => {
    const name = editingSectionName.trim(); if (!name) return;
    setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === id ? { ...section, name, color: editingSectionColor, icon: editingSectionIcon, background: editingSectionBackground } : section) }));
    setEditingSectionName('');
  };
  const archiveSection = (id: string) => setConfig(current => ({ ...current, sections: current.sections.map(s => s.id === id ? { ...s, archived: !s.archived } : s) }));
  const deleteArchivedSection = (id: string) => {
    const section = config.sections.find(item => item.id === id);
    if (!section?.archived) return;
    if ((config.records[id] || []).length > 0) {
      setNotice(t('لا يمكن حذف قسم يحتوي على سجلات؛ يمكنك الاحتفاظ به مؤرشفًا.','A section with records cannot be permanently deleted; keep it archived instead.'));
      return;
    }
    if (config.sections.some(item => item.id !== id && item.fields.some(field => field.type === 'relation' && field.relationTo === id))) {
      setNotice(t('لا يمكن حذف القسم لأنه مرتبط بحقول في أقسام أخرى.','This section is referenced by relation fields in other sections and cannot be deleted.'));
      return;
    }
    if (!window.confirm(t('سيتم حذف القسم المؤرشف الفارغ نهائيًا. هل تريد المتابعة؟','Permanently delete this empty archived section?'))) return;
    setConfig(current => {
      const records = { ...current.records };
      delete records[id];
      return { ...current, sections: current.sections.filter(item => item.id !== id).map((item, index) => ({ ...item, order: index })), records };
    });
    if (selectedId === id) { setSelectedId(''); setRecordFormOpen(false); setEditingRecordId(''); setRecordValues({}); }
    setNotice(t('تم حذف القسم الفارغ نهائيًا.','The empty section was permanently deleted.'));
  };
  const toggleSectionHomeVisibility = (id: string) => setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === id ? { ...section, hiddenHome: !section.hiddenHome } : section) }));
  const moveSection = (id: string, offset: -1 | 1) => setConfig(current => {
    const rows = [...current.sections].sort((a, b) => (a.order ?? current.sections.indexOf(a)) - (b.order ?? current.sections.indexOf(b)));
    const from = rows.findIndex(s => s.id === id); const to = from + offset;
    if (from < 0 || to < 0 || to >= rows.length) return current;
    [rows[from], rows[to]] = [rows[to], rows[from]];
    return { ...current, sections: rows.map((section, index) => ({ ...section, order: index })) };
  });
  const reorderSections = (sourceId: string, targetId: string) => setConfig(current => {
    const rows = [...current.sections].sort((a, b) => (a.order ?? current.sections.indexOf(a)) - (b.order ?? current.sections.indexOf(b)));
    const from = rows.findIndex(item => item.id === sourceId);
    const to = rows.findIndex(item => item.id === targetId);
    if (from < 0 || to < 0 || from === to) return current;
    const [moved] = rows.splice(from, 1);
    rows.splice(to, 0, moved);
    return { ...current, sections: rows.map((section, index) => ({ ...section, order: index })) };
  });
  const reorderNavigationModules = (sourceId: string, targetId: string) => setConfig(current => {
    const order = [...current.modules.order];
    const from = order.indexOf(sourceId), to = order.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return current;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    return { ...current, modules: { ...current.modules, order } };
  });
  const reorderHomeCards = (sourceId: string, targetId: string) => setConfig(current => {
    const order = [...current.home.order];
    const from = order.indexOf(sourceId), to = order.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return current;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    return { ...current, home: { ...current.home, order } };
  });
  const renameField = (fieldId: string) => {
    const sourceFields = fieldModuleId ? config.moduleFields[fieldModuleId] || [] : selected?.fields || [];
    const field = sourceFields.find(item => item.id === fieldId); if (!field) return;
    const next = window.prompt(t('اسم الحقل الجديد','New field name'), field.label);
    if (!next?.trim()) return;
    let options = field.options;
    if (field.type === 'select') {
      const optionsText = window.prompt(t('الاختيارات، كل اختيار في سطر','Options, one per line'), (field.options || []).join('\n'));
      if (optionsText === null) return;
      options = optionsText.split('\n').map(option => option.trim()).filter(Boolean);
      if (!options.length) { setNotice(t('يجب الاحتفاظ باختيار واحد على الأقل.','Keep at least one option.')); return; }
    }
    if (fieldModuleId) {
      setConfig(current => ({ ...current, moduleFields: { ...current.moduleFields, [fieldModuleId]: (current.moduleFields[fieldModuleId] || []).map(item => item.id === fieldId ? { ...item, label: next.trim(), ...(field.type === 'select' ? { options } : {}) } : item) } }));
    } else if (selected) {
      setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === selected.id ? { ...section, fields: section.fields.map(item => item.id === fieldId ? { ...item, label: next.trim(), ...(field.type === 'select' ? { options } : {}) } : item) } : section) }));
    }
  };
  const toggleFieldRequired = (fieldId: string) => {
    const update = (fields: CustomField[]) => fields.map(field => field.id === fieldId ? { ...field, required: !field.required } : field);
    if (fieldModuleId) setConfig(current => ({ ...current, moduleFields: { ...current.moduleFields, [fieldModuleId]: update(current.moduleFields[fieldModuleId] || []) } }));
    else if (selected) setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === selected.id ? { ...section, fields: update(section.fields) } : section) }));
  };
  const addField = () => {
    if ((!selected && !fieldModuleId) || !fieldName.trim()) return;
    const field: CustomField = {
      id: makeId('field'), label: fieldName.trim(), type: fieldType, required: fieldRequired,
      options: fieldType === 'select' ? fieldOptions.split('\n').map(x => x.trim()).filter(Boolean) : [],
      ...(fieldType === 'relation' && relationTo ? { relationTo } : {}),
    };
    if (fieldType === 'select' && field.options.length === 0) { setNotice(t('أضف اختيارًا واحدًا على الأقل.','Add at least one option.')); return; }
    if (fieldType === 'relation' && !relationTo) { setNotice(t('اختر القسم المرتبط.','Choose a related section.')); return; }
    if (fieldModuleId) {
      setConfig(current => ({ ...current, moduleFields: { ...current.moduleFields, [fieldModuleId]: [...(current.moduleFields[fieldModuleId] || []), field] } }));
    } else if (selected) {
      setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === selected.id ? { ...section, fields: [...section.fields, field] } : section) }));
    }
    setFieldName(''); setFieldRequired(false); setFieldOptions(''); setRelationTo('');
  };
  const archiveField = (fieldId: string) => {
    if (fieldModuleId) {
      setConfig(current => ({ ...current, moduleFields: { ...current.moduleFields, [fieldModuleId]: (current.moduleFields[fieldModuleId] || []).map(field => field.id === fieldId ? { ...field, archived: !field.archived } : field) } }));
      return;
    }
    if (!selected) return;
    setConfig(current => ({ ...current, sections: current.sections.map(section => section.id === selected.id ? { ...section, fields: section.fields.map(field => field.id === fieldId ? { ...field, archived: !field.archived } : field) } : section) }));
  };
  const updateAppearance = (patch: Partial<Appearance>) => setConfig(current => ({ ...current, appearance: { ...current.appearance, ...patch } }));
  const updateModuleStyle = (patch: ModuleStyle) => setConfig(current => ({ ...current, moduleStyles: { ...current.moduleStyles, [styleModuleId]: { ...(current.moduleStyles[styleModuleId] || {}), ...patch } } }));
  const resetModuleStyle = () => setConfig(current => { const moduleStyles = { ...current.moduleStyles }; delete moduleStyles[styleModuleId]; return { ...current, moduleStyles }; });
  const exportControlCenterBackup = () => {
    try {
      const payload = {
        format: 'aamaly-control-center-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        config,
        history: historyEntries,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `aamaly-control-center-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(t('تم تصدير إعدادات مركز التحكم وسجلاته المخصصة.','Control Center settings and custom records exported.'));
    } catch {
      setNotice(t('تعذر تصدير النسخة الاحتياطية.','Could not export the backup.'));
    }
  };
  const exportAuditLog = () => {
    try {
      const payload = { format: 'aamaly-activity-log', version: 1, exportedAt: new Date().toISOString(), entries: auditEntries };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `aamaly-activity-log-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(t('تم تصدير سجل النشاط.','Activity log exported.'));
    } catch { setNotice(t('تعذر تصدير سجل النشاط.','Could not export the activity log.')); }
  };
  const importControlCenterBackup = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Backup file is too large');
      const payload = JSON.parse(await file.text()) as { format?: unknown; version?: unknown; config?: Partial<Config>; history?: unknown };
      const imported = payload.config;
      if (payload.format !== 'aamaly-control-center-backup' || payload.version !== 1 || !imported ||
          !Array.isArray(imported.sections) || !imported.records || typeof imported.records !== 'object' || Array.isArray(imported.records) ||
          !imported.appearance || typeof imported.appearance !== 'object' ||
          !imported.modules || typeof imported.modules !== 'object' ||
          !imported.moduleFields || typeof imported.moduleFields !== 'object' || Array.isArray(imported.moduleFields) || (imported.moduleStyles !== undefined && (!imported.moduleStyles || typeof imported.moduleStyles !== 'object' || Array.isArray(imported.moduleStyles)))) {
        throw new Error('Invalid Control Center backup');
      }
      const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
      const validField = (value: unknown): value is CustomField => {
        if (!isObject(value) || typeof value.id !== 'string' || !value.id || typeof value.label !== 'string' || !value.label.trim() ||
            !['text','number','date','select','checkbox','relation'].includes(String(value.type)) ||
            typeof value.required !== 'boolean' || !Array.isArray(value.options) || !value.options.every(option => typeof option === 'string')) return false;
        if (value.type === 'select' && value.options.length === 0) return false;
        if (value.type === 'relation' && typeof value.relationTo !== 'string') return false;
        return value.archived === undefined || typeof value.archived === 'boolean';
      };
      const sectionIds = new Set<string>();
      if (!imported.sections.every(section => {
        if (!isObject(section) || typeof section.id !== 'string' || !section.id || sectionIds.has(section.id) ||
            typeof section.name !== 'string' || !section.name.trim() || !Array.isArray(section.fields) ||
            !section.fields.every(validField) || typeof section.createdAt !== 'string' || !Number.isFinite(Date.parse(section.createdAt))) return false;
        const fieldIds = section.fields.map(field => field.id);
        if (new Set(fieldIds).size !== fieldIds.length) return false;
        sectionIds.add(section.id);
        return true;
      })) throw new Error('Invalid sections');
      for (const section of imported.sections) {
        if (section.parentId && (!sectionIds.has(section.parentId) || section.parentId === section.id)) throw new Error('Invalid section parent');
        for (const field of section.fields) if (field.type === 'relation' && !sectionIds.has(field.relationTo || '') && !builtIns.some(([id]) => id === field.relationTo)) throw new Error('Invalid relation target');
      }
      if (!isObject(imported.records)) throw new Error('Invalid records');
      for (const [sectionId, rows] of Object.entries(imported.records)) {
        if (!sectionIds.has(sectionId) || !Array.isArray(rows)) throw new Error('Unknown record section');
        const fieldIds = new Set((imported.sections.find(section => section.id === sectionId)?.fields || []).map(field => field.id));
        const recordIds = new Set<string>();
        for (const row of rows) {
          if (!isObject(row) || typeof row.id !== 'string' || !row.id || recordIds.has(row.id) ||
              !isObject(row.values) || typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt)) ||
              typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt)) ||
              (row.deletedAt !== undefined && (typeof row.deletedAt !== 'string' || !Number.isFinite(Date.parse(row.deletedAt))))) throw new Error('Invalid custom record');
          recordIds.add(row.id);
          for (const [fieldId, value] of Object.entries(row.values)) {
            if (!fieldIds.has(fieldId) || !['string','number','boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) throw new Error('Invalid custom field value');
          }
        }
      }
      if (!isValidControlCenterAppearance(imported.appearance)) throw new Error('Invalid appearance');
      if (!isValidControlCenterModulePreferences(
        { ...imported.modules, moduleFields: imported.moduleFields },
        navigationModules.map(module => module.id),
        builtIns.map(([id]) => id),
        sectionIds,
        validField,
      )) throw new Error('Invalid module preferences');
      if (imported.moduleStyles !== undefined && !isValidControlCenterModuleStyles(imported.moduleStyles, builtIns.map(([id]) => id))) throw new Error('Invalid module appearance');
      if (!isValidControlCenterHomePreferences(imported.home, HOME_CARD_ORDER)) throw new Error('Invalid Home preferences');
      const normalized: Config = {
        ...defaults,
        ...imported,
        version: 4,
        sections: imported.sections,
        records: imported.records as Record<string, CustomRecord[]>,
        appearance: { ...defaults.appearance, ...imported.appearance },
        modules: {
          hiddenNavigation: Array.isArray(imported.modules.hiddenNavigation) ? imported.modules.hiddenNavigation.filter(id => navigationModules.some(module => module.id === id) && id !== 'settings') : [],
          order: Array.isArray(imported.modules.order) ? [...imported.modules.order.filter((id): id is string => typeof id === 'string' && navigationModules.some(module => module.id === id)), ...navigationModules.map(module => module.id).filter(id => !imported.modules?.order?.includes(id))] : defaults.modules.order,
        },
        moduleFields: imported.moduleFields as Record<string, CustomField[]>,
        moduleStyles: (imported.moduleStyles && typeof imported.moduleStyles === 'object' && !Array.isArray(imported.moduleStyles) ? imported.moduleStyles : {}) as Record<string, ModuleStyle>,
        home: imported.home && Array.isArray(imported.home.hiddenCards) && Array.isArray(imported.home.order)
          ? { hiddenCards: imported.home.hiddenCards, order: imported.home.order, showBalances: imported.home.showBalances !== false }
          : readHomePreferences(defaults.home),
      };
      if (!window.confirm(t('سيتم استبدال إعدادات مركز التحكم وأقسامه وسجلاته المخصصة فقط. لن تتغير الحسابات أو المعاملات المالية. هل تريد المتابعة؟','This replaces only Control Center settings, sections and custom records. Financial accounts and transactions will not change. Continue?'))) return;
      const restorePoints = limitHistory([...readHistory(), { id: makeId('import-backup'), at: new Date().toISOString(), snapshot: JSON.stringify(config) }]);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      writeHomePreferences(normalized.home);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(restorePoints));
      lastSavedConfigRef.current = JSON.stringify(normalized);
      setHistoryEntries(restorePoints);
      setConfig(normalized);
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setNotice(t('تم استيراد الإعدادات. احتفظنا بنقطة استعادة للحالة السابقة.','Backup imported. A restore point for the previous state was saved.'));
    } catch {
      setNotice(t('ملف النسخة غير صالح أو تعذر قراءته. لم يتم تغيير البيانات.','The backup file is invalid or could not be read. No data was changed.'));
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };
  const undoLastChange = () => {
    const nextHistory = readHistory();
    const previous = nextHistory.pop();
    if (!previous) return;
    try {
      const parsed = JSON.parse(previous.snapshot) as Partial<Config>;
      if (!parsed || !Array.isArray(parsed.sections) || !parsed.records || typeof parsed.records !== 'object') throw new Error('Invalid restore point');
      const restored: Config = { ...defaults, ...parsed, version: 4, home: parsed.home && Array.isArray(parsed.home.hiddenCards) && Array.isArray(parsed.home.order) ? { hiddenCards: parsed.home.hiddenCards, order: parsed.home.order, showBalances: parsed.home.showBalances !== false } : readHomePreferences() };
      const serialized = JSON.stringify(restored);
      localStorage.setItem(STORAGE_KEY, serialized);
      try { writeHomePreferences(restored.home); } catch { /* The restored Control Center data remains the priority. */ }
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory)); }
      catch { try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ } nextHistory.length = 0; }
      lastSavedConfigRef.current = serialized;
      setHistoryEntries(nextHistory);
      setConfig(restored);
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setNotice(t('تم التراجع عن آخر تغيير.','The last change was undone.'));
    } catch { setNotice(t('تعذر استعادة نقطة التراجع.','Could not restore this undo point.')); }
  };
  const toggleHomeCard = (id: string) => setConfig(current => ({ ...current, home: { ...current.home, hiddenCards: current.home.hiddenCards.includes(id) ? current.home.hiddenCards.filter(item => item !== id) : [...current.home.hiddenCards, id] } }));
  const moveHomeCard = (id: string, offset: -1 | 1) => setConfig(current => {
    const order = [...current.home.order]; const from = order.indexOf(id); const to = from + offset;
    if (from < 0 || to < 0 || to >= order.length) return current;
    [order[from], order[to]] = [order[to], order[from]];
    return { ...current, home: { ...current.home, order } };
  });
  const toggleHomeBalances = () => setConfig(current => ({ ...current, home: { ...current.home, showBalances: !current.home.showBalances } }));
  const toggleNavigationModule = (id: string) => {
    if (id === 'settings') return;
    setConfig(current => {
      const hidden = new Set(current.modules.hiddenNavigation);
      if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
      return { ...current, modules: { ...current.modules, hiddenNavigation: [...hidden] } };
    });
  };
  const moveNavigationModule = (id: string, offset: -1 | 1) => setConfig(current => {
    const order = [...current.modules.order]; const from = order.indexOf(id); const to = from + offset;
    if (from < 0 || to < 0 || to >= order.length) return current;
    [order[from], order[to]] = [order[to], order[from]];
    return { ...current, modules: { ...current.modules, order } };
  });
  const startNewRecord = () => { setEditingRecordId(''); setRecordValues({}); setRecordFormOpen(true); setTab('records'); };
  const saveRecord = () => {
    if (!selected) return;
    for (const field of activeFields) {
      const value = recordValues[field.id];
      const empty = value === undefined || value === null || value === '' || (field.type === 'checkbox' && value === false);
      if (field.required && empty) {
        setNotice(t('الحقل الإلزامي مطلوب: ','Required field: ') + field.label);
        return;
      }
      if (empty) continue;
      if (field.type === 'text' && typeof value !== 'string') {
        setNotice(t('قيمة الحقل يجب أن تكون نصًا: ','Field value must be text: ') + field.label);
        return;
      }
      if (field.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
        setNotice(t('أدخل رقمًا صحيحًا في الحقل: ','Enter a valid number for: ') + field.label);
        return;
      }
      if (field.type === 'date') {
        const date = typeof value === 'string' ? new Date(value) : null;
        if (typeof value !== 'string' || !date || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
          setNotice(t('أدخل تاريخًا صحيحًا في الحقل: ','Enter a valid date for: ') + field.label);
          return;
        }
      }
      if (field.type === 'select' && (typeof value !== 'string' || !field.options.includes(value))) {
        setNotice(t('اختر قيمة من القائمة في الحقل: ','Choose a listed option for: ') + field.label);
        return;
      }
      if (field.type === 'relation' && typeof value !== 'string') {
        setNotice(t('اختيار العلاقة غير صالح في الحقل: ','Invalid relation value for: ') + field.label);
        return;
      }
      if (field.type === 'relation' && config.sections.some(section => section.id === field.relationTo)) {
        const relatedExists = (config.records[field.relationTo || ''] || []).some(record => record.id === value && !record.deletedAt);
        if (!relatedExists) {
          setNotice(t('السجل المرتبط غير موجود أو مؤرشف في الحقل: ','The related record is missing or archived for: ') + field.label);
          return;
        }
      }
      if (field.type === 'checkbox' && typeof value !== 'boolean') {
        setNotice(t('قيمة نعم/لا غير صالحة في الحقل: ','Invalid yes/no value for: ') + field.label);
        return;
      }
    }
    const now = new Date().toISOString();
    const record: CustomRecord = { id: editingRecordId || makeId('record'), values: recordValues, createdAt: editingRecordId ? (selectedRecords.find(r => r.id === editingRecordId)?.createdAt || now) : now, updatedAt: now };
    setConfig(current => {
      const rows = current.records[selected.id] || [];
      return { ...current, records: { ...current.records, [selected.id]: editingRecordId ? rows.map(r => r.id === editingRecordId ? { ...record, createdAt: r.createdAt } : r) : [...rows, record] } };
    });
    setEditingRecordId(''); setRecordValues({}); setRecordFormOpen(false); setNotice(t('تم حفظ السجل.','Record saved.'));
  };
  const editRecord = (record: CustomRecord) => { setEditingRecordId(record.id); setRecordValues({ ...record.values }); setRecordFormOpen(true); setTab('records'); };
  const moveRecord = (recordId: string, targetSectionId: string) => {
    if (!selected || targetSectionId === selected.id) return;
    const target = config.sections.find(section => section.id === targetSectionId && !section.archived);
    const sourceRecord = selectedRecords.find(record => record.id === recordId && !record.deletedAt);
    if (!target || !sourceRecord) return;
    const mappedValues = { ...sourceRecord.values };
    for (const targetField of target.fields.filter(field => !field.archived)) {
      const matchingSource = selected.fields.find(field => !field.archived && field.type === targetField.type && field.label.trim().toLocaleLowerCase() === targetField.label.trim().toLocaleLowerCase());
      if (matchingSource && sourceRecord.values[matchingSource.id] !== undefined) mappedValues[targetField.id] = sourceRecord.values[matchingSource.id];
    }
    const missingRequired = target.fields.find(field => !field.archived && field.required && (mappedValues[field.id] === undefined || mappedValues[field.id] === '' || (field.type === 'checkbox' && mappedValues[field.id] !== true)));
    if (missingRequired) { setNotice(t('لا يمكن النقل؛ الحقل الإلزامي غير متوفر في السجل: ','Cannot move; the record is missing required field: ') + missingRequired.label); return; }
    const moved = { ...sourceRecord, values: mappedValues, updatedAt: new Date().toISOString() };
    setConfig(current => ({ ...current, records: { ...current.records, [selected.id]: (current.records[selected.id] || []).filter(record => record.id !== recordId), [targetSectionId]: [...(current.records[targetSectionId] || []), moved] } }));
    setNotice(t('تم نقل السجل مع الاحتفاظ بقيم حقوله.','Record moved while preserving its field values.'));
  };
  const archiveRecord = (recordId: string) => {
    if (!selected) return;
    const now = new Date().toISOString();
    setConfig(current => ({ ...current, records: { ...current.records, [selected.id]: (current.records[selected.id] || []).map(r => r.id === recordId ? { ...r, deletedAt: r.deletedAt ? undefined : now, updatedAt: now } : r) } }));
  };
  const card: React.CSSProperties = { background: 'var(--surface, #fff)', border: '1px solid var(--border, #e5e7eb)', borderRadius: 'var(--aamaly-user-radius, 16px)', padding: 16, minWidth: 0 };
  const button: React.CSSProperties = { border: '1px solid var(--border, #e5e7eb)', borderRadius: 12, padding: '9px 11px', background: 'var(--surface, #fff)', color: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', font: 'inherit' };
  const input: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', border: '1px solid var(--border, #d1d5db)', borderRadius: 10, padding: 11, background: 'var(--surface, #fff)', color: 'inherit', font: 'inherit' };
  const title: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 750 };
  const visibleRecords = selectedRecords.filter(r => recordSearch.trim() === '' || JSON.stringify(r.values).toLowerCase().includes(recordSearch.toLowerCase()));

  const renderFieldInput = (field: CustomField) => {
    const value = recordValues[field.id];
    const common = { style: input, value: value === undefined ? '' : String(value), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setRecordValues(v => ({ ...v, [field.id]: field.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value })) };
    if (field.type === 'checkbox') return <input type="checkbox" checked={Boolean(value)} onChange={e => setRecordValues(v => ({ ...v, [field.id]: e.target.checked }))}/>;
    if (field.type === 'select') return <select {...common}><option value="">{t('اختر...','Choose...')}</option>{field.options.map(o => <option key={o} value={o}>{o}</option>)}</select>;
    if (field.type === 'relation') {
      const related = (config.records[field.relationTo || ''] || []).filter(r => !r.deletedAt);
      return <select {...common}><option value="">{t('بدون ربط','No relation')}</option>{related.map(r => <option key={r.id} value={r.id}>{Object.values(r.values).filter(v => v !== '' && v !== false).join(' · ') || r.id}</option>)}</select>;
    }
    return <input {...common} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} />;
  };

  return <section className="screen-enter" style={{ display: 'grid', gap: 14, paddingBottom: 24 }}>
    <header style={{ ...card, display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--aamaly-user-accent, #1b8f79) 14%, transparent)', color: 'var(--aamaly-user-accent, #1b8f79)' }}><SlidersHorizontal size={22}/></span>
      <div style={{ minWidth: 0, flex: 1 }}><div style={{ fontSize: 11, opacity: .65, letterSpacing: '.08em' }}>AAMALY CONTROL CENTER</div><h2 style={{ ...title, fontSize: 20 }}>{t('مركز التحكم الشامل','Complete Control Center')}</h2><p style={{ margin: '5px 0 0', opacity: .7, fontSize: 13 }}>{t('أنشئ أقسامك وحقولك وسجلاتك واربطها ببعض.','Create sections, fields, records and connect them.')}</p></div>
    </header>
    <nav style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 6 }}>
      {tabs.map(item => { const Icon = item.icon; return <button key={item.id} type="button" onClick={() => setTab(item.id)} style={{ ...button, justifyContent: 'center', borderColor: tab === item.id ? 'var(--aamaly-user-accent, #1b8f79)' : undefined, background: tab === item.id ? 'color-mix(in srgb, var(--aamaly-user-accent, #1b8f79) 10%, var(--surface, #fff))' : undefined, fontSize: 11, padding: '11px 3px' }}><Icon size={15}/>{item.label}</button>; })}
    </nav>
    <div style={{ ...card, display: 'grid', gap: 8 }}>
      <label style={{ fontSize: 12, opacity: .7 }}>{t('القسم النشط','Active section')}</label>
      <select style={input} value={selected?.id || ''} onChange={e => { setSelectedId(e.target.value); setEditingRecordId(''); setRecordValues({}); setRecordFormOpen(false); }}>
        <option value="">{t('اختر قسمًا مخصصًا','Choose a custom section')}</option>
        {config.sections.filter(s => !s.archived).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </div>

    {tab === 'sections' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('إنشاء قسم جديد','Create a section')}</h3><div style={{ display: 'grid', gap: 8, marginTop: 12 }}><input style={input} value={newSection} onChange={e => setNewSection(e.target.value)} placeholder={t('اسم القسم الجديد','New section name')} onKeyDown={e => { if (e.key === 'Enter') addSection(); }}/><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><select style={input} value={newSectionParent} onChange={e => setNewSectionParent(e.target.value)}><option value="">{t('قسم رئيسي','Top-level section')}</option>{orderedSections.filter(section => !section.archived && !section.parentId).map(section => <option key={section.id} value={section.id}>{section.name}</option>)}</select><select style={input} value={newSectionIcon} onChange={e => setNewSectionIcon(e.target.value)}><option value="boxes">Boxes</option><option value="wallet">Wallet</option><option value="home">Home</option><option value="users">Users</option><option value="folder">Folder</option><option value="target">Target</option><option value="calendar">Calendar</option><option value="star">Star</option></select></div><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><label style={{ fontSize: 12 }}>{t('لون الرمز','Icon color')}</label><input type="color" value={newSectionColor} onChange={e => setNewSectionColor(e.target.value)} style={{ width: 42, height: 36, border: 0, background: 'transparent' }}/><label style={{ fontSize: 12 }}>{t('الخلفية','Background')}</label><input type="color" value={newSectionBackground} onChange={e => setNewSectionBackground(e.target.value)} style={{ width: 42, height: 36, border: 0, background: 'transparent' }}/><button type="button" style={{ ...button, marginInlineStart: 'auto', background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff' }} onClick={addSection} disabled={!newSection.trim()}><Plus size={17}/>{t('إضافة','Add')}</button></div></div></div>
      <div style={card}><h3 style={title}>{t('الأقسام المخصصة','Custom sections')}</h3>{config.sections.length === 0 ? <p style={{ opacity: .65, fontSize: 13 }}>{t('أنشئ أول قسم للبدء.','Create your first section to begin.')}</p> : <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>{orderedSections.map((s, index) => { const SectionIcon = ({ boxes: Boxes, wallet: Wallet, home: Home, users: Users, folder: FolderOpen, target: Target, calendar: CalendarDays, star: Star } as const)[(s.icon || 'boxes') as 'boxes' | 'wallet' | 'home' | 'users' | 'folder' | 'target' | 'calendar' | 'star'] || Boxes; return <div key={s.id} draggable onDragStart={event => { setDraggedSectionId(s.id); event.dataTransfer.effectAllowed = 'move'; }} onDragOver={event => { if (draggedSectionId) event.preventDefault(); }} onDrop={event => { event.preventDefault(); if (draggedSectionId) reorderSections(draggedSectionId, s.id); setDraggedSectionId(null); }} onDragEnd={() => setDraggedSectionId(null)} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto auto auto auto auto', alignItems: 'center', gap: 7, border: '1px solid var(--border, #eee)', borderRadius: 12, padding: 9, marginInlineStart: s.parentId ? 18 : 0, opacity: s.archived ? .6 : 1 }}><SectionIcon size={17} color={s.color || 'currentColor'}/><div style={{ minWidth: 0 }}><strong style={{ display: 'block', fontSize: 13 }}>{s.parentId ? '↳ ' : ''}{s.name}</strong><small style={{ opacity: .65 }}>{(config.records[s.id] || []).filter(r => !r.deletedAt).length} {t('سجلًا','records')} · {s.fields.filter(f => !f.archived).length} {t('حقول','fields')}</small></div><div style={{ display: 'flex', gap: 3 }}><button type="button" style={button} onClick={() => moveSection(s.id, -1)} disabled={index === 0} aria-label={t('تحريك لأعلى','Move up')}><ChevronUp size={14}/></button><button type="button" style={button} onClick={() => moveSection(s.id, 1)} disabled={index === orderedSections.length - 1} aria-label={t('تحريك لأسفل','Move down')}><ChevronDown size={14}/></button></div><button type="button" style={button} onClick={() => { setSelectedId(s.id); setEditingSectionName(s.name); setEditingSectionColor(s.color || '#1b8f79'); setEditingSectionBackground(s.background || '#F2F7F5'); setEditingSectionIcon(s.icon || 'boxes'); }} aria-label={t('إعادة تسمية','Rename')}><Pencil size={14}/></button><button type="button" style={button} onClick={() => toggleSectionHomeVisibility(s.id)} aria-label={t('إظهار أو إخفاء من الرئيسية','Show or hide on Home')} title={s.hiddenHome ? t('مخفي من الرئيسية','Hidden from Home') : t('ظاهر في الرئيسية','Shown on Home')}>{s.hiddenHome ? <EyeOff size={14}/> : <Eye size={14}/>}</button><button type="button" style={button} onClick={() => archiveSection(s.id)} aria-label={t('أرشفة أو استعادة','Archive or restore')}>{s.archived ? <RotateCcw size={14}/> : <Archive size={14}/>}</button>{s.archived && <button type="button" style={{ ...button, color: '#b42318' }} onClick={() => deleteArchivedSection(s.id)} aria-label={t('حذف القسم الفارغ نهائيًا','Permanently delete empty section')} title={t('حذف نهائي للقسم الفارغ فقط','Permanently delete empty section only')}><Trash2 size={14}/></button>}{editingSectionName && selectedId === s.id && <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 7 }}><input style={input} value={editingSectionName} onChange={e => setEditingSectionName(e.target.value)}/><input type="color" value={editingSectionColor} onChange={e => setEditingSectionColor(e.target.value)} style={{ width: 40, border: 0, background: 'transparent' }}/><input type="color" value={editingSectionBackground} onChange={e => setEditingSectionBackground(e.target.value)} style={{ width: 40, border: 0, background: 'transparent' }}/><select style={{ ...input, maxWidth: 115 }} value={editingSectionIcon} onChange={e => setEditingSectionIcon(e.target.value)}><option value="boxes">Boxes</option><option value="wallet">Wallet</option><option value="home">Home</option><option value="users">Users</option><option value="folder">Folder</option><option value="target">Target</option><option value="calendar">Calendar</option><option value="star">Star</option></select><button type="button" style={button} onClick={() => renameSection(s.id)}>{t('حفظ','Save')}</button></div>}</div>; })}</div>}</div>
      <div style={card}><h3 style={title}>{t('الأقسام الأساسية','Built-in modules')}</h3><p style={{ margin: '6px 0 10px', opacity: .7, fontSize: 12 }}>{t('الأقسام الأساسية محمية من الحذف أو التعديل المباشر حتى لا تتأثر الحسابات والبيانات المالية.','Built-in modules are protected from direct deletion or editing to preserve financial data and calculations.')}</p>{builtIns.map(([id, a, e]) => <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--border, #eee)' }}><Layers3 size={15} opacity={.6}/><span style={{ flex: 1, fontSize: 13 }}>{t(a,e)}</span><small style={{ opacity: .55 }}>{t('أساسي','Built-in')}</small></div>)}</div>
    </div>}

    {tab === 'fields' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('إضافة الحقول إلى','Add fields to')}<select style={input} value={fieldModuleId} onChange={e => { setFieldModuleId(e.target.value); setRelationTo(''); }}><option value="">{t('قسم مخصص','Custom section')}</option>{builtIns.filter(([id]) => id !== 'finance').map(([id, ar, en]) => <option key={id} value={id}>{t(ar,en)}</option>)}</select></label></div>
      {(!fieldModuleId && !selected) ? <div style={card}>{t('أنشئ أو اختر قسمًا مخصصًا أولًا.','Create or choose a custom section first.')}</div> : <>
        <div style={card}><h3 style={title}>{t('إضافة حقل','Add a field')} · {fieldTargetName}</h3><div style={{ display: 'grid', gap: 9, marginTop: 12 }}><input style={input} value={fieldName} onChange={e => setFieldName(e.target.value)} placeholder={t('اسم الحقل','Field name')}/><select style={input} value={fieldType} onChange={e => setFieldType(e.target.value as FieldType)}><option value="text">{t('نص','Text')}</option><option value="number">{t('رقم','Number')}</option><option value="date">{t('تاريخ','Date')}</option><option value="select">{t('قائمة اختيارات','Select list')}</option><option value="checkbox">{t('نعم / لا','Yes / No')}</option><option value="relation">{t('ربط بقسم آخر','Relation to another section')}</option></select>
          {fieldType === 'select' && <textarea style={{ ...input, minHeight: 88 }} value={fieldOptions} onChange={e => setFieldOptions(e.target.value)} placeholder={t('اكتب كل اختيار في سطر','Enter one option per line')}/>}
          {fieldType === 'relation' && <select style={input} value={relationTo} onChange={e => setRelationTo(e.target.value)}><option value="">{t('اختر القسم المرتبط','Choose related section')}</option>{fieldModuleId ? builtIns.filter(([id]) => id !== fieldModuleId && id !== 'finance').map(([id, ar, en]) => <option key={id} value={id}>{t(ar,en)}</option>) : config.sections.filter(section => section.id !== selected?.id && !section.archived).map(section => <option key={section.id} value={section.id}>{section.name}</option>)}</select>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}><input type="checkbox" checked={fieldRequired} onChange={e => setFieldRequired(e.target.checked)}/>{t('حقل إلزامي','Required field')}</label><button type="button" style={{ ...button, justifyContent: 'center', background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff' }} onClick={addField} disabled={!fieldName.trim()}><Plus size={16}/>{t('إضافة الحقل','Add field')}</button></div></div>
        <div style={card}><h3 style={title}>{t('حقول القسم','Section fields')} · {fieldTargetName}</h3>{targetFields.length === 0 ? <p style={{ opacity: .65, fontSize: 13 }}>{t('لا توجد حقول بعد.','No fields yet.')}</p> : targetFields.map(f => <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0', borderBottom: '1px solid var(--border, #eee)', opacity: f.archived ? .55 : 1 }}><Type size={16}/><span style={{ flex: 1, fontSize: 13 }}>{f.label}{f.required ? ' · *' : ''}<small style={{ display: 'block', opacity: .6 }}>{f.type === 'relation' ? t('مرتبط بـ: ','Related to: ') + (config.sections.find(s => s.id === f.relationTo)?.name || builtIns.find(([id]) => id === f.relationTo)?.[1] || f.relationTo || '') : f.type === 'select' ? f.options.join('، ') : f.type}</small></span><button type="button" style={button} onClick={() => renameField(f.id)} aria-label={t('تعديل الحقل','Edit field')}><Pencil size={14}/></button><button type="button" style={button} onClick={() => toggleFieldRequired(f.id)} aria-label={t('تبديل إلزامي أو اختياري','Toggle required')} title={f.required ? t('إلزامي','Required') : t('اختياري','Optional')}>{f.required ? '*' : '○'}</button><button type="button" style={button} onClick={() => archiveField(f.id)}>{f.archived ? <RotateCcw size={14}/> : <Archive size={14}/>}</button></div>)}</div>
      </>}
    </div>}

    {tab === 'records' && <div style={{ display: 'grid', gap: 12 }}>
      {!selected ? <div style={card}>{t('أنشئ أو اختر قسمًا مخصصًا أولًا.','Create or choose a custom section first.')}</div> : <>
        <div style={card}><div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><h3 style={title}>{editingRecordId ? t('تعديل سجل','Edit record') : t('سجلات ','Records ') + selected.name}</h3><button type="button" style={{ ...button, background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff' }} onClick={startNewRecord}><Plus size={15}/>{t('سجل جديد','New record')}</button></div>
          {recordFormOpen && <div style={{ display: 'grid', gap: 10, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border, #eee)' }}>
            {activeFields.length === 0 && <p style={{ fontSize: 12, opacity: .65 }}>{t('أضف حقولًا للقسم من تبويب الحقول والربط.','Add fields in the Fields & links tab.')}</p>}
            {activeFields.map(f => <label key={f.id} style={{ display: 'grid', gap: 6, fontSize: 13 }}>{f.label}{f.required ? ' *' : ''}{renderFieldInput(f)}</label>)}
            <div style={{ display: 'flex', gap: 8 }}><button type="button" style={{ ...button, flex: 1, justifyContent: 'center', background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff' }} onClick={saveRecord}>{t('حفظ السجل','Save record')}</button><button type="button" style={button} onClick={() => { setEditingRecordId(''); setRecordValues({}); setRecordFormOpen(false); }}>{t('إلغاء','Cancel')}</button></div>
          </div>}
        </div>
        <div style={card}><input style={input} value={recordSearch} onChange={e => setRecordSearch(e.target.value)} placeholder={t('بحث في السجلات...','Search records...')}/>{visibleRecords.length === 0 ? <p style={{ opacity: .65, fontSize: 13, marginTop: 12 }}>{t('لا توجد سجلات. اضغط سجل جديد للبدء.','No records yet. Tap New record to begin.')}</p> : visibleRecords.map(r => <div key={r.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '12px 0', borderBottom: '1px solid var(--border, #eee)', opacity: r.deletedAt ? .5 : 1 }}><div style={{ flex: 1, minWidth: 0 }}><strong style={{ fontSize: 13 }}>{Object.entries(r.values).map(([id,v]) => activeFields.find(f => f.id === id)?.type === 'checkbox' ? (v ? t('نعم','Yes') : '') : String(v ?? '')).filter(Boolean).join(' · ') || t('سجل بدون بيانات','Empty record')}</strong><small style={{ display: 'block', opacity: .55, marginTop: 4 }}>{new Date(r.updatedAt).toLocaleString(ar ? 'ar' : 'en')}</small></div>{!r.deletedAt && <><button type="button" style={button} onClick={() => editRecord(r)}><Pencil size={14}/></button>{orderedSections.some(section => section.id !== selected.id && !section.archived) && <select aria-label={t('نقل السجل إلى قسم آخر','Move record to another section')} style={{ ...input, width: 118, minWidth: 92, padding: '6px 7px', fontSize: 11 }} value="" onChange={event => { if (event.target.value) moveRecord(r.id, event.target.value); }}><option value="">{t('نقل إلى...','Move to...')}</option>{orderedSections.filter(section => section.id !== selected.id && !section.archived).map(section => <option key={section.id} value={section.id}>{section.name}</option>)}</select>}</>}<button type="button" style={button} onClick={() => archiveRecord(r.id)}>{r.deletedAt ? <RotateCcw size={14}/> : <Archive size={14}/>}</button></div>)}</div>
      </>}
    </div>}

    {tab === 'modules' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('ترتيب وإظهار الأقسام الأساسية','Arrange and show built-in sections')}</h3><p style={{ fontSize: 12, opacity: .7, lineHeight: 1.7 }}>{t('يمكنك إخفاء القسم من القائمة الجانبية أو تغيير ترتيبه. هذا لا يحذف القسم أو بياناته، والإعدادات تظل ظاهرة دائمًا.','Hide a section from the sidebar or change its order. This never deletes the section or its data; Settings always remains visible.')}</p>
        {orderedNavigationModules.map((module, index) => { const hidden = config.modules.hiddenNavigation.includes(module.id); return <div key={module.id} draggable onDragStart={event => { setDraggedNavigationId(module.id); event.dataTransfer.effectAllowed = 'move'; }} onDragOver={event => { if (draggedNavigationId) event.preventDefault(); }} onDrop={event => { event.preventDefault(); if (draggedNavigationId) reorderNavigationModules(draggedNavigationId, module.id); setDraggedNavigationId(null); }} onDragEnd={() => setDraggedNavigationId(null)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0', borderBottom: '1px solid var(--border, #eee)', opacity: hidden ? .55 : 1 }}><span style={{ flex: 1, fontSize: 13 }}>{t(module.ar,module.en)}{module.id === 'settings' ? ' · ' + t('أساسي','Required') : ''}</span><button type="button" style={button} onClick={() => moveNavigationModule(module.id,-1)} disabled={index === 0} aria-label={t('تحريك لأعلى','Move up')}><ChevronUp size={14}/></button><button type="button" style={button} onClick={() => moveNavigationModule(module.id,1)} disabled={index === orderedNavigationModules.length-1} aria-label={t('تحريك لأسفل','Move down')}><ChevronDown size={14}/></button><button type="button" style={{ ...button, minWidth: 78, justifyContent: 'center' }} onClick={() => toggleNavigationModule(module.id)} disabled={module.id === 'settings'}>{module.id === 'settings' ? t('ظاهر دائمًا','Always shown') : hidden ? t('مخفي','Hidden') : t('ظاهر','Visible')}</button></div>; })}
      </div>
    </div>}
    {tab === 'home' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('تخصيص الصفحة الرئيسية','Customize Home')}</h3><label style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 12, fontSize: 13 }}><input type="checkbox" checked={config.home.showBalances} onChange={toggleHomeBalances}/>{t('إظهار الأرصدة والقيم المالية','Show balances and financial amounts')}</label><p style={{ fontSize: 12, opacity: .65, marginBottom: 0 }}>{t('إيقاف هذا الخيار يخفي الأرقام المالية من العرض دون تغيير البيانات أو الحسابات.','Turning this off hides financial amounts from view without changing records or calculations.')}</p></div>
      <div style={card}><h3 style={title}>{t('ترتيب وإظهار بطاقات الرئيسية','Arrange and show Home cards')}</h3>{config.home.order.map((id,index)=>{const label=HOME_CARD_LABELS[id as keyof typeof HOME_CARD_LABELS];if(!label)return null;const hidden=config.home.hiddenCards.includes(id);return <div key={id} draggable onDragStart={event=>{setDraggedHomeCardId(id);event.dataTransfer.effectAllowed='move';}} onDragOver={event=>{if(draggedHomeCardId)event.preventDefault();}} onDrop={event=>{event.preventDefault();if(draggedHomeCardId)reorderHomeCards(draggedHomeCardId,id);setDraggedHomeCardId(null);}} onDragEnd={()=>setDraggedHomeCardId(null)} style={{display:'flex',alignItems:'center',gap:8,padding:'9px 0',borderBottom:'1px solid var(--border, #eee)',opacity:hidden ? .55 : 1}}><span style={{flex:1,fontSize:13}}>{t(label[0],label[1])}</span><button type="button" style={button} disabled={index===0} onClick={()=>moveHomeCard(id,-1)} aria-label={t('تحريك لأعلى','Move up')}><ChevronUp size={14}/></button><button type="button" style={button} disabled={index===config.home.order.length-1} onClick={()=>moveHomeCard(id,1)} aria-label={t('تحريك لأسفل','Move down')}><ChevronDown size={14}/></button><button type="button" style={{...button,minWidth:76,justifyContent:'center'}} onClick={()=>toggleHomeCard(id)}>{hidden?t('مخفي','Hidden'):t('ظاهر','Visible')}</button></div>})}</div>
    </div>}
    {tab === 'history' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('نسخ إعدادات مركز التحكم','Control Center backup')}</h3><p style={{ fontSize: 12, opacity: .7, lineHeight: 1.7 }}>{t('صدّر الأقسام والحقول والسجلات المخصصة والتفضيلات في ملف JSON، أو استورد نسخة سابقة. الاستيراد لا يغيّر الحسابات أو المعاملات المالية.','Export custom sections, fields, records and preferences to JSON, or import a previous backup. Import does not change financial accounts or transactions.')}</p><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}><button type="button" style={{ ...button, background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff' }} onClick={exportControlCenterBackup}><Download size={15}/>{t('تصدير نسخة','Export backup')}</button><button type="button" style={button} onClick={() => importInputRef.current?.click()}><Upload size={15}/>{t('استيراد نسخة','Import backup')}</button><input ref={importInputRef} type="file" accept="application/json,.json" hidden onChange={event => void importControlCenterBackup(event.target.files?.[0])}/></div></div>
      <div style={card}><h3 style={title}>{t('سجل تغييرات مركز التحكم','Control Center change history')}</h3><p style={{ fontSize: 12, opacity: .7, lineHeight: 1.7 }}>{t('يحتفظ التطبيق بآخر 8 نقاط استعادة لإعدادات وأقسام وحقول مركز التحكم. التراجع يعيد الحالة السابقة دون حذف بيانات الموديولات المالية.','The app keeps the latest 8 restore points for Control Center sections, fields and preferences. Undo restores the previous Control Center state without deleting financial module data.')}</p><button type="button" style={{ ...button, background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff', opacity: historyEntries.length ? 1 : .5 }} disabled={!historyEntries.length} onClick={undoLastChange}><RotateCcw size={15}/>{t('التراجع عن آخر تغيير','Undo last change')}</button></div>
      <div style={card}><h3 style={title}>{t('نقاط الاستعادة','Restore points')} · {historyEntries.length}/8</h3>{historyEntries.length === 0 ? <p style={{ fontSize: 13, opacity: .65 }}>{t('ستظهر هنا نقاط الاستعادة بعد أول تعديل.','Restore points will appear here after your first change.')}</p> : [...historyEntries].reverse().map((entry,index) => <div key={entry.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderBottom: '1px solid var(--border, #eee)' }}><span style={{ fontSize: 13 }}>{t('نقطة استعادة','Restore point')} {historyEntries.length-index}</span><small style={{ opacity: .6 }}>{new Date(entry.at).toLocaleString(ar ? 'ar' : 'en')}</small></div>)}</div>
      <div style={card}>
        <h3 style={title}>{t('سجل العمليات والبيانات','Business activity audit log')} · {auditEntries.length}</h3>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" style={button} onClick={exportAuditLog} disabled={!auditEntries.length}><Download size={14}/>{t('تصدير سجل النشاط','Export activity log')}</button>
        </div>
        <p style={{ fontSize: 12, opacity: .7, lineHeight: 1.7 }}>{t('يسجل إنشاء السجلات وتعديلها وحذفها في الموديولات، مع أسماء الحقول المتغيرة فقط. لا يخزن قيم الأرصدة أو المبالغ أو الملاحظات داخل سجل التدقيق.','Tracks record creation, updates and deletion across modules, storing changed field names only—not balances, amounts or notes.')}</p>
        {auditEntries.length === 0 ? <p style={{ fontSize: 13, opacity: .65 }}>{t('ستظهر العمليات هنا بعد أول تغيير على السجلات.','Activity will appear here after the first record change.')}</p> : [...auditEntries].reverse().slice(0, 50).map(entry => {
          const moduleName = config.sections.find(section => section.id === entry.module)?.name || builtIns.find(([id]) => id === entry.module)?.[1] || navigationModules.find(module => module.id === entry.module)?.ar || entry.module;
          const actionLabel = entry.action === 'created' ? t('إنشاء','Created') : entry.action === 'updated' ? t('تعديل','Updated') : t('حذف','Deleted');
          return <div key={entry.id} style={{ display: 'grid', gap: 4, padding: '10px 0', borderBottom: '1px solid var(--border, #eee)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>{entry.recordLabel}</strong>
              <span style={{ fontSize: 11, opacity: .7 }}>{actionLabel} · {moduleName}</span>
              <small style={{ marginInlineStart: 'auto', opacity: .55 }}>{new Date(entry.at).toLocaleString(ar ? 'ar' : 'en')}</small>
            </div>
            {entry.changedFields.length > 0 && <small style={{ opacity: .65 }}>{t('الحقول المتغيرة: ','Changed fields: ')}{entry.changedFields.join('، ')}</small>}
          </div>;
        })}
      </div>
    </div>}
    {tab === 'appearance' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}>
        <h3 style={title}><Layers3 size={17} style={{ verticalAlign: 'middle', marginInlineEnd: 7 }}/>{t('تخصيص شكل كل موديول','Independent module appearance')}</h3>
        <label style={{ display: 'grid', gap: 7, marginTop: 12, fontSize: 13 }}>{t('اختر الموديول','Choose module')}
          <select style={input} value={styleModuleId} onChange={e => setStyleModuleId(e.target.value)}>{builtIns.map(([id, arName, enName]) => <option key={id} value={id}>{t(arName,enName)}</option>)}</select>
        </label>
        {(() => { const style = config.moduleStyles[styleModuleId] || {}; const value = { ...config.appearance, ...style }; return <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('اللون الأساسي للموديول','Module accent')}<div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>{colors.map(color => <button key={color} type="button" onClick={() => updateModuleStyle({ accent: color })} aria-label={color} style={{ width: 32, height: 32, borderRadius: '50%', background: color, border: value.accent === color ? '3px solid var(--text, #111)' : '2px solid transparent' }}/>)}</div></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('خلفية الموديول','Module background')}<div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>{['#FAF7F0','#F2F7F5','#F4F6FB','#F8F3F8','#F7F7F7','#FFF8EA','#FFFFFF','#172033'].map(color => <button key={color} type="button" onClick={() => updateModuleStyle({ background: color })} aria-label={color} style={{ width: 32, height: 32, borderRadius: 9, background: color, border: value.background === color ? '3px solid var(--aamaly-user-accent, #1b8f79)' : '1px solid var(--border, #ddd)' }}/>)}</div></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('خلفية البطاقات','Card background')}<div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>{['#FFFFFF','#F8FAFC','#F1F5F9','#FFFDF8','#172033'].map(color => <button key={color} type="button" onClick={() => updateModuleStyle({ cardBackground: color })} aria-label={color} style={{ width: 32, height: 32, borderRadius: 9, background: color, border: value.cardBackground === color ? '3px solid var(--aamaly-user-accent, #1b8f79)' : '1px solid var(--border, #ddd)' }}/>)}</div></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('لون الحدود','Border color')}<div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>{['#E2E8F0','#CBD5E1','#D6CFC2','#334155'].map(color => <button key={color} type="button" onClick={() => updateModuleStyle({ borderColor: color })} aria-label={color} style={{ width: 32, height: 32, borderRadius: 9, background: color, border: value.borderColor === color ? '3px solid var(--aamaly-user-accent, #1b8f79)' : '1px solid var(--border, #ddd)' }}/>)}</div></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('حجم الخط','Font size')} · {value.fontSize}px<input type="range" min="13" max="22" value={value.fontSize} onChange={e => updateModuleStyle({ fontSize: Number(e.target.value) })}/></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('سُمك الخط','Font weight')} · {value.fontWeight}<input type="range" min="400" max="800" step="100" value={value.fontWeight} onChange={e => updateModuleStyle({ fontWeight: Number(e.target.value) })}/></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('استدارة البطاقات','Card radius')} · {value.radius}px<input type="range" min="6" max="28" value={value.radius} onChange={e => updateModuleStyle({ radius: Number(e.target.value) })}/></label>
          <label style={{ display: 'grid', gap: 7, fontSize: 13 }}>{t('نوع الخط','Font family')}<select style={input} value={value.fontFamily} onChange={e => updateModuleStyle({ fontFamily: e.target.value })}>{fonts.map(font => <option key={font.value} value={font.value}>{t(font.ar,font.en)}</option>)}</select></label>
          <div style={{ padding: 16, borderRadius: value.radius, background: value.cardBackground || value.background, color: value.accent, border: '1px solid ' + (value.borderColor || 'var(--border, #ddd)'), fontSize: value.fontSize, fontWeight: value.fontWeight, fontFamily: value.fontFamily === 'system' ? 'inherit' : value.fontFamily }}>{t('معاينة مستقلة للموديول','Independent module preview')}</div>
          <button type="button" style={button} onClick={resetModuleStyle}>{t('إعادة إعدادات الموديول للثيم العام','Reset this module to global theme')}</button>
        </div>; })()}
      </div>
      <div style={card}><h3 style={title}><Type size={17} style={{ verticalAlign: 'middle', marginInlineEnd: 7 }}/>{t('الخطوط والقراءة','Typography')}</h3><label style={{ display: 'grid', gap: 7, marginTop: 14, fontSize: 13 }}>{t('نوع الخط','Font family')}<select style={input} value={config.appearance.fontFamily} onChange={e => updateAppearance({ fontFamily: e.target.value })}>{fonts.map(f => <option key={f.value} value={f.value}>{t(f.ar,f.en)}</option>)}</select></label><label style={{ display: 'grid', gap: 7, marginTop: 14, fontSize: 13 }}>{t('حجم الخط','Font size')} · {config.appearance.fontSize}px<input type="range" min="13" max="22" value={config.appearance.fontSize} onChange={e => updateAppearance({ fontSize: Number(e.target.value) })}/></label><label style={{ display: 'grid', gap: 7, marginTop: 14, fontSize: 13 }}>{t('سُمك الخط','Font weight')} · {config.appearance.fontWeight}<input type="range" min="400" max="800" step="100" value={config.appearance.fontWeight} onChange={e => updateAppearance({ fontWeight: Number(e.target.value) })}/></label><p style={{ margin: '10px 0 0', fontSize: config.appearance.fontSize, fontWeight: config.appearance.fontWeight, fontFamily: config.appearance.fontFamily === 'system' ? 'inherit' : config.appearance.fontFamily }}>{t('معاينة النص داخل مركز التحكم','Preview text inside Control Center')}</p></div>
      <div style={card}><h3 style={title}><Palette size={17} style={{ verticalAlign: 'middle', marginInlineEnd: 7 }}/>{t('اللون الأساسي','Accent color')}</h3><div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 14 }}>{colors.map(color => <button key={color} type="button" onClick={() => updateAppearance({ accent: color })} aria-label={color} style={{ width: 36, height: 36, borderRadius: '50%', background: color, border: config.appearance.accent === color ? '3px solid var(--text, #111)' : '2px solid transparent' }}/>)}</div><h3 style={{ ...title, marginTop: 18 }}>{t('لون خلفية التطبيق','App background')}</h3><div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>{['#FAF7F0','#F2F7F5','#F4F6FB','#F8F3F8','#F7F7F7','#FFF8EA'].map(color => <button key={color} type="button" onClick={() => updateAppearance({ background: color })} aria-label={color} style={{ width: 36, height: 36, borderRadius: 10, background: color, border: config.appearance.background === color ? '3px solid var(--aamaly-user-accent, #1b8f79)' : '1px solid var(--border, #ddd)' }}/>)}</div></div>
      <div style={card}><h3 style={title}>{t('زوايا البطاقات','Card corners')}</h3><label style={{ display: 'grid', gap: 7, marginTop: 12, fontSize: 13 }}>{config.appearance.radius}px<input type="range" min="6" max="28" value={config.appearance.radius} onChange={e => updateAppearance({ radius: Number(e.target.value) })}/></label><div style={{ marginTop: 12, padding: 16, border: '1px solid var(--border, #ddd)', borderRadius: config.appearance.radius, color: 'var(--aamaly-user-accent, #1b8f79)' }}>{t('معاينة البطاقة','Card preview')}</div></div>
    </div>}
    <footer style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: .8 }}><ShieldCheck size={17}/><span>{notice || t('الحفظ محلي مع المزامنة عند توفر الاتصال. الحذف أرشفة قابلة للاستعادة.','Local save with cloud sync when online. Deletion is recoverable archiving.')}</span></footer>
  </section>;
}
