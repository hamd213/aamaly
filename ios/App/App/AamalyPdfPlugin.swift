import Foundation
import Capacitor
import QuickLook

@objc(AamalyPdfPlugin)
public class AamalyPdfPlugin: CAPPlugin, CAPBridgedPlugin, QLPreviewControllerDataSource {
    public let identifier = "AamalyPdfPlugin"
    public let jsName = "AamalyPdf"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openPdf", returnType: CAPPluginReturnPromise)
    ]

    private var previewController: QLPreviewController?
    private var previewFileURL: URL?

    @objc func openPdf(_ call: CAPPluginCall) {
        guard let relativePath = call.getString("path"), !relativePath.isEmpty else {
            call.reject("PDF path is required")
            return
        }

        let components = relativePath.split(separator: "/")
        guard components.count == 2, components[0] == "Aamaly",
              !components.contains("..") else {
            call.reject("Invalid PDF path")
            return
        }

        guard let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            call.reject("Documents folder is unavailable")
            return
        }

        let fileURL = documentsURL
            .appendingPathComponent("Aamaly", isDirectory: true)
            .appendingPathComponent(String(components[1]), isDirectory: false)

        DispatchQueue.main.async {
            guard FileManager.default.fileExists(atPath: fileURL.path) else {
                call.reject("Saved PDF was not found")
                return
            }
            guard let presenter = self.bridge?.viewController else {
                call.reject("Unable to open the PDF preview")
                return
            }

            self.previewFileURL = fileURL
            let preview = QLPreviewController()
            preview.dataSource = self
            self.previewController = preview
            presenter.present(preview, animated: true) {
                call.resolve(["opened": true])
            }
        }
    }

    public func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
        return previewFileURL == nil ? 0 : 1
    }

    public func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        return previewFileURL! as NSURL
    }
}
