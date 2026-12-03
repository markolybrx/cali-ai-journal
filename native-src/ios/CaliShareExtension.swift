import UIKit
import Social
import UniformTypeIdentifiers

class CaliShareViewController: UIViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let item = extensionContext?.inputItems.first as? NSExtensionItem,
              let provider = item.attachments?.first else {
            extensionContext?.completeRequest(returningItems: nil)
            return
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { data, _ in
                if let text = data as? String, let ud = UserDefaults(suiteName: "group.dev.cali.shared") {
                    ud.set(text, forKey: "cali_shared_incoming_text")
                }
                self.openHostApp()
            }
        } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { data, _ in
                if let url = data as? URL, let ud = UserDefaults(suiteName: "group.dev.cali.shared") {
                    ud.set(url.absoluteString, forKey: "cali_shared_incoming_text")
                }
                self.openHostApp()
            }
        } else {
            openHostApp()
        }
    }

    private func openHostApp() {
        DispatchQueue.main.async {
            if let url = URL(string: "cali://chat") {
                var resp: UIResponder? = self
                while resp != nil {
                    if let app = resp as? UIApplication { app.open(url); break }
                    resp = resp?.next
                }
            }
            self.extensionContext?.completeRequest(returningItems: nil)
        }
    }
}
