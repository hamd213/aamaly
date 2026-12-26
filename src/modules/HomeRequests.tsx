import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardPaste, Loader2, ShoppingBasket, Sparkles, Trash2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { recordDeletedIds, useCloudSync } from '../lib/cloud-sync';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  HOME_REQUESTS_KEY,
  makeHomeRequests,
  parsePastedRequests,
  readHomeRequests,
  toggleHomeRequest,
  type HomeRequestItem,
} from './home-requests';

const CATEGORY_AR: Record<string, string> = {
  groceries: 'تموين ومطبخ', produce: 'خضار وفواكه', meat_dairy: 'لحوم وألبان',
  bakery_drinks: 'مخبوزات ومشروبات', household: 'منظفات ومنزل', car: 'السيارة',
  health: 'صحة وصيدلية', other: 'أخرى',
};

export function HomeRequests({ language }: { language: 'ar' | 'en' }) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const { syncNow } = useCloudSync();
  const [items, setItems] = useState<HomeRequestItem[]>(() => {
    try { return readHomeRequests(localStorage.getItem(HOME_REQUESTS_KEY)); } catch { return []; }
  });
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    try { localStorage.setItem(HOME_REQUESTS_KEY, JSON.stringify(items)); } catch { /* optional */ }
    syncNow();
  }, [items, syncNow]);

  useEffect(() => {
    const refresh = () => {
      try { setItems(readHomeRequests(localStorage.getItem(HOME_REQUESTS_KEY))); } catch { /* keep */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refresh);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refresh);
  }, []);

  const pending = useMemo(() => items.filter((i) => !i.bought), [items]);
  const bought = useMemo(() => items.filter((i) => i.bought), [items]);

  const addWithAi = async () => {
    const lines = parsePastedRequests(paste);
    if (!lines.length) { setNotice(t('الصق طلبات البيت الأول.', 'Paste the home requests first.')); return; }
    setBusy(true); setNotice('');
    try {
      let entries: Array<{ name: string; original?: string; category?: string; quantity?: number }> | null = null;
      let aiError = '';
      const accept = (dataJson: { items?: Array<{ name?: string; original?: string; category?: string; quantity?: number }> } | null): Array<{ name: string; original?: string; category?: string; quantity?: number }> | null => {
        if (dataJson && Array.isArray(dataJson.items) && dataJson.items.length) {
          const mapped = dataJson.items.filter((i) => i.name?.trim()).map((i) => ({ name: String(i.name), original: i.original, category: i.category, quantity: i.quantity }));
          if (mapped.length) return mapped;
        }
        return null;
      };
      if (!isSupabaseConfigured) {
        aiError = t('البرنامج مش مربوط بالحساب، فالذكاء الاصطناعي مش هيشتغل.', 'App is not connected, so AI cannot run.');
      } else {
        // نفس خدمة الذكاء الشغالة في قراءة الفواتير الأول، وبعدها خدمة الويب احتياطيًا.
        try {
          const { data: fnData, error: fnError } = await supabase.functions.invoke('parse-receipt', {
            body: { mode: 'rename-items', text: paste.slice(0, 8000) },
          });
          if (!fnError) entries = accept(fnData as { items?: Array<{ name?: string }> });
          else aiError = fnError.message || '';
        } catch (e) { aiError = e instanceof Error ? e.message : ''; }
        if (!entries) {
          try {
            const { data } = await supabase.auth.getSession();
            const token = data.session?.access_token;
            if (!token) {
              aiError = t('سجّل الدخول الأول عشان الذكاء الاصطناعي يشتغل.', 'Sign in first so AI can run.');
            } else {
              const base = Capacitor.isNativePlatform()
                ? (((import.meta.env.VITE_PUBLIC_APP_URL as string | undefined) || 'https://aamaly.vercel.app').replace(/\/+$/, ''))
                : '';
              const response = await fetch(`${base}/api/parse-receipt`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ mode: 'rename-items', text: paste.slice(0, 8000) }),
              });
              const dataJson = (await response.json().catch(() => ({}))) as { items?: Array<{ name?: string; original?: string; category?: string; quantity?: number }>; error?: string };
              if (response.ok) entries = accept(dataJson);
              else if (dataJson.error) aiError = dataJson.error;
            }
          } catch (e) { if (!aiError) aiError = e instanceof Error ? e.message : ''; }
        }
      }
      if (entries?.length) {
        setItems((prev) => [...makeHomeRequests(entries), ...prev]);
        setNotice(t(`اتضافت ${entries.length} طلبات بأسماء مظبوطة بالذكاء الاصطناعي.`, `Added ${entries.length} requests, renamed by AI.`));
      } else {
        setItems((prev) => [...makeHomeRequests(lines.map((name) => ({ name }))), ...prev]);
        setNotice(t('اتضافت الطلبات زي ما هي. الذكاء الاصطناعي ما اشتغلش: ', 'Added as pasted. AI failed: ') + (aiError || t('سبب غير معروف', 'unknown reason')));
      }
      setPaste('');
    } finally { setBusy(false); }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setPaste(text);
      else setNotice(t('الحافظة فاضية، الصق النص في الخانة.', 'Clipboard is empty; paste into the box.'));
    } catch { setNotice(t('الصق النص في الخانة مباشرة.', 'Paste the text into the box.')); }
  };

  const remove = (id: string) => { recordDeletedIds([id]); setItems((prev) => prev.filter((i) => i.id !== id)); };
  const clearBought = () => { recordDeletedIds(bought.map((i) => i.id)); setItems((prev) => prev.filter((i) => !i.bought)); };

  const row = (item: HomeRequestItem) => (
    <li key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 14, background: 'var(--surface)', opacity: item.bought ? 0.65 : 1 }}>
      <button type="button" aria-label={t('علامة شراء', 'Mark bought')} onClick={() => setItems((prev) => toggleHomeRequest(prev, item.id))}
        style={{ width: 30, height: 30, flex: '0 0 30px', borderRadius: 10, border: '2px solid var(--green)', background: item.bought ? 'var(--green)' : 'transparent', color: '#fff', display: 'grid', placeItems: 'center' }}>
        {item.bought ? <Check size={18} strokeWidth={3} /> : null}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ display: 'block', fontSize: 15, textDecoration: item.bought ? 'line-through' : 'none' }}>
          {item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ''}
        </strong>
        <small style={{ color: 'var(--muted)', fontSize: 12 }}>
          {rtl ? (CATEGORY_AR[item.category] || 'أخرى') : item.category}
          {item.original && item.original !== item.name ? ` · ${t('الأصل', 'was')}: ${item.original}` : ''}
        </small>
      </div>
      <button type="button" aria-label={t('حذف', 'Delete')} onClick={() => remove(item.id)}
        style={{ border: 0, background: 'transparent', color: '#c0392b', padding: 6 }}><Trash2 size={17} /></button>
    </li>
  );

  return (
    <section dir={rtl ? 'rtl' : 'ltr'} style={{ margin: '14px 0', padding: 16, border: '1px solid var(--line)', borderRadius: 20, background: 'var(--surface-soft)', boxShadow: 'var(--shadow)' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ width: 38, height: 38, borderRadius: 12, background: 'var(--green)', color: '#fff', display: 'grid', placeItems: 'center' }}><ShoppingBasket size={20} /></span>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, fontSize: 19 }}>{t('طلبات البيت', 'Home requests')}</h2>
          <small style={{ color: 'var(--muted)' }}>{pending.length} {t('لسه ما اتشترتش', 'still to buy')} · {bought.length} {t('اتشترت', 'bought')}</small>
        </div>
        {bought.length > 0 && (
          <button type="button" className="tr-secondary-cta" onClick={clearBought}>{t('مسح اللي اتشترى', 'Clear bought')}</button>
        )}
      </header>
      <p style={{ margin: '4px 0 10px', color: 'var(--muted)', fontSize: 13 }}>
        {t('الصق الطلبات نسخ زي ما هي، والذكاء الاصطناعي يعيد تسميتها بأسماء مظبوطة، واللي تشتريه اعمل عليه علامة.', 'Paste requests as copied; AI renames them cleanly. Mark each one when bought.')}
      </p>
      <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4}
        placeholder={t('مثال:\n٢ كيلو طماطم\nلبن وبيض\nمنظف ارضيات', 'e.g.\n2 kg tomatoes\nmilk and eggs')}
        style={{ width: '100%', boxSizing: 'border-box', borderRadius: 14, border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', padding: 12, fontSize: 16, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button type="button" className="sp-hero-cta" disabled={busy} onClick={() => void addWithAi()}>
          {busy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
          <span>{busy ? t('بيعيد التسمية…', 'Renaming…') : t('إضافة وإعادة تسمية بالذكاء الاصطناعي', 'Add & rename with AI')}</span>
        </button>
        <button type="button" className="tr-secondary-cta" onClick={() => void pasteFromClipboard()}>
          <ClipboardPaste size={16} /><span>{t('لصق من الحافظة', 'Paste from clipboard')}</span>
        </button>
      </div>
      {notice && <p role="status" style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--green-deep)' }}>{notice}</p>}
      {items.length === 0 ? (
        <p style={{ margin: '14px 0 2px', color: 'var(--muted)', fontSize: 13 }}>{t('مفيش طلبات لسه. الصق أول قائمة فوق.', 'No requests yet. Paste your first list above.')}</p>
      ) : (
        <>
          {pending.length > 0 && <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0, display: 'grid', gap: 8 }}>{pending.map(row)}</ul>}
          {bought.length > 0 && (
            <>
              <h3 style={{ margin: '16px 0 8px', fontSize: 14, color: 'var(--muted)' }}>{t('اتشترى ✓', 'Bought ✓')}</h3>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>{bought.map(row)}</ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
