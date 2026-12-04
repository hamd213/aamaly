import WidgetKit
import SwiftUI

private let aamalyAppGroup = "group.com.aamaly.app"
private let aamalyWidgetKey = "aamaly_prayer_widget_payload_v1"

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
    let prayers: [PrayerSlot]
}

struct AamalyPrayerEntry: TimelineEntry {
    let date: Date
    let payload: PrayerWidgetPayload?
}

struct AamalyPrayerProvider: TimelineProvider {
    func placeholder(in context: Context) -> AamalyPrayerEntry {
        AamalyPrayerEntry(date: Date(), payload: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (AamalyPrayerEntry) -> Void) {
        completion(AamalyPrayerEntry(date: Date(), payload: loadPayload()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AamalyPrayerEntry>) -> Void) {
        let now = Date()
        let entry = AamalyPrayerEntry(date: now, payload: loadPayload())
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: now) ?? now.addingTimeInterval(900)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }

    private func loadPayload() -> PrayerWidgetPayload? {
        guard let defaults = UserDefaults(suiteName: aamalyAppGroup),
              let raw = defaults.string(forKey: aamalyWidgetKey),
              let data = raw.data(using: .utf8) else {
            return nil
        }
        return try? JSONDecoder().decode(PrayerWidgetPayload.self, from: data)
    }
}

struct AamalyPrayerWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: AamalyPrayerEntry

    private func nextFardh(_ payload: PrayerWidgetPayload) -> PrayerSlot? {
        let cal = Calendar.current
        let now = entry.date
        for slot in payload.prayers where slot.isFardh {
            let parts = slot.time.split(separator: ":").compactMap { Int($0) }
            guard parts.count == 2 else { continue }
            var comps = cal.dateComponents([.year, .month, .day], from: now)
            comps.hour = parts[0]
            comps.minute = parts[1]
            if let target = cal.date(from: comps), target > now {
                return slot
            }
        }
        return payload.prayers.first(where: { $0.isFardh })
    }

    private var widgetContent: some View {
        Group {
            if let payload = entry.payload, let next = nextFardh(payload) {
                switch family {
                case .accessoryCircular:
                    VStack(spacing: 2) {
                        Text(next.nameAr).font(.caption2).bold()
                        Text(next.time).font(.caption2).monospacedDigit()
                    }
                case .accessoryRectangular:
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("الصلاة القادمة: \(next.nameAr)").font(.caption).bold()
                        Text("\(next.time) · \(payload.cityNameAr)").font(.caption2).monospacedDigit()
                    }
                case .systemMedium:
                    VStack(alignment: .trailing, spacing: 6) {
                        HStack {
                            Text(payload.hijriDate).font(.caption2).foregroundStyle(.secondary)
                            Spacer()
                            Text("أعمالي · \(payload.cityNameAr)").font(.caption).bold()
                        }
                        HStack {
                            Text(next.time).font(.title2).bold().monospacedDigit().foregroundStyle(Color(red: 0.03, green: 0.49, blue: 0.41))
                            Spacer()
                            Text("القادمة: \(next.nameAr)").font(.headline)
                        }
                        HStack(spacing: 8) {
                            ForEach(payload.prayers.filter { $0.isFardh }) { slot in
                                VStack(spacing: 2) {
                                    Text(slot.nameAr).font(.caption2)
                                    Text(slot.time).font(.caption2).monospacedDigit().bold()
                                }
                                .frame(maxWidth: .infinity)
                            }
                        }
                    }
                    .environment(\.layoutDirection, .rightToLeft)
                default:
                    VStack(alignment: .trailing, spacing: 6) {
                        Text("الصلاة القادمة").font(.caption2).foregroundStyle(.secondary)
                        Text(next.nameAr).font(.title3).bold()
                        Text(next.time).font(.title2).bold().monospacedDigit().foregroundStyle(Color(red: 0.03, green: 0.49, blue: 0.41))
                        Text(payload.cityNameAr).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    }
                    .environment(\.layoutDirection, .rightToLeft)
                }
            } else {
                VStack(spacing: 4) {
                    Text("أعمالي").font(.headline)
                    Text("افتح قسم الصلاة لتحديث المواقيت").font(.caption2).multilineTextAlignment(.center)
                }
            }
        }
    }

    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            widgetContent
                .padding(10)
                .containerBackground(for: .widget) {
                    Color(uiColor: .systemBackground)
                }
        } else {
            widgetContent
                .padding(10)
                .background(Color(uiColor: .systemBackground))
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
        .description("عرض الصلاة القادمة ومواقيت اليوم مباشرة على الشاشة الرئيسية وشاشة القفل.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}

@main
struct AamalyPrayerWidgetBundle: WidgetBundle {
    var body: some Widget {
        AamalyPrayerWidget()
    }
}
