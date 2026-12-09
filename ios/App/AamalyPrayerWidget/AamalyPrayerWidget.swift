import WidgetKit
import SwiftUI

// MARK: - Shared App Group Store (Xcode + AltStore / Resigned Builds)

private enum AamalySharedStore {
    static let defaultAppGroup = "group.com.aamaly.app"
    static let prayerDefaultsKey = "aamaly_prayer_widget_payload_v1"
    static let prayerFileName = "aamaly_prayer_widget_payload_v1.json"
    static let financeDefaultsKey = "aamaly_finance_widget_payload_v1"
    static let financeFileName = "aamaly_finance_widget_payload_v1.json"

    static func candidateAppGroups() -> [String] {
        var candidates: [String] = []
        if let bundleId = Bundle.main.bundleIdentifier, !bundleId.isEmpty {
            // Standard widget bundle ID: com.aamaly.app.widget -> group.com.aamaly.app
            // AltStore resigned forms:
            //   com.aamaly.app.TEAMID.widget -> group.com.aamaly.app.TEAMID
            //   com.aamaly.app.widget.TEAMID -> group.com.aamaly.app.TEAMID
            if bundleId.hasSuffix(".widget") {
                let hostId = String(bundleId.dropLast(".widget".count))
                candidates.append("group.\(hostId)")
            } else if bundleId.contains(".widget.") {
                let hostId = bundleId.replacingOccurrences(of: ".widget.", with: ".")
                candidates.append("group.\(hostId)")
            }
            let parts = bundleId.split(separator: ".")
            if parts.count > 1 {
                let trimmed = parts.dropLast().joined(separator: ".")
                let derived = "group.\(trimmed)"
                if !candidates.contains(derived) {
                    candidates.append(derived)
                }
            }
        }
        if !candidates.contains(defaultAppGroup) {
            candidates.append(defaultAppGroup)
        }
        return candidates
    }

    static func load<T: Decodable>(_ type: T.Type, defaultsKey: String, fileName: String) -> T? {
        let fm = FileManager.default
        let decoder = JSONDecoder()

        for suite in candidateAppGroups() {
            if let containerURL = fm.containerURL(forSecurityApplicationGroupIdentifier: suite) {
                let fileURL = containerURL.appendingPathComponent(fileName)
                if let data = try? Data(contentsOf: fileURL),
                   let decoded = try? decoder.decode(T.self, from: data) {
                    return decoded
                }
            }
            if let defaults = UserDefaults(suiteName: suite),
               let raw = defaults.string(forKey: defaultsKey),
               let data = raw.data(using: .utf8),
               let decoded = try? decoder.decode(T.self, from: data) {
                return decoded
            }
        }
        return nil
    }
}

// MARK: - Royal Emerald & Burnished Gold Palette (Matches Prayer Module)

private enum PrayerSanctuaryPalette {
    static let emeraldTop = Color(red: 0.078, green: 0.302, blue: 0.224)     // #144D39
    static let emeraldMid = Color(red: 0.043, green: 0.200, blue: 0.145)     // #0B3325
    static let emeraldDeep = Color(red: 0.027, green: 0.133, blue: 0.098)    // #072219
    static let emeraldGlass = Color(red: 0.027, green: 0.118, blue: 0.086)   // #071E16

    static let goldBright = Color(red: 0.973, green: 0.886, blue: 0.643)     // #F8E2A4
    static let goldMid = Color(red: 0.906, green: 0.784, blue: 0.494)        // #E7C87E
    static let goldDeep = Color(red: 0.710, green: 0.553, blue: 0.243)       // #B58D3E
    static let goldBorder = Color(red: 0.831, green: 0.686, blue: 0.384)     // #D4AF62

    static let champagneTop = Color(red: 0.969, green: 0.929, blue: 0.839)   // #F7EDD6
    static let champagneBottom = Color(red: 0.929, green: 0.878, blue: 0.745)// #EDE0BE
    static let ivoryBg = Color(red: 0.980, green: 0.969, blue: 0.941)        // #FAF7F0
    static let ivoryCard = Color(red: 1.000, green: 0.992, blue: 0.973)      // #FFFDF8
    static let cardBorder = Color(red: 0.894, green: 0.859, blue: 0.780)     // #E4DBC7
    static let ink = Color(red: 0.075, green: 0.192, blue: 0.149)            // #133126
    static let muted = Color(red: 0.431, green: 0.467, blue: 0.427)          // #6E776D

    static var heroGradient: LinearGradient {
        LinearGradient(
            colors: [emeraldTop, emeraldMid, emeraldDeep],
            startPoint: .topTrailing,
            endPoint: .bottomLeading
        )
    }

    static var goldArcGradient: LinearGradient {
        LinearGradient(
            colors: [goldDeep, goldMid, goldBright],
            startPoint: .leading,
            endPoint: .trailing
        )
    }

