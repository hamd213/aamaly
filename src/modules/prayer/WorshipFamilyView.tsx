import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, LogOut, Send, ShieldCheck, Smartphone, UserPlus, Users } from 'lucide-react';
import type {
  FamilyPrivacyLevel,
  PrayerKey,
  WorshipDayLog,
} from '../../domain/prayer/types';
import { createDefaultWorshipDayLog } from '../../domain/prayer/prayer-suite-store';
import {
  createFamilyPrayerGroup,
  joinFamilyPrayerGroup,
  leaveFamilyPrayerGroup,
  loadMyFamilyGroups,
  sendFamilyPrayerNudge,
  syncMyFamilyCheckin,
  updateFamilyMemberPrivacy,
  type FamilyGroupBundle,
} from '../../domain/prayer/family-prayer-service';
import { PRAYER_LABELS_AR } from '../../domain/prayer/prayer-times-service';
import { isSupabaseConfigured } from '../../lib/supabase';

const FARDH_KEYS: PrayerKey[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

export type WorshipFamilyViewProps = {
  dayKey: string;
  fardhByDay: Record<string, string[]>;
  tasbihByDay: Record<string, number>;
  worshipLogs: Record<string, WorshipDayLog>;
  onUpdateWorshipDay: (dayKey: string, next: WorshipDayLog) => void;
};

function getLastNDaysKeys(days: number): string[] {
  const now = new Date();
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    keys.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    );
  }
  return keys;
}

