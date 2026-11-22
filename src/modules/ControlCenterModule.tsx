import { useEffect, useMemo, useState } from 'react';
import { Boxes, Plus, Trash2, Pencil, Type, Palette, Layers3, SlidersHorizontal, Save, X, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';

type Language = 'ar' | 'en';
type FieldType = 'text' | 'number' | 'date' | 'select' | 'checkbox';
type CustomField = { id: string; label: string; type: FieldType; required: boolean; options: string[] };
type CustomSection = { id: string; name: string; fields: CustomField[]; createdAt: string };
type Appearance = { fontFamily: string; fontSize: number; accent: string; radius: number };
type Config = { version: 1; sections: CustomSection[]; appearance: Appearance };
const STORAGE_KEY = 'aamaly-control-center-v1';
const defaults: Config = {
  version: 1,
  sections: [],
  appearance: { fontFamily: 'system', fontSize: 16, accent: '#1b8f79', radius: 16 },
};
const builtIns = [
  ['finance', 'الإدارة المالية', 'Finance management'],
  ['money', 'الحسابات والأموال', 'Money & accounts'],
  ['people', 'الأشخاص والجهات', 'People & entities'],
  ['commitments', 'الالتزامات', 'Commitments'],
  ['installments', 'الأقساط', 'Installments'],
  ['salary', 'الراتب والتخطيط', 'Salary & planning'],
  ['wealth', 'الأصول', 'Assets'],
  ['goals', 'الأهداف المالية', 'Financial goals'],
  ['family', 'العائلة', 'Family'],
  ['life', 'الحياة والفواتير', 'Life & home'],
  ['documents', 'المستندات', 'Documents'],
  ['reports', 'التقارير', 'Reports'],
] as const;
const fonts = [
  { value: 'system', ar: 'خط النظام', en: 'System font' },
  { value: 'Arial, sans-serif', ar: 'Arial', en: 'Arial' },
  { value: '"Tahoma", sans-serif', ar: 'Tahoma', en: 'Tahoma' },
  { value: '"Georgia", serif', ar: 'Georgia', en: 'Georgia' },
];
const colors = ['#1b8f79', '#2563eb', '#7c3aed', '#d97706', '#db4777', '#475569'];

function readConfig(): Config {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const value = JSON.parse(raw) as Partial<Config>;
    return {
      version: 1,
      sections: Array.isArray(value.sections) ? value.sections.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && Array.isArray(s.fields)) : [],
      appearance: { ...defaults.appearance, ...(value.appearance || {}) },
    };
  } catch { return defaults; }
}