    static var champagneGradient: LinearGradient {
        LinearGradient(
            colors: [champagneTop, champagneBottom],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }
}

// MARK: - Prayer Widget Models

struct PrayerSlot: Codable, Identifiable {
    let key: String
    let nameAr: String
    let time: String
    let isFardh: Bool
    var id: String { key }
}

struct PrayerWidgetPayload: Codable {
    let updatedAt: String
    let dateKey: String
    let hijriDate: String
    let cityNameAr: String
    let completedCount: Int
    let completedKeys: [String]?
    let qiblaBearing: Int?
    let qiblaCardinal: String?
    let midnight: String?
    let lastThirdStart: String?
    let duhaStart: String?
    let tomorrowFajr: String?
    let prayers: [PrayerSlot]
}

struct ResolvedNextPrayer {
    let slot: PrayerSlot
    let targetDate: Date
    let isTomorrow: Bool
    let dialProgress: Double
    let dayProgress: Double
}

struct AamalyPrayerEntry: TimelineEntry {
    let date: Date
    let payload: PrayerWidgetPayload?
}

// MARK: - Prayer Timeline Provider

struct AamalyPrayerProvider: TimelineProvider {
    private static let samplePayload = PrayerWidgetPayload(
        updatedAt: "",
        dateKey: "",
        hijriDate: "١ رجب ١٤٤٨",
        cityNameAr: "الكويت",
        completedCount: 3,
        completedKeys: ["Fajr", "Dhuhr", "Asr"],
        qiblaBearing: 225,
        qiblaCardinal: "الجنوب الغربي",
        midnight: "23:41",
        lastThirdStart: "01:57",
        duhaStart: "06:46",
        tomorrowFajr: "05:07",
        prayers: [
            PrayerSlot(key: "Fajr", nameAr: "الفجر", time: "05:07", isFardh: true),
            PrayerSlot(key: "Sunrise", nameAr: "الشروق", time: "06:31", isFardh: false),
            PrayerSlot(key: "Dhuhr", nameAr: "الظهر", time: "11:41", isFardh: true),
            PrayerSlot(key: "Asr", nameAr: "العصر", time: "14:31", isFardh: true),
            PrayerSlot(key: "Maghrib", nameAr: "المغرب", time: "16:50", isFardh: true),
            PrayerSlot(key: "Isha", nameAr: "العشاء", time: "18:12", isFardh: true)
        ]
    )

    func placeholder(in context: Context) -> AamalyPrayerEntry {
        AamalyPrayerEntry(date: Date(), payload: Self.samplePayload)
    }

    func getSnapshot(in context: Context, completion: @escaping (AamalyPrayerEntry) -> Void) {
        let loaded = loadPayload()
        let entryPayload = loaded ?? (context.isPreview ? Self.samplePayload : nil)
        completion(AamalyPrayerEntry(date: Date(), payload: entryPayload))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AamalyPrayerEntry>) -> Void) {
        let now = Date()
        let payload = loadPayload()

        guard let payload = payload else {
            let entry = AamalyPrayerEntry(date: now, payload: nil)
            let retry = Calendar.current.date(byAdding: .minute, value: 10, to: now) ?? now.addingTimeInterval(600)
            completion(Timeline(entries: [entry], policy: .after(retry)))
            return
        }

        // Emit timeline entries at now + every upcoming prayer boundary so the active prayer
        // highlights and countdown target switch automatically on the exact minute of Adhan.
        var dates: [Date] = [now]
        let cal = Calendar.current
        for slot in payload.prayers where slot.isFardh {
            if let slotDate = Self.parseTime(slot.time, on: now), slotDate > now {
                dates.append(slotDate.addingTimeInterval(1))
            }
        }
        if let nextQuarter = cal.date(byAdding: .minute, value: 30, to: now) {
            dates.append(nextQuarter)
        }
        if let startOfTomorrow = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: now)) {
            dates.append(startOfTomorrow.addingTimeInterval(5))
        }

        let sortedUnique = Array(Set(dates)).sorted()
        let entries = sortedUnique.map { AamalyPrayerEntry(date: $0, payload: payload) }
        let refreshAt = cal.date(byAdding: .hour, value: 2, to: now) ?? now.addingTimeInterval(7200)
        completion(Timeline(entries: entries, policy: .after(refreshAt)))
    }

    private func loadPayload() -> PrayerWidgetPayload? {
        AamalySharedStore.load(
            PrayerWidgetPayload.self,
            defaultsKey: AamalySharedStore.prayerDefaultsKey,
            fileName: AamalySharedStore.prayerFileName
        )
    }

    static func parseTime(_ hhmm: String, on day: Date) -> Date? {
        let parts = hhmm.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2 else { return nil }
        let cal = Calendar.current
        var comps = cal.dateComponents([.year, .month, .day], from: day)
        comps.hour = parts[0]
        comps.minute = parts[1]
        comps.second = 0
        return cal.date(from: comps)
    }

    static func resolveNextPrayer(_ payload: PrayerWidgetPayload, at now: Date) -> ResolvedNextPrayer? {
        let fardh = payload.prayers.filter { $0.isFardh }
        guard !fardh.isEmpty else { return nil }
        let cal = Calendar.current

        let fajrDate = fardh.first.flatMap { parseTime($0.time, on: now) }
        let ishaDate = fardh.last.flatMap { parseTime($0.time, on: now) }
        let dayProgress: Double = {
            guard let start = fajrDate, let end = ishaDate, end > start else { return 0.35 }
            let raw = now.timeIntervalSince(start) / end.timeIntervalSince(start)
            return min(0.96, max(0.06, raw))
        }()

        for slot in fardh {
            if let target = parseTime(slot.time, on: now), target > now {
                let remain = target.timeIntervalSince(now)
                let dial = min(0.95, max(0.14, 1.0 - min(1.0, remain / (6.0 * 3600.0))))
                return ResolvedNextPrayer(
                    slot: slot,
                    targetDate: target,
                    isTomorrow: false,
                    dialProgress: dial,
                    dayProgress: dayProgress
                )
            }
        }

        // After Isha: point to tomorrow's Fajr
        let firstFardh = fardh[0]
        let tomorrowFajrTime = payload.tomorrowFajr ?? firstFardh.time
        let tomorrowSlot = PrayerSlot(
            key: firstFardh.key,
            nameAr: firstFardh.nameAr,
            time: tomorrowFajrTime,
            isFardh: true
        )
        let tomorrowDay = cal.date(byAdding: .day, value: 1, to: now) ?? now.addingTimeInterval(86400)
        let target = parseTime(tomorrowFajrTime, on: tomorrowDay) ?? now.addingTimeInterval(3600 * 8)
        let remain = max(0, target.timeIntervalSince(now))
        let dial = min(0.95, max(0.14, 1.0 - min(1.0, remain / (8.0 * 3600.0))))
        return ResolvedNextPrayer(
            slot: tomorrowSlot,
            targetDate: target,
            isTomorrow: true,
            dialProgress: dial,
            dayProgress: 0.94
        )
    }
}

