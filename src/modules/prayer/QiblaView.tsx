import { useEffect, useRef, useState } from 'react';
import { Compass, MapPin, Navigation, RefreshCw } from 'lucide-react';
import { calculateDistanceToKaabaKm, calculateQiblaBearing } from '../../domain/prayer/prayer-times-service';
import { getArabicCardinalDirection } from '../../domain/prayer/prayer-insights';

type OrientationEventWithWebkit = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};

type DeviceOrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

const COMPASS_TICKS = Array.from({ length: 24 }, (_, idx) => idx * 15);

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
  const cardinalAr = getArabicCardinalDirection(qiblaBearing);

  const [heading, setHeading] = useState<number | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [sensorState, setSensorState] = useState<'idle' | 'active' | 'permission_required' | 'unsupported'>('idle');
  const [sensorMessage, setSensorMessage] = useState('');
  const wasAlignedRef = useRef(false);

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
      setSensorMessage('هذا المتصفح لا يدعم مستشعر البوصلة المغناطيسية. تُعرض زاوية القبلة الدقيقة من الشمال الجغرافي.');
      return;
    }

    const ctor = DeviceOrientationEvent as DeviceOrientationCtor;
    if (typeof ctor.requestPermission === 'function') {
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
  const isAligned = heading !== null && shortestDiff <= 5;
  const needsCalibration = accuracy !== null && accuracy < 0;

  useEffect(() => {
    if (isAligned && !wasAlignedRef.current) {
      if (typeof navigator !== 'undefined') navigator.vibrate?.(22);
    }
    wasAlignedRef.current = isAligned;
  }, [isAligned]);

  const guidanceText = isAligned
    ? 'أنت الآن متجه نحو القبلة بدقة'
    : heading !== null
      ? `اتجاه الهاتف ${Math.round(heading)}° · أدر الجهاز ${Math.round(shortestDiff)}° ${relativeAngle <= 180 ? 'يمينًا' : 'يسارًا'}`
      : `${qiblaBearing}° نحو ${cardinalAr} من الشمال الجغرافي`;

  return (
    <div className="prayer-stack">
      <section className="ps-emerald-card">
        <svg className="ps-hero-mandala" viewBox="0 0 240 240" fill="none" aria-hidden="true">
          <circle cx="120" cy="120" r="108" stroke="currentColor" strokeWidth="1" strokeDasharray="3 4" />
          <circle cx="120" cy="120" r="86" stroke="currentColor" strokeWidth="1.2" />
          {Array.from({ length: 12 }, (_, idx) => (
            <path
              key={idx}
              transform={`rotate(${idx * 30} 120 120)`}
              d="M120 16 C131 38 134 56 120 72 C106 56 109 38 120 16 Z"
              stroke="currentColor"
              strokeWidth="1.1"
            />
          ))}
        </svg>

        <div className="ps-head" style={{ position: 'relative', zIndex: 1 }}>
          <div>
            <h3>بوصلة اتجاه القبلة</h3>
            <p className="prayer-meta-inline">
              <MapPin size={13} /> {cityNameAr} · {cardinalAr} ({qiblaBearing}°)
            </p>
          </div>
          <button type="button" className="ps-hero-glass-btn" onClick={onLocateGps} disabled={locating}>
            <Navigation size={14} />
            <span>{locating ? 'جارٍ التحديد...' : 'تحديث موقعي'}</span>
          </button>
        </div>

        <div className="ps-qibla-grid">
          {/* Precision Architectural Compass Dial */}
          <div className="ps-compass-stage">
            <div className={`ps-compass-dial ${isAligned ? 'is-aligned' : ''}`}>
              <div
                className="ps-compass-ring"
                style={{ transform: `rotate(${heading !== null ? -heading : 0}deg)` }}
                aria-label={`اتجاه القبلة ${qiblaBearing} درجة نحو ${cardinalAr}`}
              >
                <svg width="100%" height="100%" viewBox="0 0 240 240" aria-hidden="true">
                  {COMPASS_TICKS.map(deg => {
                    const isMajor = deg % 90 === 0;
                    const isMedium = deg % 30 === 0;
                    const len = isMajor ? 12 : isMedium ? 8 : 5;
                    return (
                      <line
                        key={deg}
                        x1="120"
                        y1="24"
                        x2="120"
                        y2={24 + len}
                        stroke={isMajor ? '#f3d485' : 'rgba(224, 191, 118, 0.45)'}
                        strokeWidth={isMajor ? 2.2 : isMedium ? 1.5 : 1}
                        transform={`rotate(${deg} 120 120)`}
                      />
                    );
                  })}
                </svg>
                <span className="ps-compass-cardinal q-n">ش</span>
                <span className="ps-compass-cardinal q-e">شر</span>
                <span className="ps-compass-cardinal q-s">ج</span>
                <span className="ps-compass-cardinal q-w">غ</span>
              </div>

              <div
                className="ps-compass-pointer"
                style={{ transform: `rotate(${relativeAngle}deg)` }}
              >
                <span className="ps-compass-kaaba" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="#141c19" stroke="#e4c58a" strokeWidth="1.2" />
                    <line x1="2.5" y1="6" x2="13.5" y2="6" stroke="#e4c58a" strokeWidth="1.6" />
                  </svg>
                </span>
                <span className="ps-compass-shaft" />
              </div>
            </div>

            <div className="prayer-stack-sm">
              <strong style={{ fontSize: 15, color: isAligned ? '#f8e2a4' : '#ffffff' }}>
                {guidanceText}
              </strong>
              {sensorState === 'permission_required' && (
                <button type="button" className="ps-hero-glass-btn" onClick={requestIosCompass}>
                  <Compass size={16} />
                  <span>تفعيل البوصلة الحية (iPhone / iPad)</span>
                </button>
              )}
            </div>
          </div>

          {/* Precision Metrics Panel */}
          <div className="ps-qibla-metrics">
            <div className="ps-qibla-stat">
              <span>زاوية القبلة من الشمال الحقيقي</span>
              <strong>{qiblaBearing}° · {cardinalAr}</strong>
            </div>

            <div className="ps-qibla-stat">
              <span>المسافة إلى الكعبة المشرفة</span>
              <strong>{distanceKm.toLocaleString('ar-KW')} كم</strong>
            </div>

            <div className="ps-qibla-stat">
              <span>إحداثيات موقعك الحالي</span>
              <strong style={{ direction: 'ltr', textAlign: 'end', fontSize: 16 }}>
                {latitude.toFixed(4)}°, {longitude.toFixed(4)}°
              </strong>
            </div>

            {needsCalibration && (
              <div className="ps-iqama-live" role="status">
                <RefreshCw size={15} />
                <span>
                  تحتاج البوصلة إلى معايرة: حرّك الهاتف في الهواء على شكل رقم (8) وأبعده عن المعادن والمغناطيس.
                </span>
              </div>
            )}

            {sensorMessage && (
              <p style={{ margin: 0, fontSize: 12, color: '#e6cb8e', lineHeight: 1.7 }}>{sensorMessage}</p>
            )}

            <p style={{ margin: 0, fontSize: 12, color: 'rgba(242, 236, 222, 0.75)', lineHeight: 1.7 }}>
              تنويه الدقة: ضع الجهاز أفقيًا وبعيدًا عن الأغطية المغناطيسية والأجهزة الإلكترونية للحصول على أدق قراءة ممكنة.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
