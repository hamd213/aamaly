# تفعيل ويدجت مواقيت الصلاة على iOS (Xcode)

تم تجهيز ملفات الربط والويدجت بالفعل داخل المشروع:
- جسر Capacitor الأصلي: `ios/App/App/AamalyPrayerWidgetPlugin.swift`
- كود الويدجت (الشاشة الرئيسية وشاشة القفل): `ios/App/AamalyPrayerWidget/AamalyPrayerWidget.swift`
- إعداد الصوت بالخلفية وإذن الميكروفون: مضافان تلقائيًا في `ios/App/App/Info.plist` و`AppDelegate.swift`.

## خطوات التفعيل لمرة واحدة في Xcode (بحساب Apple Developer الخاص بك)
1. افتح المشروع في Xcode: `ios/App/App.xcodeproj`.
2. أضف ملف `AamalyPrayerWidgetPlugin.swift` إلى هدف التطبيق الرئيسي (`App`) وفعّل `App Groups` بالمجموعة: `group.com.aamaly.app`.
3. من قائمة **File → New → Target → Widget Extension** أنشئ هدفًا باسم `AamalyPrayerWidget`، واستبدل ملفه بـ `ios/App/AamalyPrayerWidget/AamalyPrayerWidget.swift`.
4. فعّل نفس الـ App Group (`group.com.aamaly.app`) لهدف `AamalyPrayerWidget`.
5. (اختياري لـ iOS 18+): يمكنك إضافة `ControlWidget` لمركز التحكم داخل نفس حزمة الويدجت عند رفع الحد الأدنى لهدف الويدجت إلى iOS 18.
6. (اختياري لصوت الأذان المخصص في الإشعارات): أضف ملفي `adhan_makkah.caf` و`adhan_madinah.caf` (بمدة ≤ 30 ثانية لكل ملف) داخل حزمة `App` ليتم تشغيلهما تلقائيًا عند اختيار صوت الأذان.