// MARK: - Geometric Islamic Mandala Watermark

private struct IslamicMandalaWatermark: View {
    var size: CGFloat = 150

    var body: some View {
        ZStack {
            Circle()
                .stroke(PrayerSanctuaryPalette.goldMid.opacity(0.16), style: StrokeStyle(lineWidth: 0.9, dash: [3, 4]))
                .frame(width: size, height: size)
            Circle()
                .stroke(PrayerSanctuaryPalette.goldMid.opacity(0.18), lineWidth: 1)
                .frame(width: size * 0.80, height: size * 0.80)
            Circle()
                .stroke(PrayerSanctuaryPalette.goldMid.opacity(0.14), lineWidth: 0.8)
                .frame(width: size * 0.56, height: size * 0.56)

            ForEach(0..<12, id: \.self) { index in
                Capsule()
                    .stroke(PrayerSanctuaryPalette.goldMid.opacity(0.15), lineWidth: 0.85)
                    .frame(width: size * 0.14, height: size * 0.42)
                    .offset(y: -size * 0.25)
                    .rotationEffect(.degrees(Double(index) * 30.0))
            }
        }
        .allowsHitTesting(false)
    }
}

// MARK: - Luminous Golden Countdown Ring

private struct GoldenCountdownRing: View {
    let prayerName: String
    let prayerTime: String
    let isTomorrow: Bool
    let targetDate: Date
    let progress: Double
    let diameter: CGFloat
    let compact: Bool

    private let sweepFraction: Double = 260.0 / 360.0
    private let startAngleDeg: Double = 140.0

    var body: some View {
        let activeFraction = sweepFraction * min(0.96, max(0.12, progress))
        let knobAngleRad = (startAngleDeg + 260.0 * min(0.96, max(0.12, progress))) * .pi / 180.0
        let radius = diameter / 2.0 - 5.0
        let knobX = CGFloat(cos(knobAngleRad)) * radius
        let knobY = CGFloat(sin(knobAngleRad)) * radius

        ZStack {
            // Track Arc
            Circle()
                .trim(from: 0, to: CGFloat(sweepFraction))
                .stroke(
                    Color.white.opacity(0.15),
                    style: StrokeStyle(lineWidth: compact ? 5 : 6.5, lineCap: .round)
                )
                .rotationEffect(.degrees(startAngleDeg))

            // Luminous Golden Active Arc
            Circle()
                .trim(from: 0, to: CGFloat(activeFraction))
                .stroke(
                    PrayerSanctuaryPalette.goldArcGradient,
                    style: StrokeStyle(lineWidth: compact ? 5 : 6.5, lineCap: .round)
                )
                .shadow(color: PrayerSanctuaryPalette.goldBright.opacity(0.55), radius: 4, x: 0, y: 0)
                .rotationEffect(.degrees(startAngleDeg))

            // Glowing Golden Pearl Knob
            Circle()
                .fill(PrayerSanctuaryPalette.goldBright)
                .overlay(
                    Circle().stroke(PrayerSanctuaryPalette.goldDeep, lineWidth: 1.5)
                )
                .frame(width: compact ? 8 : 10, height: compact ? 8 : 10)
                .shadow(color: PrayerSanctuaryPalette.goldBright.opacity(0.85), radius: 4, x: 0, y: 0)
                .offset(x: knobX, y: knobY)

            // Center Content
            VStack(spacing: compact ? 2 : 3) {
                Text("صلاة \(prayerName)")
                    .font(.system(size: compact ? 11 : 13, weight: .bold))
                    .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)

                Text("\(isTomorrow ? "غدًا" : "اليوم") · \(prayerTime)")
                    .font(.system(size: compact ? 9 : 10, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(PrayerSanctuaryPalette.goldMid.opacity(0.95))

                Text(targetDate, style: .timer)
                    .font(.system(size: compact ? 11.5 : 13.5, weight: .heavy))
                    .monospacedDigit()
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .padding(.horizontal, compact ? 6 : 8)
                    .padding(.vertical, compact ? 3 : 4)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(PrayerSanctuaryPalette.emeraldGlass.opacity(0.78))
                            .overlay(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.5), lineWidth: 0.9)
                            )
                    )

                if !compact {
                    Text("المتبقي للأذان")
                        .font(.system(size: 8.5, weight: .medium))
                        .foregroundStyle(Color.white.opacity(0.76))
                }
            }
            .padding(.horizontal, 6)
        }
        .frame(width: diameter, height: diameter)
    }
}

