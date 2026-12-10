import UIKit
import UniformTypeIdentifiers

final class ShareController: UIViewController {
    private var started = false
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }; started = true
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        Task {
            var values = [String]()
            for p in providers {
                for type in [UTType.url.identifier, UTType.plainText.identifier] where p.hasItemConformingToTypeIdentifier(type) {
                    let value: String? = await withCheckedContinuation { continuation in
                        p.loadItem(forTypeIdentifier:type, options:nil) { item, _ in
                            if let url = item as? URL { continuation.resume(returning:url.absoluteString) }
                            else if let text = item as? String { continuation.resume(returning:text) }
                            else { continuation.resume(returning:nil) }
                        }
                    }
                    if let value, !value.isEmpty, !values.contains(value) { values.append(value) }
                }
            }
            do {
                guard !values.isEmpty, let group = Bundle.main.object(forInfoDictionaryKey:"SnowAppGroup") as? String,
                      let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:group) else { throw CocoaError(.fileWriteNoPermission) }
                let inbox = root.appendingPathComponent("Inbox")
                try FileManager.default.createDirectory(at:inbox,withIntermediateDirectories:true)
                let data = try JSONSerialization.data(withJSONObject:["type":"share","text":values.joined(separator:"\n"),"subject":"","media":[]])
                try data.write(to:inbox.appendingPathComponent(UUID().uuidString + ".json"),options:.atomic)
                let alert = UIAlertController(title:"Saved to SnowFood Radar",message:"Open SnowFood Radar to process the shared link.",preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"Done",style:.default) { _ in self.extensionContext?.completeRequest(returningItems:nil) })
                present(alert,animated:true)
            } catch {
                let alert = UIAlertController(title:"Unable to save",message:"Copy the link and paste it into SnowFood Radar instead.",preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"Close",style:.default) { _ in self.extensionContext?.cancelRequest(withError:error) })
                present(alert,animated:true)
            }
        }
    }
}