export default function ControlCenterModule({ language = 'ar' }: { language?: Language }) {
  const ar = language === 'ar';
  const t = (a: string, e: string) => ar ? a : e;
  const [config, setConfig] = useState<Config>(readConfig);
  const [tab, setTab] = useState<'sections' | 'fields' | 'appearance'>('sections');
  const [newSection, setNewSection] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldType, setFieldType] = useState<FieldType>('text');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [notice, setNotice] = useState('');
  const selected = config.sections.find(s => s.id === selectedId) || config.sections[0] || null;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)); setNotice(t('تم حفظ إعدادات مركز التحكم على هذا الجهاز.','Control Center settings saved on this device.')); }
    catch { setNotice(t('تعذر الحفظ على هذا الجهاز.','Could not save settings on this device.')); }
  }, [config, ar]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--aamaly-user-font', config.appearance.fontFamily === 'system' ? 'inherit' : config.appearance.fontFamily);
    root.style.setProperty('--aamaly-user-font-size', config.appearance.fontSize + 'px');
    root.style.setProperty('--aamaly-user-accent', config.appearance.accent);
    root.style.setProperty('--aamaly-user-radius', config.appearance.radius + 'px');
    return () => {
      root.style.removeProperty('--aamaly-user-font');
      root.style.removeProperty('--aamaly-user-font-size');
      root.style.removeProperty('--aamaly-user-accent');
      root.style.removeProperty('--aamaly-user-radius');
    };
  }, [config.appearance]);

  const tabs = useMemo(() => [
    { id: 'sections' as const, label: t('الأقسام','Sections'), icon: Boxes },
    { id: 'fields' as const, label: t('الحقول','Fields'), icon: SlidersHorizontal },
    { id: 'appearance' as const, label: t('الشكل والخطوط','Appearance & fonts'), icon: Palette },
  ], [ar]);

  const addSection = () => {
    const name = newSection.trim();
    if (!name) return;
    const item: CustomSection = { id: 'custom-' + Date.now().toString(36), name, fields: [], createdAt: new Date().toISOString() };
    setConfig(current => ({ ...current, sections: [...current.sections, item] }));
    setSelectedId(item.id); setNewSection('');
  };
  const deleteSection = (id: string) => {
    if (!window.confirm(t('حذف تعريف القسم؟ لن يتم حذف أي بيانات مالية موجودة.','Delete this section definition? Existing financial data will not be deleted.'))) return;
    setConfig(current => ({ ...current, sections: current.sections.filter(s => s.id !== id) }));
    if (selectedId === id) setSelectedId('');
  };
  const addField = () => {
    if (!selected || !fieldName.trim()) return;
    const field: CustomField = { id: 'field-' + Date.now().toString(36), label: fieldName.trim(), type: fieldType, required: fieldRequired, options: [] };
    setConfig(current => ({ ...current, sections: current.sections.map(s => s.id === selected.id ? { ...s, fields: [...s.fields, field] } : s) }));
    setFieldName(''); setFieldRequired(false);
  };
  const updateAppearance = (patch: Partial<Appearance>) => setConfig(current => ({ ...current, appearance: { ...current.appearance, ...patch } }));

  const card: React.CSSProperties = { background: 'var(--surface, #fff)', border: '1px solid var(--border, #e5e7eb)', borderRadius: 16, padding: 16, minWidth: 0 };
  const button: React.CSSProperties = { border: '1px solid var(--border, #e5e7eb)', borderRadius: 12, padding: '10px 12px', background: 'var(--surface, #fff)', color: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', font: 'inherit' };
  const input: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', border: '1px solid var(--border, #d1d5db)', borderRadius: 10, padding: 11, background: 'var(--surface, #fff)', color: 'inherit', font: 'inherit' };
  const title: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 750 };

  return <section className="screen-enter" style={{ display: 'grid', gap: 16, paddingBottom: 24 }}>
    <header style={{ ...card, display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--aamaly-user-accent, #1b8f79) 14%, transparent)', color: 'var(--aamaly-user-accent, #1b8f79)' }}><SlidersHorizontal size={22}/></span>
      <div style={{ minWidth: 0, flex: 1 }}><div style={{ fontSize: 11, opacity: .65, letterSpacing: '.08em' }}>{t('AAMALY CONTROL CENTER','AAMALY CONTROL CENTER')}</div><h2 style={{ ...title, fontSize: 20 }}>{t('مركز التحكم الشامل','Complete Control Center')}</h2><p style={{ margin: '5px 0 0', opacity: .7, fontSize: 13 }}>{t('إدارة تعريفاتك وتخصيص تجربة التطبيق.','Manage your definitions and personalize the app experience.')}</p></div>
    </header>
    <nav style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
      {tabs.map(item => { const Icon = item.icon; return <button key={item.id} type="button" onClick={() => setTab(item.id)} style={{ ...button, justifyContent: 'center', borderColor: tab === item.id ? 'var(--aamaly-user-accent, #1b8f79)' : undefined, background: tab === item.id ? 'color-mix(in srgb, var(--aamaly-user-accent, #1b8f79) 10%, var(--surface, #fff))' : undefined, fontSize: 12, padding: '12px 5px' }}><Icon size={16}/>{item.label}</button>; })}
    </nav>

    {tab === 'sections' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('إنشاء قسم جديد','Create a section')}</h3><p style={{ margin: '6px 0 12px', opacity: .7, fontSize: 13 }}>{t('الأقسام المخصصة تُحفظ كتعريفات مستقلة دون التأثير على الأقسام المالية الأصلية.','Custom sections are stored as independent definitions and do not alter built-in financial modules.')}</p><div style={{ display: 'flex', gap: 8 }}><input style={input} value={newSection} onChange={e => setNewSection(e.target.value)} placeholder={t('اسم القسم الجديد','New section name')} onKeyDown={e => { if (e.key === 'Enter') addSection(); }}/><button type="button" style={{ ...button, background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff', border: 0 }} onClick={addSection} disabled={!newSection.trim()}><Plus size={17}/>{t('إضافة','Add')}</button></div></div>
      <div style={card}><h3 style={title}>{t('الأقسام الأساسية','Built-in modules')}</h3><p style={{ margin: '6px 0 12px', opacity: .7, fontSize: 13 }}>{t('هذه أقسام مرتبطة بوظائف وحسابات حالية؛ إدارتها المتقدمة ستتم بعد ربط محرك التخصيص بها. لا يمكن حذفها من هنا.','These modules are connected to existing workflows and calculations. Advanced editing will be enabled after the customization engine is integrated. They cannot be deleted here.')}</p><div style={{ display: 'grid', gap: 8 }}>{builtIns.map(([id, a, e]) => <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0', borderBottom: '1px solid var(--border, #eee)' }}><Layers3 size={16} opacity={.65}/><span style={{ flex: 1, fontSize: 14 }}>{t(a,e)}</span><span style={{ fontSize: 11, opacity: .6 }}>{t('أساسي','Built-in')}</span></div>)}</div></div>
      <div style={card}><h3 style={title}>{t('الأقسام التي أنشأتها','Your custom sections')}</h3>{config.sections.length === 0 ? <p style={{ opacity: .65, fontSize: 13 }}>{t('لم تنشئ أقسامًا مخصصة بعد.','No custom sections yet.')}</p> : <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>{config.sections.map(s => <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--border, #eee)', borderRadius: 12, padding: 10 }}><Boxes size={17}/><span style={{ flex: 1, fontWeight: 650 }}>{s.name}</span><small style={{ opacity: .6 }}>{s.fields.length} {t('حقول','fields')}</small><button type="button" style={button} onClick={() => { setSelectedId(s.id); setTab('fields'); }} aria-label={t('تعديل الحقول','Edit fields')}><Pencil size={15}/></button><button type="button" style={{ ...button, color: '#c33' }} onClick={() => deleteSection(s.id)} aria-label={t('حذف القسم','Delete section')}><Trash2 size={15}/></button></div>)}</div>}</div>
    </div>}

    {tab === 'fields' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}>{t('منشئ الحقول','Field builder')}</h3><p style={{ margin: '6px 0 12px', opacity: .7, fontSize: 13 }}>{t('أضف حقولًا لتعريف القسم المخصص. هذه المرحلة تحفظ مخطط الحقول؛ ربط النماذج وتخزين سجلاتها سيكون في المرحلة التالية.','Add fields to a custom section definition. This phase stores the schema; connecting forms and records comes next.')}</p><select style={input} value={selected?.id || ''} onChange={e => setSelectedId(e.target.value)}><option value="">{t('اختر قسمًا مخصصًا','Choose a custom section')}</option>{config.sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{selected && <div style={{ display: 'grid', gap: 9, marginTop: 12 }}><input style={input} value={fieldName} onChange={e => setFieldName(e.target.value)} placeholder={t('اسم الحقل','Field label')}/><select style={input} value={fieldType} onChange={e => setFieldType(e.target.value as FieldType)}><option value="text">{t('نص','Text')}</option><option value="number">{t('رقم','Number')}</option><option value="date">{t('تاريخ','Date')}</option><option value="select">{t('قائمة اختيار','Select')}</option><option value="checkbox">{t('مربع اختيار','Checkbox')}</option></select><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}><input type="checkbox" checked={fieldRequired} onChange={e => setFieldRequired(e.target.checked)}/>{t('حقل إلزامي','Required field')}</label><button type="button" style={{ ...button, justifyContent: 'center', background: 'var(--aamaly-user-accent, #1b8f79)', color: '#fff', border: 0 }} onClick={addField} disabled={!fieldName.trim()}><Plus size={16}/>{t('إضافة الحقل','Add field')}</button></div>}</div>
      {selected && <div style={card}><h3 style={title}>{selected.name}</h3>{selected.fields.length === 0 ? <p style={{ opacity: .65, fontSize: 13 }}>{t('لا توجد حقول بعد.','No fields yet.')}</p> : selected.fields.map(field => <div key={field.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0', borderBottom: '1px solid var(--border, #eee)' }}><Type size={16}/><span style={{ flex: 1 }}>{field.label}</span><small style={{ opacity: .6 }}>{field.type}{field.required ? ' · *' : ''}</small><button type="button" style={{ ...button, color: '#c33' }} onClick={() => setConfig(current => ({ ...current, sections: current.sections.map(s => s.id === selected.id ? { ...s, fields: s.fields.filter(f => f.id !== field.id) } : s) }))}><Trash2 size={15}/></button></div>)}</div>}
    </div>}

    {tab === 'appearance' && <div style={{ display: 'grid', gap: 12 }}>
      <div style={card}><h3 style={title}><Type size={17} style={{ verticalAlign: 'middle', marginInlineEnd: 7 }}/>{t('الخطوط والقراءة','Typography')}</h3><label style={{ display: 'grid', gap: 7, marginTop: 14, fontSize: 13 }}>{t('نوع الخط','Font family')}<select style={input} value={config.appearance.fontFamily} onChange={e => updateAppearance({ fontFamily: e.target.value })}>{fonts.map(f => <option key={f.value} value={f.value}>{t(f.ar,f.en)}</option>)}</select></label><label style={{ display: 'grid', gap: 7, marginTop: 14, fontSize: 13 }}>{t('حجم الخط','Font size')} · {config.appearance.fontSize}px<input type="range" min="13" max="22" value={config.appearance.fontSize} onChange={e => updateAppearance({ fontSize: Number(e.target.value) })}/></label><p style={{ margin: '10px 0 0', fontSize: config.appearance.fontSize, fontFamily: config.appearance.fontFamily === 'system' ? 'inherit' : config.appearance.fontFamily }}>{t('معاينة النص داخل مركز التحكم','Preview text inside Control Center')}</p></div>
      <div style={card}><h3 style={title}><Palette size={17} style={{ verticalAlign: 'middle', marginInlineEnd: 7 }}/>{t('اللون الأساسي','Accent color')}</h3><div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 14 }}>{colors.map(color => <button key={color} type="button" onClick={() => updateAppearance({ accent: color })} aria-label={color} style={{ width: 36, height: 36, borderRadius: '50%', background: color, border: config.appearance.accent === color ? '3px solid var(--text, #111)' : '2px solid transparent' }}/>)}</div></div>
      <div style={card}><h3 style={title}>{t('زوايا البطاقات','Card corners')}</h3><label style={{ display: 'grid', gap: 7, marginTop: 12, fontSize: 13 }}>{config.appearance.radius}px<input type="range" min="6" max="28" value={config.appearance.radius} onChange={e => updateAppearance({ radius: Number(e.target.value) })}/></label><div style={{ marginTop: 12, padding: 16, border: '1px solid var(--border, #ddd)', borderRadius: config.appearance.radius, color: 'var(--aamaly-user-accent, #1b8f79)' }}>{t('معاينة البطاقة','Card preview')}</div></div>
    </div>}

    <footer style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, opacity: .8 }}><ShieldCheck size={17}/><span>{notice || t('تُحفظ إعدادات مركز التحكم محليًا على هذا الجهاز.','Control Center settings are saved locally on this device.')}</span></footer>
  </section>;
}
