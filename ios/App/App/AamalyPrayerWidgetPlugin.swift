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

    private let defaultAppGroupSuite = "group.com.aamaly.app"
    private let storageKey = "aamaly_prayer_widget_payload_v1"
    private let storageFileName = "aamaly_prayer_widget_payload_v1.json"
    private let financeStorageKey = "aamaly_finance_widget_payload_v1"
    private let financeStorageFileName = "aamaly_finance_widget_payload_v1.json"

    /// Resolves the active App Group container across both standard Xcode/App Store
    /// builds (`group.com.aamaly.app`) and resigned/AltStore builds where the bundle
    /// identifier carries a team suffix (e.g. `group.com.aamaly.app.<TEAM>`).
    private func resolveAppGroup() -> (suite: String, containerURL: URL?) {
        var candidates: [String] = []
        if let bundleId = Bundle.main.bundleIdentifier, !bundleId.isEmpty {
            let derived = "group.\(bundleId)"
            if !candidates.contains(derived) {
                candidates.append(derived)
            }
        }
        if !candidates.contains(defaultAppGroupSuite) {
            candidates.append(defaultAppGroupSuite)
        }

        let fm = FileManager.default
        for suite in candidates {
            if let url = fm.containerURL(forSecurityApplicationGroupIdentifier: suite) {
                return (suite, url)
            }
        }
        return (defaultAppGroupSuite, nil)
    }

    private func persist(payload: String, defaultsKey: String, fileName: String) -> Bool {
        let resolved = resolveAppGroup()
        var wroteShared = false

        if let containerURL = resolved.containerURL {
            let fileURL = containerURL.appendingPathComponent(fileName)
            if let data = payload.data(using: .utf8) {
                do {
                    try data.write(to: fileURL, options: [.atomic])
                    wroteShared = true
                } catch {
                    // Continue and write UserDefaults fallback below.
                }
            }
        }

        if let groupDefaults = UserDefaults(suiteName: resolved.suite) {
            groupDefaults.set(payload, forKey: defaultsKey)
            groupDefaults.synchronize()
            wroteShared = true
        } else {
            UserDefaults.standard.set(payload, forKey: defaultsKey)
            UserDefaults.standard.synchronize()
        }

        return wroteShared
    }

    @objc func syncSchedule(_ call: CAPPluginCall) {
        guard let payload = call.getString("payload"), !payload.isEmpty else {
            call.resolve(["synced": false])
            return
        }

        let wroteShared = persist(payload: payload, defaultsKey: storageKey, fileName: storageFileName)

        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadTimelines(ofKind: "AamalyPrayerWidget")
            WidgetCenter.shared.reloadAllTimelines()
        }

        call.resolve(["synced": wroteShared])
    }

    @objc func syncFinanceSnapshot(_ call: CAPPluginCall) {
        guard let payload = call.getString("payload"), !payload.isEmpty else {
            call.resolve(["synced": false])
            return
        }

        let wroteShared = persist(payload: payload, defaultsKey: financeStorageKey, fileName: financeStorageFileName)

        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadTimelines(ofKind: "AamalyFinanceWidget")
            WidgetCenter.shared.reloadAllTimelines()
        }

        call.resolve(["synced": wroteShared])
    }
}