// MARK: - Golden Solar Progress Track (Bottom of Hero)

private struct GoldenSolarTrack: View {
    let progress: Double

    var body: some View {
        GeometryReader { geo in
            let clamped = min(0.96, max(0.05, progress))
            let fillWidth = max(12, geo.size.width * CGFloat(clamped))

            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Color.white.opacity(0.14))
                    .overlay(
                        Capsule().stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.32), lineWidth: 0.7)
                    )
                    .frame(height: 5.5)

                Capsule()
                    .fill(PrayerSanctuaryPalette.goldArcGradient)
                    .frame(width: fillWidth, height: 5.5)
                    .shadow(color: PrayerSanctuaryPalette.goldBright.opacity(0.5), radius: 4, x: 0, y: 0)

                HStack {
                    ForEach(0..<6, id: \.self) { _ in
                        Circle()
                            .fill(PrayerSanctuaryPalette.goldBright.opacity(0.5))
                            .frame(width: 3.5, height: 3.5)
                        Spacer(minLength: 0)
                    }
                }
                .padding(.horizontal, 6)

                Circle()
                    .fill(PrayerSanctuaryPalette.goldBright)
                    .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: 1.3))
                    .frame(width: 11, height: 11)
                    .shadow(color: PrayerSanctuaryPalette.goldBright.opacity(0.9), radius: 4, x: 0, y: 0)
                    .offset(x: max(0, fillWidth - 5.5))
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: 12)
        .environment(\.layoutDirection, .leftToRight)
    }
}

// MARK: - Prayer Widget View

