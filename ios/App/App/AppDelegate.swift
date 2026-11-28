import UIKit
import AVFoundation
import Capacitor
import CryptoKit
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Self.resetStaleOtaCacheIfNativeAssetsChanged()
        Self.configurePlaybackAudioSession()
        return true
    }

    static func configurePlaybackAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetoothA2DP])
            try session.setActive(true)
        } catch {
            // Keep app launch resilient if another audio route temporarily holds the session.
        }
    }

    /// Clears previously downloaded OtaKit bundles whenever a freshly built native
    /// app (e.g. from Mac/Xcode) ships updated embedded web assets, preventing an
    /// older cached Codemagic OTA from overriding the newly installed build.
    static func resetStaleOtaCacheIfNativeAssetsChanged() {
        let shortVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        let buildNumber = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""
        var rawParts = "v=\(shortVersion)|b=\(buildNumber)"

        if let indexUrl = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "public"),
           let htmlData = try? Data(contentsOf: indexUrl) {
            let htmlDigest = SHA256.hash(data: htmlData).map { String(format: "%02x", $0) }.joined()
            rawParts += "|html=\(htmlDigest)"
        }

        if let assetsUrl = Bundle.main.resourceURL?.appendingPathComponent("public/assets", isDirectory: true),
           let assetNames = try? FileManager.default.contentsOfDirectory(atPath: assetsUrl.path) {
            rawParts += "|assets=\(assetNames.sorted().joined(separator: ","))"
        }

        let fingerprint = SHA256.hash(data: Data(rawParts.utf8)).map { String(format: "%02x", $0) }.joined()
        let defaults = UserDefaults.standard
        let key = "aamaly_native_web_fingerprint"
        let previous = defaults.string(forKey: key)

        #if !DEBUG
        guard previous != fingerprint else { return }
        #endif

        let fileManager = FileManager.default
        if let appSupport = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            let stateFile = appSupport.appendingPathComponent("otakit-state.json")
            let bundlesDir = appSupport.appendingPathComponent("otakit_bundles", isDirectory: true)
            let filesDir = appSupport.appendingPathComponent("otakit_files", isDirectory: true)
            try? fileManager.removeItem(at: stateFile)
            try? fileManager.removeItem(at: bundlesDir)
            try? fileManager.removeItem(at: filesDir)
        }

        if let libUrl = fileManager.urls(for: .libraryDirectory, in: .userDomainMask).first {
            let snapshotsDir = libUrl.appendingPathComponent("NoCloud/ionic_built_snapshots", isDirectory: true)
            try? fileManager.removeItem(at: snapshotsDir)
        }

        defaults.removeObject(forKey: "otakit_current_bundle_id")
        defaults.removeObject(forKey: "otakit_fallback_bundle_id")
        defaults.removeObject(forKey: "otakit_staged_bundle_id")
        defaults.removeObject(forKey: "otakit_last_failed_bundle_info")
        defaults.removeObject(forKey: "otakit_last_resolved_runtime_key")
        defaults.removeObject(forKey: "otakit_last_check_timestamp")
        defaults.removeObject(forKey: "otakit_override_channel")
        defaults.removeObject(forKey: "otakit_preview")
        KeyValueStore.standard["serverBasePath"] = nil as String?

        if previous != fingerprint {
            let cacheTypes: Set<String> = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]
            WKWebsiteDataStore.default().removeData(ofTypes: cacheTypes, modifiedSince: .distantPast) {}
            defaults.set(fingerprint, forKey: key)
        }
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
