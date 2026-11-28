import { useEffect, useState } from 'react';
import { Compass, MapPin, Navigation, RefreshCw } from 'lucide-react';
import { calculateDistanceToKaabaKm, calculateQiblaBearing } from '../../domain/prayer/prayer-times-service';

type OrientationEventWithWebkit = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};

type DeviceOrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export type QiblaViewProps = {
  latitude: number;
  longitude: number;
  cityNameAr: string;
  locating: boolean;
  onLocateGps: () => void;
};

export default function QiblaView({
  latitude,
  longitude,
  cityNameAr,
  locating,
  onLocateGps,
}: QiblaViewProps) {
  const qiblaBearing = calculateQiblaBearing(latitude, longitude);
  const distanceKm = calculateDistanceToKaabaKm(latitude, longitude);

  const [heading, setHeading] = useState<number | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [sensorState, setSensorState] = useState<'idle' | 'active' | 'permission_required' | 'unsupported'>('idle');
  const [sensorMessage, setSensorMessage] = useState('');

  const attachListeners = () => {
    const handleOrientation = (rawEvent: Event) => {
      const event = rawEvent as OrientationEventWithWebkit;
      let nextHeading: number | null = null;
      if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
        nextHeading = event.webkitCompassHeading;
        if (typeof event.webkitCompassAccuracy === 'number') {
          setAccuracy(event.webkitCompassAccuracy);
        }
      } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
        nextHeading = (360 - event.alpha) % 360;
      }
      if (nextHeading !== null) {
        setHeading(((nextHeading % 360) + 360) % 360);
        setSensorState('active');
      }
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      setSensorState('unsupported');
      setSensorMessage('هذا المتصفح لا يدعم مستشعر البوصلة المغناطيسية. يمكنك الاعتماد على زاوية القبلة من الشمال الحقيقي.');
      return;
    }

    const ctor = DeviceOrientationEvent as DeviceOrientationCtor;
    if (typeof ctor.requestPermission === 'function') {
      // iOS 13+ requires an explicit user tap to activate compass permission.
      setSensorState('permission_required');
      setSensorMessage('على أجهزة iPhone وiPad اضغط على «تفعيل البوصلة الحية» لمنح إذن مستشعر الاتجاه.');
      return;
    }

    const detach = attachListeners();
    const fallbackTimer = window.setTimeout(() => {
      setHeading(current => {
        if (current === null) {
          setSensorMessage('لم يرسل الجهاز قراءة بوصلة مغناطيسية (غالبًا على سطح المكتب). تُعرض الزاوية الدقيقة من الشمال.');
        }
        return current;
      });
    }, 2200);

    return () => {
      window.clearTimeout(fallbackTimer);
      detach();
    };
  }, []);

  const requestIosCompass = async () => {
    const ctor = DeviceOrientationEvent as DeviceOrientationCtor;
    if (typeof ctor.requestPermission !== 'function') return;
    try {
      const res = await ctor.requestPermission();
      if (res === 'granted') {
        setSensorState('active');
        setSensorMessage('');
        attachListeners();
      } else {
        setSensorMessage('تم رفض إذن مستشعر الاتجاه. يمكنك تفعيله من إعدادات Safari / الجهاز.');
      }
    } catch {
      setSensorMessage('تعذر تفعيل البوصلة الحية على هذا الجهاز.');
    }
  };

  // Relative rotation to point toward the Kaaba from the current phone heading
  const relativeAngle = heading !== null ? ((qiblaBearing - heading) % 360 + 360) % 360 : qiblaBearing;
  const shortestDiff = relativeAngle > 180 ? 360 - relativeAngle : relativeAngle;
  const isAligned = heading !== null && shortestDiff <= 6;
  const needsCalibration = accuracy !== null && accuracy < 0;

  return (
    <div className="prayer-stack">
      <section className="prayer-panel qibla-live-panel">
        <div className="prayer-panel-head">
          <div>
            <h4>اتجاه القبلة</h4>
            <p className="prayer-meta-inline">
              <MapPin size={13} /> {cityNameAr} · المسافة إلى الكعبة المشرفة {distanceKm.toLocaleString('ar-KW')} كم
            </p>
          </div>
          <button type="button" className="prayer-soft-btn" onClick={onLocateGps} disabled={locating}>
            <Navigation size={14} />
            {locating ? 'جارٍ التحديد...' : 'تحديث موقعي'}
          </button>
        </div>

        <div className={`qibla-dial-shell ${isAligned ? 'is-aligned' : ''}`}>
          <div
            className="qibla-dial-ring"
            style={{ transform: `rotate(${heading !== null ? -heading : 0}deg)` }}
            aria-label={`اتجاه القبلة ${qiblaBearing} درجة من الشمال`}
          >
            <span className="qibla-cardinal q-n">ش</span>
            <span className="qibla-cardinal q-e">شر</span>
            <span className="qibla-cardinal q-s">ج</span>
            <span className="qibla-cardinal q-w">غ</span>
          </div>

          <div
            className="qibla-needle"
            style={{ transform: `rotate(${relativeAngle}deg)` }}
          >
            <span className="qibla-needle-tip">🕋</span>
            <span className="qibla-needle-shaft" />
          </div>
        </div>

        <div className="qibla-readout">
          <strong>{qiblaBearing}°</strong>
          <span>
            {isAligned
              ? 'أنت الآن متجه نحو القبلة بدقة'
              : heading !== null
                ? `اتجاه الهاتف ${Math.round(heading)}° · أدر الجهاز ${Math.round(shortestDiff)}° ${relativeAngle <= 180 ? 'يمينًا' : 'يسارًا'}`
                : 'من الشمال الجغرافي مع عقارب الساعة'}
          </span>
        </div>

        {sensorState === 'permission_required' && (
          <button type="button" className="prayer-primary-btn" onClick={requestIosCompass}>
            <Compass size={16} />
            تفعيل البوصلة الحية (iPhone / iPad)
          </button>
        )}

        {needsCalibration && (
          <div className="prayer-warning-box" role="status">
            <RefreshCw size={15} />
            <span>
              تحتاج البوصلة إلى معايرة: حرّك الهاتف في الهواء على شكل رقم (8) وأبعده عن المغناطيس والأغطية المعدنية.
            </span>
          </div>
        )}

        {sensorMessage && <p className="prayer-honest-note">{sensorMessage}</p>}

        <p className="prayer-honest-note">
          تنويه الدقة: تتأثر البوصلة المغناطيسية بالمعادن والأجهزة الإلكترونية القريبة؛ تأكد من وضع الجهاز أفقيًا وبعيدًا عن التداخل المغناطيسي.
        </p>
      </section>
    </div>
  );
}