struct AamalyPrayerWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: AamalyPrayerEntry

    private func iconName(for key: String) -> String {
        switch key {
        case "Fajr": return "sunrise.fill"
        case "Sunrise": return "sun.horizon.fill"
        case "Dhuhr": return "sun.max.fill"
        case "Asr": return "sun.min.fill"
        case "Maghrib": return "sunset.fill"
        case "Isha": return "moon.stars.fill"
        default: return "sparkles"
        }
    }

    private var isLockScreenFamily: Bool {
        switch family {
        case .accessoryCircular, .accessoryRectangular, .accessoryInline:
            return true
        default:
            return false
        }
    }

    // MARK: Small (2x2)
    private func smallView(payload: PrayerWidgetPayload, resolved: ResolvedNextPrayer) -> some View {
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                Image(systemName: "moon.stars.fill")
                    .font(.system(size: 10.5, weight: .bold))
                    .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                Text(payload.cityNameAr)
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                Spacer(minLength: 2)
                Text("\(payload.completedCount)/5")
                    .font(.system(size: 9.5, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(
                        Capsule().fill(Color.white.opacity(0.12))
                    )
            }

            Spacer(minLength: 0)

            GoldenCountdownRing(
                prayerName: resolved.slot.nameAr,
                prayerTime: resolved.slot.time,
                isTomorrow: resolved.isTomorrow,
                targetDate: resolved.targetDate,
                progress: resolved.dialProgress,
                diameter: 96,
                compact: true
            )

            Spacer(minLength: 0)

            Text(payload.hijriDate)
                .font(.system(size: 9.5, weight: .semibold))
                .foregroundStyle(PrayerSanctuaryPalette.goldMid.opacity(0.95))
                .lineLimit(1)
        }
        .environment(\.layoutDirection, .rightToLeft)
    }

    // MARK: Medium (4x2 — Matches Reference Hero + Today Prayer Strip)
    private func mediumView(payload: PrayerWidgetPayload, resolved: ResolvedNextPrayer) -> some View {
        let fardh = payload.prayers.filter { $0.isFardh }
        let completedSet = Set(payload.completedKeys ?? [])

        return VStack(spacing: 7) {
            HStack(alignment: .center, spacing: 8) {
                // Right side (RTL): Brand + Hijri + City + Next Prayer + Qibla
                VStack(alignment: .leading, spacing: 3.5) {
                    HStack(spacing: 5) {
                        Image(systemName: "moon.stars.fill")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                        Text("الصلاة والعبادات")
                            .font(.system(size: 13.5, weight: .heavy))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                    }

                    HStack(spacing: 4) {
                        Image(systemName: "calendar")
                            .font(.system(size: 9.5))
                            .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                        Text("\(payload.hijriDate) · \(payload.cityNameAr)")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Color.white.opacity(0.86))
                            .lineLimit(1)
                            .minimumScaleFactor(0.75)
                    }

                    HStack(spacing: 5) {
                        Image(systemName: iconName(for: resolved.slot.key))
                            .font(.system(size: 11))
                            .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                        Text("صلاة \(resolved.slot.nameAr) القادمة")
                            .font(.system(size: 11.5, weight: .bold))
                            .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                            .lineLimit(1)
                    }
                    .padding(.top, 1)

                    HStack(spacing: 6) {
                        if let bearing = payload.qiblaBearing {
                            HStack(spacing: 3) {
                                Image(systemName: "safari.fill")
                                    .font(.system(size: 9.5))
                                    .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                                Text("القبلة \(bearing)°")
                                    .font(.system(size: 9.5, weight: .bold))
                                    .monospacedDigit()
                                    .foregroundStyle(Color.white.opacity(0.92))
                            }
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2.5)
                            .background(
                                Capsule()
                                    .fill(PrayerSanctuaryPalette.emeraldGlass.opacity(0.72))
                                    .overlay(
                                        Capsule().stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.42), lineWidth: 0.7)
                                    )
                            )
                        }

                        HStack(spacing: 3) {
                            Image(systemName: "checkmark.seal.fill")
                                .font(.system(size: 9.5))
                                .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                            Text("\(payload.completedCount)/5")
                                .font(.system(size: 9.5, weight: .bold))
                                .monospacedDigit()
                                .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                        }
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2.5)
                        .background(
                            Capsule().fill(Color.white.opacity(0.11))
                        )
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                // Left side (RTL): Golden Circular Countdown Dial
                GoldenCountdownRing(
                    prayerName: resolved.slot.nameAr,
                    prayerTime: resolved.slot.time,
                    isTomorrow: resolved.isTomorrow,
                    targetDate: resolved.targetDate,
                    progress: resolved.dialProgress,
                    diameter: 86,
                    compact: true
                )
            }

            // Bottom Row: 5 Fardh Prayer Cards with Warm Champagne Active Card
            HStack(spacing: 5) {
                ForEach(fardh) { slot in
                    let isNext = slot.key == resolved.slot.key
                    let isDone = completedSet.contains(slot.key)
                    VStack(spacing: 1.5) {
                        HStack(spacing: 2) {
                            Text(slot.nameAr)
                                .font(.system(size: 9.5, weight: .bold))
                                .foregroundStyle(isNext ? PrayerSanctuaryPalette.ink : PrayerSanctuaryPalette.goldBright.opacity(0.92))
                                .lineLimit(1)
                            if isDone && !isNext {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 7.5, weight: .heavy))
                                    .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                            }
                        }
                        Text(slot.time)
                            .font(.system(size: 11, weight: .heavy))
                            .monospacedDigit()
                            .foregroundStyle(isNext ? PrayerSanctuaryPalette.ink : .white)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 4.5)
                    .background(
                        Group {
                            if isNext {
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(PrayerSanctuaryPalette.champagneGradient)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                                            .stroke(PrayerSanctuaryPalette.goldBorder, lineWidth: 1.1)
                                    )
                            } else {
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(Color.white.opacity(isDone ? 0.13 : 0.08))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                                            .stroke(PrayerSanctuaryPalette.goldBorder.opacity(isDone ? 0.36 : 0.22), lineWidth: 0.7)
                                    )
                            }
                        }
                    )
                }
            }
        }
        .environment(\.layoutDirection, .rightToLeft)
    }

    // MARK: Large (4x4 — Exact Full Prayer Sanctuary Replica)
    private func largeView(payload: PrayerWidgetPayload, resolved: ResolvedNextPrayer) -> some View {
        let sixSlots = Array(payload.prayers.prefix(6))
        let completedSet = Set(payload.completedKeys ?? [])
        let columns = [
            GridItem(.flexible(), spacing: 7),
            GridItem(.flexible(), spacing: 7),
            GridItem(.flexible(), spacing: 7)
        ]

        return VStack(spacing: 8) {
                // Top Royal Emerald Hero Card
                ZStack {
                    PrayerSanctuaryPalette.heroGradient
                    IslamicMandalaWatermark(size: 168)
                        .offset(x: -88, y: -22)

                    VStack(spacing: 8) {
                        HStack(alignment: .center, spacing: 10) {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack(spacing: 6) {
                                    Image(systemName: "moon.stars.fill")
                                        .font(.system(size: 13, weight: .bold))
                                        .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                                    Text("الصلاة والعبادات")
                                        .font(.system(size: 15, weight: .heavy))
                                        .foregroundStyle(.white)
                                }

                                HStack(spacing: 4) {
                                    Image(systemName: "calendar")
                                        .font(.system(size: 10))
                                        .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                                    Text("\(payload.hijriDate) · \(payload.cityNameAr)")
                                        .font(.system(size: 10.5, weight: .semibold))
                                        .foregroundStyle(Color.white.opacity(0.86))
                                        .lineLimit(1)
                                }

                                HStack(spacing: 5) {
                                    Image(systemName: iconName(for: resolved.slot.key))
                                        .font(.system(size: 11.5))
                                        .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                                    Text("صلاة \(resolved.slot.nameAr) القادمة")
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                                }

                                if let bearing = payload.qiblaBearing {
                                    HStack(spacing: 5) {
                                        Image(systemName: "safari.fill")
                                            .font(.system(size: 11))
                                            .foregroundStyle(PrayerSanctuaryPalette.goldBright)
                                        Text("القبلة: \(bearing)° \(payload.qiblaCardinal ?? "")")
                                            .font(.system(size: 10, weight: .bold))
                                            .monospacedDigit()
                                            .foregroundStyle(.white.opacity(0.92))
                                            .lineLimit(1)
                                    }
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(
                                        RoundedRectangle(cornerRadius: 9, style: .continuous)
                                            .fill(PrayerSanctuaryPalette.emeraldGlass.opacity(0.65))
                                            .overlay(
                                                RoundedRectangle(cornerRadius: 9, style: .continuous)
                                                    .stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.4), lineWidth: 0.8)
                                            )
                                    )
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)

                            GoldenCountdownRing(
                                prayerName: resolved.slot.nameAr,
                                prayerTime: resolved.slot.time,
                                isTomorrow: resolved.isTomorrow,
                                targetDate: resolved.targetDate,
                                progress: resolved.dialProgress,
                                diameter: 110,
                                compact: false
                            )
                        }

                        GoldenSolarTrack(progress: resolved.dayProgress)
                    }
                    .padding(.horizontal, 13)
                    .padding(.vertical, 11)
                }
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.55), lineWidth: 1.1)
                )

                // Middle: 3x2 Today's Prayer Cards Grid (Horizontal-Split Style)
                LazyVGrid(columns: columns, spacing: 7) {
                    ForEach(sixSlots) { slot in
                        let isNext = slot.isFardh && slot.key == resolved.slot.key
                        let isDone = slot.isFardh && completedSet.contains(slot.key)

                        ZStack(alignment: .topLeading) {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 3) {
                                    Image(systemName: iconName(for: slot.key))
                                        .font(.system(size: 10))
                                        .foregroundStyle(PrayerSanctuaryPalette.goldDeep)
                                    Text(slot.nameAr)
                                        .font(.system(size: 11.5, weight: .heavy))
                                        .foregroundStyle(PrayerSanctuaryPalette.ink)
                                        .lineLimit(1)
                                    Spacer(minLength: 2)
                                    Text(slot.time)
                                        .font(.system(size: 11.5, weight: .heavy))
                                        .monospacedDigit()
                                        .foregroundStyle(PrayerSanctuaryPalette.ink)
                                }
                                Text(isNext ? "جماعة · في الوقت · قضاء" : (isDone ? "أُدّيت ✓" : (slot.isFardh ? "ضمن مواقيت اليوم" : "وقت الشروق")))
                                    .font(.system(size: 8, weight: .semibold))
                                    .foregroundStyle(isNext ? PrayerSanctuaryPalette.goldDeep : (isDone ? PrayerSanctuaryPalette.emeraldTop : PrayerSanctuaryPalette.muted))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.75)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, isNext ? 11 : 9)
                            .padding(.bottom, 7)
                            .padding(.horizontal, 7)
                            .background(
                                Group {
                                    if isNext {
                                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                                            .fill(PrayerSanctuaryPalette.champagneGradient)
                                            .overlay(
                                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                                    .stroke(PrayerSanctuaryPalette.goldBorder, lineWidth: 1.2)
                                            )
                                    } else {
                                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                                            .fill(PrayerSanctuaryPalette.ivoryCard)
                                            .overlay(
                                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                                    .stroke(PrayerSanctuaryPalette.cardBorder, lineWidth: 1)
                                            )
                                    }
                                }
                            )

                            if isNext {
                                Text("الصلاة القادمة")
                                    .font(.system(size: 7.5, weight: .heavy))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 1.5)
                                    .background(
                                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                                            .fill(PrayerSanctuaryPalette.goldDeep)
                                    )
                                    .padding(.leading, 6)
                                    .offset(y: -6)
                            }
                        }
                    }
                }

                // Bottom Ornamental Night & Duha Strip
                HStack(spacing: 5) {
                    Image(systemName: "moon.fill")
                        .font(.system(size: 9.5))
                        .foregroundStyle(PrayerSanctuaryPalette.goldDeep)
                    if let midnight = payload.midnight {
                        Text("منتصف الليل · \(midnight)")
                            .font(.system(size: 9, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(PrayerSanctuaryPalette.ink)
                    }
                    if let lastThird = payload.lastThirdStart {
                        Text("|")
                            .font(.system(size: 9))
                            .foregroundStyle(PrayerSanctuaryPalette.goldBorder)
                        Text("الثلث الأخير · \(lastThird)")
                            .font(.system(size: 9, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(PrayerSanctuaryPalette.ink)
                    }
                    if let duha = payload.duhaStart {
                        Text("|")
                            .font(.system(size: 9))
                            .foregroundStyle(PrayerSanctuaryPalette.goldBorder)
                        Text("الضحى: \(duha)")
                            .font(.system(size: 9, weight: .bold))
                            .monospacedDigit()
                            .foregroundStyle(PrayerSanctuaryPalette.ink)
                    }
                    Spacer(minLength: 0)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(PrayerSanctuaryPalette.ivoryCard)
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .stroke(PrayerSanctuaryPalette.goldBorder.opacity(0.65), lineWidth: 0.9)
                        )
                )
        }
        .environment(\.layoutDirection, .rightToLeft)
    }

    // MARK: Empty State (Royal Emerald & Gold)
    private var emptyStateView: some View {
        VStack(spacing: 6) {
            Image(systemName: "moon.stars.fill")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(PrayerSanctuaryPalette.goldBright)
            Text("الصلاة والعبادات · أعمالي")
                .font(.system(size: 14, weight: .heavy))
                .foregroundStyle(.white)
            Text("افتح التطبيق لتحديث مواقيت الصلاة")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(PrayerSanctuaryPalette.goldMid)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .environment(\.layoutDirection, .rightToLeft)
    }

    @ViewBuilder
    private var widgetBackground: some View {
        if isLockScreenFamily {
            Color.clear
        } else if family == .systemLarge && entry.payload != nil {
            PrayerSanctuaryPalette.ivoryBg
        } else {
            ZStack {
                PrayerSanctuaryPalette.heroGradient
                IslamicMandalaWatermark(size: family == .systemSmall ? 140 : 185)
                    .offset(x: family == .systemSmall ? -44 : -96, y: -24)
            }
        }
    }

    @ViewBuilder
    private var widgetContent: some View {
        if let payload = entry.payload,
           let resolved = AamalyPrayerProvider.resolveNextPrayer(payload, at: entry.date) {
            switch family {
            case .accessoryCircular:
                ZStack {
                    Circle().stroke(lineWidth: 2).opacity(0.25)
                    VStack(spacing: 1) {
                        Text(resolved.slot.nameAr)
                            .font(.system(size: 10, weight: .bold))
                            .lineLimit(1)
                        Text(resolved.slot.time)
                            .font(.system(size: 12, weight: .heavy))
                            .monospacedDigit()
                    }
                }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 4) {
                        Image(systemName: iconName(for: resolved.slot.key))
                            .font(.caption2)
                        Text("صلاة \(resolved.slot.nameAr)")
                            .font(.caption.bold())
                    }
                    HStack(spacing: 4) {
                        Text(resolved.slot.time)
                            .font(.caption2.bold())
                            .monospacedDigit()
                        Text("·")
                            .font(.caption2)
                        Text(resolved.targetDate, style: .timer)
                            .font(.caption2)
                            .monospacedDigit()
                    }
                    Text(payload.cityNameAr)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                .environment(\.layoutDirection, .rightToLeft)
            case .accessoryInline:
                Text("صلاة \(resolved.slot.nameAr) · \(resolved.slot.time)")
            case .systemSmall:
                smallView(payload: payload, resolved: resolved)
            case .systemLarge:
                largeView(payload: payload, resolved: resolved)
            default:
                mediumView(payload: payload, resolved: resolved)
            }
        } else {
            if isLockScreenFamily {
                VStack(spacing: 2) {
                    Text("أعمالي").font(.caption2.bold())
                    Text("مواقيت الصلاة").font(.caption2)
                }
            } else {
                emptyStateView
            }
        }
    }

    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            widgetContent
                .widgetURL(URL(string: "aamaly://prayer"))
                .containerBackground(for: .widget) {
                    widgetBackground
                }
        } else {
            widgetContent
                .padding(isLockScreenFamily ? 0 : 12)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(widgetBackground)
                .widgetURL(URL(string: "aamaly://prayer"))
        }
    }
}

