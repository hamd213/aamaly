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


private let aamalyFinanceWidgetKey = "aamaly_finance_widget_payload_v1"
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
        guard let defaults = UserDefaults(suiteName: aamalyAppGroup),
              let raw = defaults.string(forKey: aamalyFinanceWidgetKey),
              let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(FinanceWidgetPayload.self, from: data)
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
