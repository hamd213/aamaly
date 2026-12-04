import Foundation
import Capacitor
import WidgetKit

@objc(AamalyPrayerWidgetPlugin)
public class AamalyPrayerWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AamalyPrayerWidgetPlugin"
    public let jsName = "AamalyPrayerWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "syncSchedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncFinanceSnapshot", returnType: CAPPluginReturnPromise)
    ]

    private let appGroupSuite = "group.com.aamaly.app"
    private let storageKey = "aamaly_prayer_widget_payload_v1"
    private let financeStorageKey = "aamaly_finance_widget_payload_v1"

    @objc func syncSchedule(_ call: CAPPluginCall) {
        guard let payload = call.getString("payload"), !payload.isEmpty else {
            call.resolve(["synced": false])
            return
        }

        let defaults = UserDefaults(suiteName: appGroupSuite) ?? UserDefaults.standard
        defaults.set(payload, forKey: storageKey)
        defaults.synchronize()

        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadAllTimelines()
        }

        call.resolve(["synced": true])
    }

    @objc func syncFinanceSnapshot(_ call: CAPPluginCall) {
        guard let payload = call.getString("payload"), !payload.isEmpty else {
            call.resolve(["synced": false])
            return
        }
        let defaults = UserDefaults(suiteName: appGroupSuite) ?? UserDefaults.standard
        defaults.set(payload, forKey: financeStorageKey)
        defaults.synchronize()
        if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
        call.resolve(["synced": true])
    }
}