struct AamalyPrayerWidget: Widget {
    let kind = "AamalyPrayerWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: AamalyPrayerProvider()) { entry in
            AamalyPrayerWidgetView(entry: entry)
        }
        .configurationDisplayName("مواقيت الصلاة — أعمالي")
        .description("عرض الصلاة القادمة والعدّ التنازلي ومواقيت اليوم بتصميم أعمالي على الشاشة الرئيسية وشاشة القفل.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - Finance Widget (Preserved & Upgraded to Shared App Group Store)

private let aamalyMint = Color(red: 0.106, green: 0.561, blue: 0.475)
private let aamalyCream = Color(red: 0.980, green: 0.969, blue: 0.941)

struct FinanceWidgetAccount: Codable, Identifiable {
    let currency: String
    let total: Double
    let count: Int
    var id: String { currency }
}
struct FinanceWidgetMonth: Codable, Identifiable {
    let currency: String
    let income: Double
    let expense: Double
    let net: Double
    var id: String { currency }
}
struct FinanceWidgetAmount: Codable, Identifiable {
    let currency: String
    let amount: Double
    var id: String { currency }
}
struct FinanceWidgetCard: Codable, Identifiable {
    let id: String
    let bank: String
    let limit: Double
    let available: Double
    let outstanding: Double
}
struct FinanceWidgetNextInstallment: Codable {
    let title: String
    let date: String
    let amount: Double
    let currency: String
}
struct FinanceWidgetPayload: Codable {
    let updatedAt: String
    let showBalances: Bool
    let accounts: [FinanceWidgetAccount]
    let monthly: [FinanceWidgetMonth]
    let installments: [FinanceWidgetAmount]
    let nextInstallment: FinanceWidgetNextInstallment?
    let cards: [FinanceWidgetCard]
}
struct AamalyFinanceEntry: TimelineEntry {
    let date: Date
    let payload: FinanceWidgetPayload?
}
struct AamalyFinanceProvider: TimelineProvider {
    func placeholder(in context: Context) -> AamalyFinanceEntry { AamalyFinanceEntry(date: Date(), payload: nil) }
    func getSnapshot(in context: Context, completion: @escaping (AamalyFinanceEntry) -> Void) {
        completion(AamalyFinanceEntry(date: Date(), payload: loadPayload()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<AamalyFinanceEntry>) -> Void) {
        let now = Date()
        completion(Timeline(entries: [AamalyFinanceEntry(date: now, payload: loadPayload())], policy: .after(now.addingTimeInterval(1800))))
    }
    private func loadPayload() -> FinanceWidgetPayload? {
        AamalySharedStore.load(
            FinanceWidgetPayload.self,
            defaultsKey: AamalySharedStore.financeDefaultsKey,
            fileName: AamalySharedStore.financeFileName
        )
    }
}
struct AamalyFinanceWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: AamalyFinanceEntry

    private func money(_ value: Double, _ currency: String) -> String {
        let digits = currency == "KWD" ? 3 : 2
        return String(format: "%.*f", digits, value) + " " + currency
    }
    private func heading(_ value: String) -> some View {
        Text(value).font(.caption.bold()).foregroundStyle(aamalyMint)
    }
    private var content: some View {
        Group {
            if let payload = entry.payload {
                if !payload.showBalances {
                    VStack(alignment: .trailing, spacing: 8) {
                        Text("أعمالي").font(.headline).foregroundStyle(aamalyMint)
                        Image(systemName: "eye.slash").font(.title2)
                        Text("الأرصدة مخفية من إعدادات التطبيق").font(.caption).multilineTextAlignment(.trailing)
                    }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
                } else if family == .systemSmall {
                    VStack(alignment: .trailing, spacing: 8) {
                        heading("السيولة المتاحة")
                        if let item = payload.accounts.first {
                            Text(money(item.total, item.currency)).font(.title3.bold()).minimumScaleFactor(0.65).lineLimit(1)
                            Text("\(item.count) حساب بنكي / نقدي").font(.caption2).foregroundStyle(.secondary)
                        } else { Text("لا توجد حسابات").font(.caption) }
                        Divider()
                        heading("أقساط متبقية")
                        if let item = payload.installments.first {
                            Text(money(item.amount, item.currency)).font(.headline).minimumScaleFactor(0.65).lineLimit(1)
                        } else { Text("لا توجد أقساط").font(.caption2) }
                    }
                } else if family == .systemLarge {
                    VStack(alignment: .trailing, spacing: 9) {
                        HStack { Spacer(); Text("أعمالي").font(.headline.bold()).foregroundStyle(aamalyMint); Text("نظرة مالية").font(.caption) }
                        heading("الحسابات والسيولة")
                        ForEach(payload.accounts) { item in
                            HStack { Text(money(item.total, item.currency)).font(.subheadline.bold()); Spacer(); Text(item.currency).font(.caption2) }
                        }
                        Divider()
                        heading("حركة الشهر")
                        ForEach(payload.monthly) { item in
                            VStack(alignment: .trailing, spacing: 3) {
                                Text(item.currency).font(.caption.bold())
                                HStack {
                                    VStack(alignment: .trailing) { Text("دخل").font(.caption2); Text(money(item.income, item.currency)).font(.caption.bold()) }
                                    Spacer()
                                    VStack(alignment: .trailing) { Text("مصروف").font(.caption2); Text(money(item.expense, item.currency)).font(.caption.bold()) }
                                    Spacer()
                                    VStack(alignment: .trailing) { Text("الصافي").font(.caption2); Text(money(item.net, item.currency)).font(.caption.bold()).foregroundStyle(item.net >= 0 ? aamalyMint : .red) }
                                }
                            }
                        }
                        Divider()
                        heading("الأقساط المتبقية")
                        ForEach(payload.installments) { item in
                            HStack { Text(money(item.amount, item.currency)).font(.subheadline.bold()); Spacer(); Text(item.currency).font(.caption2) }
                        }
                        if let next = payload.nextInstallment {
                            Text("القادم: \(next.title) · \(next.date)").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Divider()
                        heading("البطاقات الائتمانية")
                        ForEach(payload.cards) { card in
                            HStack { Text(money(card.available, "KWD")).font(.caption.bold()).foregroundStyle(aamalyMint); Spacer(); Text(card.bank).font(.caption) }
                        }
                    }
                } else {
                    VStack(alignment: .trailing, spacing: 8) {
                        HStack { Spacer(); heading("ملخصك المالي"); Text("أعمالي").font(.caption.bold()).foregroundStyle(aamalyMint) }
                        if let account = payload.accounts.first {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) { Text("السيولة").font(.caption2); Text(money(account.total, account.currency)).font(.headline.bold()).minimumScaleFactor(0.7).lineLimit(1) }
                                Spacer()
                                if let month = payload.monthly.first {
                                    VStack(alignment: .leading, spacing: 2) { Text("صافي الشهر").font(.caption2); Text(money(month.net, month.currency)).font(.headline.bold()).foregroundStyle(month.net >= 0 ? aamalyMint : .red).minimumScaleFactor(0.7).lineLimit(1) }
                                }
                            }
                        }
                        Divider()
                        if let next = payload.nextInstallment {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) { Text(money(next.amount, next.currency)).font(.subheadline.bold()); Text(next.date).font(.caption2).foregroundStyle(.secondary) }
                                Spacer()
                                VStack(alignment: .trailing, spacing: 2) { Text("القسط القادم").font(.caption2).foregroundStyle(.secondary); Text(next.title).font(.caption.bold()).lineLimit(1) }
                            }
                        } else { Text("لا يوجد قسط قادم مسجل").font(.caption) }
                    }
                }
            } else {
                VStack(alignment: .trailing, spacing: 6) {
                    Text("أعمالي").font(.headline).foregroundStyle(aamalyMint)
                    Text("افتح الإدارة المالية لتحديث بيانات الويدجت").font(.caption).multilineTextAlignment(.trailing)
                }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
            }
        }
        .padding(12)
        .foregroundStyle(Color(red: 0.12, green: 0.15, blue: 0.14))
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.colorScheme, .light)
    }
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(for: .widget) { aamalyCream }
        } else {
            content.background(aamalyCream)
        }
    }
}
struct AamalyFinanceWidget: Widget {
    let kind = "AamalyFinanceWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: AamalyFinanceProvider()) { entry in
            AamalyFinanceWidgetView(entry: entry)
        }
        .configurationDisplayName("المالية — أعمالي")
        .description("السيولة والمصروفات والأقساط والبطاقات الائتمانية.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct AamalyPrayerWidgetBundle: WidgetBundle {
    var body: some Widget {
        AamalyPrayerWidget()
        AamalyFinanceWidget()
    }
}
