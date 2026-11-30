import { Download, ShieldCheck, Upload } from 'lucide-react';
import { isSupabaseConfigured } from '../../../lib/supabase';
import { c } from '../constants';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function SettingsSection({ ctx }: { ctx: WorkspaceController }) {
  const {
    cfg,
    rtl,
    text,
    demoCount,
    clearDemo,
    notice,
    exportBackup,
    importBackup,
    cloudReady,
    cloudOffline,
    cloudSyncing,
  } = ctx;
  const Icon = cfg.icon;

  return (
    <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
      <header className="aw-hero">
        <div className="aw-icon">
          <Icon size={25} />
        </div>
        <div className="aw-heading">
          <span className="aw-eyebrow">{text(cfg.eyebrow)}</span>
          <h1>{text(cfg.title)}</h1>
          <p>{text(cfg.description)}</p>
        </div>
      </header>
      {demoCount > 0 && (
        <div className="aw-notice" role="note">
          <strong>{text(c('🧪 بيانات تجريبية', '🧪 DEMO DATA'))}</strong>
          <span>
            {' '}
            —{' '}
            {text(
              c(
                'السجلات التجريبية مميزة ويمكن حذفها دون التأثير على بياناتك الحقيقية.',
                'Demo records are marked and can be removed without affecting your real data.'
              )
            )}
          </span>
          <button type="button" className="aw-secondary" onClick={clearDemo}>
            {text(c('حذف بيانات هذا الموديول التجريبية', 'Remove this module’s demo data'))}
          </button>
        </div>
      )}
      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}
      <div className="aw-settings-grid">
        <article className="aw-panel">
          <h2>{text(c('النسخ الاحتياطي', 'Backup'))}</h2>
          <p>
            {text(
              c(
                'صدّر جميع سجلات الموديولات إلى ملف JSON. احتفظ به في مكان آمن.',
                'Export all module records to a JSON file and keep it somewhere safe.'
              )
            )}
          </p>
          <button className="aw-primary" onClick={exportBackup}>
            <Download size={17} />
            {text(cfg.action)}
          </button>
        </article>
        <article className="aw-panel">
          <h2>{text(c('استعادة البيانات', 'Restore data'))}</h2>
          <p>
            {text(
              c(
                'استعد نسخة سابقة. ستُستبدل البيانات المحلية الحالية بعد تأكيدك.',
                'Restore a previous backup. Current local data is replaced only after confirmation.'
              )
            )}
          </p>
          <label className="aw-secondary aw-file">
            <Upload size={17} />
            {text(c('اختيار ملف JSON', 'Choose JSON file'))}
            <input
              type="file"
              accept="application/json,.json"
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void importBackup(file);
              }}
            />
          </label>
        </article>
      </div>
      <p className="aw-privacy">
        <ShieldCheck size={17} />
        {text(
          !isSupabaseConfigured || localStorage.getItem('aamaly-local-clear-mode') === '1'
            ? c(
                'البيانات محفوظة على هذا الجهاز فقط حالياً. المزامنة السحابية غير مفعّلة؛ احتفظ بنسخة احتياطية قبل مسح البيانات.',
                'Data is currently stored on this device only. Cloud sync is disabled; keep a backup before clearing data.'
              )
            : !cloudReady
              ? c('جارٍ تجهيز المزامنة السحابية الآمنة…', 'Preparing secure cloud sync…')
              : cloudOffline
                ? c(
                    'لا يوجد اتصال بالسحابة حالياً. التغييرات محفوظة محلياً وستتم مزامنتها عند عودة الاتصال.',
                    'Cloud is currently unreachable. Changes are saved locally and will sync when the connection returns.'
                  )
                : cloudSyncing
                  ? c('جارٍ مزامنة بياناتك مع حسابك السحابي…', 'Syncing your data with your cloud account…')
                  : c(
                      'بياناتك تتم مزامنتها تلقائياً مع حسابك السحابي على أجهزتك. احتفظ بنسخة احتياطية مستقلة بشكل دوري.',
                      'Your data syncs automatically with your cloud account across devices. Keep a separate backup regularly.'
                    )
        )}
      </p>
    </section>
  );
}