export default function WorshipFamilyView({
  dayKey,
  fardhByDay,
  tasbihByDay,
  worshipLogs,
  onUpdateWorshipDay,
}: WorshipFamilyViewProps) {
  const todayLog = worshipLogs[dayKey] || createDefaultWorshipDayLog();
  const todayFardh = (fardhByDay[dayKey] || []) as PrayerKey[];
  const todayTasbih = tasbihByDay[dayKey] || 0;

  // Family state
  const [bundles, setBundles] = useState<FamilyGroupBundle[]>([]);
  const [familyLoading, setFamilyLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [familyStatus, setFamilyStatus] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  // Create group form
  const [groupName, setGroupName] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [creatorPrivacy, setCreatorPrivacy] = useState<FamilyPrivacyLevel>('summary');

  // Join group form
  const [inviteCode, setInviteCode] = useState('');
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [joinPrivacy, setJoinPrivacy] = useState<FamilyPrivacyLevel>('summary');
  const [joinConsent, setJoinConsent] = useState(false);

  // Nudge form
  const [nudgePrayer, setNudgePrayer] = useState<PrayerKey>('Fajr');
  const [nudgeMessage, setNudgeMessage] = useState('تذكير لطيف بموعد الصلاة، تقبّل الله منا ومنكم.');

  const refreshFamily = async () => {
    setFamilyLoading(true);
    const res = await loadMyFamilyGroups(dayKey);
    setBundles(res.bundles);
    setSchemaMissing(Boolean(res.schemaMissing));
    if (res.error) setFamilyStatus(res.error);
    setFamilyLoading(false);
  };

  useEffect(() => {
    refreshFamily();
  }, [dayKey]);

  // Weekly & Monthly calm personal statistics (strictly factual counts — ZERO moral scoring!)
  const periodSummary = useMemo(() => {
    const last7 = getLastNDaysKeys(7);
    const last30 = getLastNDaysKeys(30);

    const summarize = (keys: string[]) => {
      let fardhTotal = 0;
      let sunanTotal = 0;
      let quranPages = 0;
      let fastingDays = 0;
      let witrDays = 0;
      let duhaDays = 0;
      let adhkarDays = 0;
      let tasbihTotal = 0;

      for (const k of keys) {
        fardhTotal += (fardhByDay[k] || []).length;
        tasbihTotal += tasbihByDay[k] || 0;
        const log = worshipLogs[k];
        if (!log) continue;
        sunanTotal += log.sunanRawatib || 0;
        quranPages += log.quranPages || 0;
        if (log.fasting) fastingDays++;
        if (log.witr) witrDays++;
        if (log.duha) duhaDays++;
        if (log.adhkarMorning || log.adhkarEvening) adhkarDays++;
      }

      return { fardhTotal, sunanTotal, quranPages, fastingDays, witrDays, duhaDays, adhkarDays, tasbihTotal };
    };

    return { week: summarize(last7), month: summarize(last30), last7 };
  }, [fardhByDay, tasbihByDay, worshipLogs]);

  const updateLog = (patch: Partial<WorshipDayLog>) => {
    onUpdateWorshipDay(dayKey, { ...todayLog, ...patch });
  };

  const handleCreateGroup = async () => {
    setFamilyStatus('');
    const res = await createFamilyPrayerGroup({
      groupName,
      displayName: creatorName,
      privacyLevel: creatorPrivacy,
    });
    if (res.error) {
      setFamilyStatus(res.error);
      return;
    }
    setGroupName('');
    setCreatorName('');
    setFamilyStatus('تم إنشاء المجموعة العائلية بنجاح. شارك رمز الدعوة مع أفراد العائلة.');
    await refreshFamily();
  };

  const handleJoinGroup = async () => {
    setFamilyStatus('');
    const res = await joinFamilyPrayerGroup({
      inviteCode,
      displayName: joinDisplayName,
      privacyLevel: joinPrivacy,
      consentGiven: joinConsent,
    });
    if (!res.ok) {
      setFamilyStatus(res.error || 'تعذر الانضمام للمجموعة.');
      return;
    }
    setInviteCode('');
    setJoinDisplayName('');
    setJoinConsent(false);
    setFamilyStatus('تم انضمامك إلى المجموعة العائلية بنجاح.');
    await refreshFamily();
  };

  const handleSyncCheckin = async (bundle: FamilyGroupBundle) => {
    const me = bundle.members.find(m => m.user_id === bundle.currentUserId);
    if (!me) return;
    const res = await syncMyFamilyCheckin({
      groupId: bundle.group.id,
      dayKey,
      prayersDone: todayFardh,
      privacyLevel: me.privacy_level,
    });
    setFamilyStatus(res.ok ? 'تمت مشاركة حالتك لليوم وفق إعداد الخصوصية الخاص بك.' : res.error || 'تعذر التحديث.');
    await refreshFamily();
  };

  const handleSendNudge = async (bundle: FamilyGroupBundle) => {
    const me = bundle.members.find(m => m.user_id === bundle.currentUserId);
    if (!me) return;
    const res = await sendFamilyPrayerNudge({
      groupId: bundle.group.id,
      senderName: me.display_name,
      prayerKey: nudgePrayer,
      message: nudgeMessage,
    });
    setFamilyStatus(res.ok ? 'تم إرسال التذكير اللطيف للمجموعة.' : res.error || 'تعذر إرسال التذكير.');
    await refreshFamily();
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      setFamilyStatus(`رمز الدعوة: ${code}`);
    }
  };

  return (
    <div className="prayer-stack">
      {/* Calm Personal Worship Tracker (No moral judgment or scores) */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <div>
            <h4>متابع العبادات الشخصي اليومي</h4>
            <p className="prayer-meta-inline">
              مساحة شخصية هادئة لتسجيل عباداتك اليومية دون أي درجات أو أحكام · الفروض المسجلة اليوم: {todayFardh.length}/5 · التسبيح: {todayTasbih}
            </p>
          </div>
        </div>

        <div className="worship-toggles-grid">
          <button
            type="button"
            className={`worship-toggle-card ${todayLog.duha ? 'is-on' : ''}`}
            onClick={() => updateLog({ duha: !todayLog.duha })}
          >
            <span>صلاة الضحى</span>
            <strong>{todayLog.duha ? 'تمت ✓' : 'تسجيل'}</strong>
          </button>

          <button
            type="button"
            className={`worship-toggle-card ${todayLog.witr ? 'is-on' : ''}`}
            onClick={() => updateLog({ witr: !todayLog.witr })}
          >
            <span>صلاة الوتر</span>
            <strong>{todayLog.witr ? 'تمت ✓' : 'تسجيل'}</strong>
          </button>

          <button
            type="button"
            className={`worship-toggle-card ${todayLog.qiyam ? 'is-on' : ''}`}
            onClick={() => updateLog({ qiyam: !todayLog.qiyam })}
          >
            <span>قيام الليل</span>
            <strong>{todayLog.qiyam ? 'تم ✓' : 'تسجيل'}</strong>
          </button>

          <button
            type="button"
            className={`worship-toggle-card ${todayLog.fasting ? 'is-on' : ''}`}
            onClick={() => updateLog({ fasting: !todayLog.fasting })}
          >
            <span>صيام تطوع / فرض</span>
            <strong>{todayLog.fasting ? 'صائم ✓' : 'تسجيل'}</strong>
          </button>

          <button
            type="button"
            className={`worship-toggle-card ${todayLog.adhkarMorning ? 'is-on' : ''}`}
            onClick={() => updateLog({ adhkarMorning: !todayLog.adhkarMorning })}
          >
            <span>أذكار الصباح</span>
            <strong>{todayLog.adhkarMorning ? 'تمت ✓' : 'تسجيل'}</strong>
          </button>

          <button
            type="button"
            className={`worship-toggle-card ${todayLog.adhkarEvening ? 'is-on' : ''}`}
            onClick={() => updateLog({ adhkarEvening: !todayLog.adhkarEvening })}
          >
            <span>أذكار المساء</span>
            <strong>{todayLog.adhkarEvening ? 'تمت ✓' : 'تسجيل'}</strong>
          </button>
        </div>

        <div className="prayer-form-grid">
          <label className="prayer-field">
            <span>السنن الرواتب اليوم (0 – 12 ركعة)</span>
            <input
              type="number"
              min={0}
              max={12}
              value={todayLog.sunanRawatib}
              onChange={e => updateLog({ sunanRawatib: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })}
            />
          </label>

          <label className="prayer-field">
            <span>صفحات القرآن المقروءة اليوم</span>
            <input
              type="number"
              min={0}
              max={604}
              value={todayLog.quranPages}
              onChange={e => updateLog({ quranPages: Math.max(0, Math.min(604, Number(e.target.value) || 0)) })}
            />
          </label>
        </div>

        {/* Last 7 Days Calm Overview */}
        <div className="worship-summary-grid">
          <article className="worship-stat-box">
            <h5>ملخص آخر 7 أيام</h5>
            <ul>
              <li>الفروض المسجلة: <strong>{periodSummary.week.fardhTotal}</strong> صلاة</li>
              <li>ركعات السنن الرواتب: <strong>{periodSummary.week.sunanTotal}</strong> ركعة</li>
              <li>الورد القرآني: <strong>{periodSummary.week.quranPages}</strong> صفحة</li>
              <li>الوتر والضحى: <strong>{periodSummary.week.witrDays}</strong> وتر · <strong>{periodSummary.week.duhaDays}</strong> ضحى</li>
              <li>أيام الأذكار: <strong>{periodSummary.week.adhkarDays}</strong> · الصيام: <strong>{periodSummary.week.fastingDays}</strong></li>
            </ul>
          </article>

          <article className="worship-stat-box">
            <h5>ملخص آخر 30 يومًا</h5>
            <ul>
              <li>الفروض المسجلة: <strong>{periodSummary.month.fardhTotal}</strong> صلاة</li>
              <li>ركعات السنن الرواتب: <strong>{periodSummary.month.sunanTotal}</strong> ركعة</li>
              <li>الورد القرآني: <strong>{periodSummary.month.quranPages}</strong> صفحة</li>
              <li>إجمالي التسبيح: <strong>{periodSummary.month.tasbihTotal.toLocaleString('ar-KW')}</strong></li>
              <li>أيام الصيام: <strong>{periodSummary.month.fastingDays}</strong> · أيام الأذكار: <strong>{periodSummary.month.adhkarDays}</strong></li>
            </ul>
          </article>
        </div>

        <div className="worship-week-bars" aria-label="سجل الصلوات لآخر 7 أيام">
          {periodSummary.last7.map(k => {
            const count = (fardhByDay[k] || []).length;
            return (
              <div key={k} className="worship-day-bar">
                <div className="worship-bar-track">
                  <span style={{ height: `${(count / 5) * 100}%` }} />
                </div>
                <small>{k.slice(8)}/{k.slice(5, 7)}</small>
                <b>{count}/5</b>
              </div>
            );
          })}
        </div>
      </section>

      {/* Family Prayer Groups (Supabase RLS + Explicit Consent) */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <div>
            <h4>
              <Users size={16} /> الصلاة العائلية المشتركة
            </h4>
            <p className="prayer-meta-inline">
              <ShieldCheck size={13} /> محمية بسياسات RLS وموافقة صريحة وتحكم كامل بالخصوصية (
              {isSupabaseConfigured ? 'مزامنة Supabase سحابية' : 'وضع محلي تجريبي'})
            </p>
          </div>
        </div>

        {schemaMissing && (
          <div className="prayer-warning-box">
            جداول المجموعات العائلية جاهزة في ملف الهجرة `supabase/migrations/202611280001_create_prayer_family_tables.sql`
            وتحتاج فقط تطبيقها على مشروع Supabase لتعمل المجموعات بين الأجهزة.
          </div>
        )}

        {familyStatus && <p className="prayer-status-text">{familyStatus}</p>}

        {/* Active Groups */}
        {!familyLoading && bundles.length > 0 && (
          <div className="prayer-stack-sm">
            {bundles.map(bundle => {
              const me = bundle.members.find(m => m.user_id === bundle.currentUserId);
              return (
                <article key={bundle.group.id} className="family-group-card">
                  <div className="prayer-panel-head">
                    <div>
                      <h5>{bundle.group.name}</h5>
                      <span className="prayer-meta-inline">
                        الأعضاء: {bundle.members.length} · رمز الدعوة: <strong>{bundle.group.invite_code}</strong>
                      </span>
                    </div>
                    <div className="prayer-row-actions">
                      <button
                        type="button"
                        className="prayer-mini-btn"
                        onClick={() => handleCopyCode(bundle.group.invite_code)}
                      >
                        {copiedCode === bundle.group.invite_code ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedCode === bundle.group.invite_code ? 'تم النسخ' : 'نسخ الرمز'}</span>
                      </button>
                      <button
                        type="button"
                        className="prayer-mini-btn danger"
                        onClick={async () => {
                          await leaveFamilyPrayerGroup(bundle.group.id);
                          await refreshFamily();
                        }}
                      >
                        <LogOut size={13} />
                        <span>مغادرة</span>
                      </button>
                    </div>
                  </div>

                  {me && (
                    <div className="family-my-controls">
                      <label className="prayer-field">
                        <span>مستوى خصوصيتي في هذه المجموعة</span>
                        <select
                          value={me.privacy_level}
                          onChange={async e => {
                            await updateFamilyMemberPrivacy(bundle.group.id, e.target.value as FamilyPrivacyLevel);
                            await refreshFamily();
                          }}
                        >
                          <option value="summary">مشاركة عدد صلوات اليوم فقط</option>
                          <option value="detailed">مشاركة تفاصيل الصلوات المؤداة اليوم</option>
                          <option value="private">خصوصية كاملة (عدم مشاركة الحالة)</option>
                        </select>
                      </label>
                      <button type="button" className="prayer-primary-btn" onClick={() => handleSyncCheckin(bundle)}>
                        مشاركة إنجازي لليوم ({todayFardh.length}/5)
                      </button>
                    </div>
                  )}

                  <div className="family-members-list">
                    {bundle.members.map(member => {
                      const checkin = bundle.checkins.find(c => c.user_id === member.user_id);
                      return (
                        <div key={member.user_id} className="family-member-row">
                          <div>
                            <strong>
                              {member.display_name} {member.role === 'owner' ? '· المنشئ' : ''}
                            </strong>
                            <small>
                              {member.privacy_level === 'private'
                                ? 'اختار إبقاء حالته خاصة'
                                : checkin
                                  ? member.privacy_level === 'detailed' && checkin.prayers_done.length > 0
                                    ? `أدّى اليوم: ${checkin.prayers_done.map(p => PRAYER_LABELS_AR[p]).join('، ')}`
                                    : `سجّل اليوم ${checkin.completed_count}/5 صلوات`
                                  : 'لم يشارك تحديث اليوم بعد'}
                            </small>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Gentle reminder nudge */}
                  <div className="family-nudge-box">
                    <div className="prayer-custom-form-row">
                      <select value={nudgePrayer} onChange={e => setNudgePrayer(e.target.value as PrayerKey)}>
                        {FARDH_KEYS.map(k => (
                          <option key={k} value={k}>
                            صلاة {PRAYER_LABELS_AR[k]}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={nudgeMessage}
                        onChange={e => setNudgeMessage(e.target.value)}
                        placeholder="رسالة تذكير لطيفة..."
                      />
                      <button type="button" className="prayer-soft-btn" onClick={() => handleSendNudge(bundle)}>
                        <Send size={14} />
                        <span>تذكير</span>
                      </button>
                    </div>

                    {bundle.nudges.length > 0 && (
                      <div className="family-nudges-list">
                        {bundle.nudges.slice(0, 4).map(n => (
                          <p key={n.id}>
                            <strong>{n.sender_name}</strong> ({PRAYER_LABELS_AR[n.prayer_key]}): {n.message}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Create or Join Forms */}
        <div className="family-forms-split">
          <div className="family-form-card">
            <h5>إنشاء مجموعة عائلية جديدة</h5>
            <input
              type="text"
              placeholder="اسم المجموعة (مثال: عائلة محمد)"
              value={groupName}
              onChange={e => setGroupName(e.target.value)}
            />
            <input
              type="text"
              placeholder="اسمك الظاهر لأفراد العائلة"
              value={creatorName}
              onChange={e => setCreatorName(e.target.value)}
            />
            <select value={creatorPrivacy} onChange={e => setCreatorPrivacy(e.target.value as FamilyPrivacyLevel)}>
              <option value="summary">مشاركة عدد صلوات اليوم فقط</option>
              <option value="detailed">مشاركة تفاصيل الصلوات اليوم</option>
              <option value="private">خصوصية كاملة</option>
            </select>
            <button type="button" className="prayer-primary-btn" onClick={handleCreateGroup}>
              <Users size={15} />
              إنشاء المجموعة
            </button>
          </div>

          <div className="family-form-card">
            <h5>الانضمام برمز دعوة</h5>
            <input
              type="text"
              placeholder="رمز الدعوة (8 أحرف/أرقام)"
              value={inviteCode}
              onChange={e => setInviteCode(e.target.value.toUpperCase())}
            />
            <input
              type="text"
              placeholder="اسمك الظاهر في المجموعة"
              value={joinDisplayName}
              onChange={e => setJoinDisplayName(e.target.value)}
            />
            <select value={joinPrivacy} onChange={e => setJoinPrivacy(e.target.value as FamilyPrivacyLevel)}>
              <option value="summary">مشاركة عدد صلوات اليوم فقط</option>
              <option value="detailed">مشاركة تفاصيل الصلوات اليوم</option>
              <option value="private">خصوصية كاملة</option>
            </select>
            <label className="prayer-checkbox-row">
              <input type="checkbox" checked={joinConsent} onChange={e => setJoinConsent(e.target.checked)} />
              <span>أوافق صراحةً على الانضمام ومشاركة حالتي وفق مستوى الخصوصية المختار.</span>
            </label>
            <button type="button" className="prayer-primary-btn" onClick={handleJoinGroup}>
              <UserPlus size={15} />
              الانضمام للمجموعة
            </button>
          </div>
        </div>
      </section>

      {/* iOS Native Widget & Background Audio Status Card */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <h4>
            <Smartphone size={16} /> جاهزية تكامل iOS (الصوت بالخلفية والويدجت)
          </h4>
        </div>
        <p className="prayer-honest-note">
          تمت تهيئة إعدادات الصوت في الخلفية (`AVAudioSession` و`UIBackgroundModes: audio`)، وإذن الميكروفون لتسجيل الأذكار،
          وجسر مزامنة مواقيت اليوم إلى ويدجت iOS (`AamalyPrayerWidgetPlugin.swift` و`AamalyPrayerWidget.swift`). لتفعيل
          ويدجت الشاشة الرئيسية وشاشة القفل ومركز التحكم (iOS 18+) على جهازك، أضف الهدف الجاهز في Xcode وفعّل App Group
          (`group.com.aamaly.app`) بحساب مطور Apple الخاص بك.
        </p>
      </section>
    </div>
  );
}
