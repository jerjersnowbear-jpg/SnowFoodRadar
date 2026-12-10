import SwiftUI
import WebKit
import CoreLocation
import UniformTypeIdentifiers

@main struct SnowFoodApp: App {
    var body: some Scene { WindowGroup { RadarView().ignoresSafeArea(.container) } }
}

struct RadarView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> RadarController { RadarController() }
    func updateUIViewController(_ controller: RadarController, context: Context) {}
}

final class Assets: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app",
              let root = Bundle.main.resourceURL?.appendingPathComponent("www") else { task.didFailWithError(URLError(.badURL)); return }
        let file = root.appendingPathComponent(url.path == "/" ? "index.html" : String(url.path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/"), let data = try? Data(contentsOf: file) else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        let types = ["html":"text/html","js":"text/javascript","css":"text/css","json":"application/json","geojson":"application/geo+json","woff2":"font/woff2","png":"image/png","svg":"image/svg+xml"]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type":types[file.pathExtension] ?? "application/octet-stream","Content-Length":String(data.count),"Access-Control-Allow-Origin":"*"])!
        task.didReceive(response); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class RadarController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, CLLocationManagerDelegate {
    private var web: WKWebView!
    private let location = CLLocationManager()
    private var locationIDs = Set<Int>()
    private var ready = false
    private var delivering = Set<String>()
    private let assets = Assets()
    private var database: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("snowfood.json") }
    private var inbox: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "SnowAppGroup") as? String else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("Inbox")
    }
    private func json(_ value: Any) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]), let s = String(data:d, encoding:.utf8) else { return "null" }
        return s
    }
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(assets, forURLScheme: "snow")
        config.userContentController.add(self, name: "snow")
        let db = (try? String(contentsOf: database, encoding: .utf8)) ?? ""
        let adapter = (try? String(contentsOf: Bundle.main.url(forResource:"Adapter", withExtension:"js")!, encoding:.utf8)) ?? ""
        config.userContentController.addUserScript(WKUserScript(source:"window.__snowInitialDB = " + json(db) + ";\n" + adapter, injectionTime:.atDocumentStart, forMainFrameOnly:true))
        web = WKWebView(frame:.zero, configuration:config)
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        view = web
        location.delegate = self
        NotificationCenter.default.addObserver(self, selector:#selector(resume), name:UIApplication.didBecomeActiveNotification, object:nil)
        NotificationCenter.default.addObserver(self, selector:#selector(pause), name:UIApplication.willResignActiveNotification, object:nil)
        web.load(URLRequest(url: URL(string:"snow://app/index.html")!))
    }
    @objc private func resume() { guard ready else { return }; web.evaluateJavaScript("window.SnowApp?.onResume()"); drain() }
    @objc private func pause() { if ready { web.evaluateJavaScript("window.SnowApp?.onPause()") } }
    private func drain() {
        guard ready, let inbox, let files = try? FileManager.default.contentsOfDirectory(at:inbox, includingPropertiesForKeys:nil) else { return }
        for file in files where file.pathExtension == "json" && !delivering.contains(file.lastPathComponent) {
            guard let d = try? Data(contentsOf:file), let obj = try? JSONSerialization.jsonObject(with:d) as? [String:Any] else { continue }
            delivering.insert(file.lastPathComponent)
            let key = json(file.lastPathComponent)
            web.evaluateJavaScript("Promise.resolve(window.SnowApp.onNative(" + json(obj) + ")).then(()=>{window.SnowApp.onPause();window.webkit.messageHandlers.snow.postMessage({method:'ack',args:[" + key + "]});}).catch(()=>window.webkit.messageHandlers.snow.postMessage({method:'retry',args:[" + key + "]}));void 0") { [weak self] _, error in
                if error != nil { self?.delivering.remove(file.lastPathComponent) }
            }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        if navigationAction.request.url?.scheme == "snow", navigationAction.request.url?.host == "app" { decisionHandler(.allow) }
        else { decisionHandler(.cancel); if navigationAction.navigationType == .linkActivated, let u = navigationAction.request.url, ["https","http"].contains(u.scheme ?? "") { UIApplication.shared.open(u) } }
    }
    private func reply(_ id: Int?, _ data: [String:Any]) {
        guard let id else { return }
        DispatchQueue.main.async { self.web.evaluateJavaScript("window.__snowResolve(" + String(id) + "," + self.json(data) + ")") }
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == "snow", message.frameInfo.request.url?.host == "app",
              let msg = message.body as? [String:Any], let method = msg["method"] as? String else { return }
        let args = msg["args"] as? [Any] ?? []
        let id = msg["id"] as? Int
        let first = args.first as? String ?? ""
        switch method {
        case "ready": ready = true; drain()
        case "ack","retry":
            guard first == (first as NSString).lastPathComponent, delivering.remove(first) != nil else { return }
            if method == "ack", let inbox { try? FileManager.default.removeItem(at:inbox.appendingPathComponent(first)) }
        case "saveData":
            do {
                try FileManager.default.createDirectory(at:database.deletingLastPathComponent(), withIntermediateDirectories:true)
                try Data(first.utf8).write(to:database, options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
            } catch { NSLog("SnowFood Radar local save failed: %@", error.localizedDescription) }
        case "http":
            guard let data = first.data(using:.utf8), let req = try? JSONSerialization.jsonObject(with:data) as? [String:Any], let s = req["url"] as? String, let u = URL(string:s), u.scheme == "https" else { reply(id,["ok":false,"error":"Only HTTPS network requests are supported on iOS"]); return }
            var r = URLRequest(url:u,timeoutInterval:20)
            r.httpMethod = req["method"] as? String ?? "GET"
            for (k,v) in req["headers"] as? [String:String] ?? [:] { r.setValue(v,forHTTPHeaderField:k) }
            if let body = req["body"] as? String { r.httpBody = Data(body.utf8) }
            URLSession.shared.dataTask(with:r) { d, response, error in
                guard let d, let http = response as? HTTPURLResponse else { self.reply(id,["ok":false,"status":0,"error":error?.localizedDescription ?? "Network failure","url":s]); return }
                let body = req["as"] as? String == "base64" ? d.base64EncodedString() : String(decoding:d,as:UTF8.self)
                self.reply(id,["ok":(200..<300).contains(http.statusCode),"status":http.statusCode,"url":http.url?.absoluteString ?? s,"contentType":http.value(forHTTPHeaderField:"Content-Type") ?? "","body":body])
            }.resume()
        case "getLocation":
            guard let id else { return }
            let opts = (try? JSONSerialization.jsonObject(with:Data(first.utf8))) as? [String:Any] ?? [:]
            if location.authorizationStatus == .notDetermined && opts["prompt"] as? Bool != true { reply(id,["ok":false,"error":"permission"]); return }
            if location.authorizationStatus == .denied || location.authorizationStatus == .restricted { reply(id,["ok":false,"error":"permission"]); return }
            locationIDs.insert(id)
            if location.authorizationStatus == .notDetermined { location.requestWhenInUseAuthorization() } else { location.requestLocation() }
            DispatchQueue.main.asyncAfter(deadline:.now()+20) { if self.locationIDs.remove(id) != nil { self.reply(id,["ok":false,"error":"Location timed out"]) } }
        case "openExternal":
            if let u = URL(string:first), ["https","http","maps"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
        case "shareText":
            showShare([first]); reply(id,["ok":true])
        case "saveFile":
            guard args.count >= 3, let content = args[2] as? String else { reply(id,["ok":false]); return }
            let name = (first as NSString).lastPathComponent
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            do { try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true); let file = dir.appendingPathComponent(name); try Data(content.utf8).write(to:file); showShare([file]); reply(id,["ok":true]) }
            catch { reply(id,["ok":false,"error":error.localizedDescription]) }
        case "haptic": UIImpactFeedbackGenerator(style:.light).impactOccurred()
        case "alertsStatus": reply(id,["ok":true,"enabled":false])
        case "clearSignins": reply(id,["ok":true])
        default: reply(id,["ok":false,"error":"Not yet implemented in iOS beta: " + method])
        }
    }
    private func showShare(_ items:[Any]) {
        guard presentedViewController == nil else { return }
        let share = UIActivityViewController(activityItems:items,applicationActivities:nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x:view.bounds.midX,y:view.bounds.midY,width:1,height:1)
        present(share,animated:true)
    }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard !locationIDs.isEmpty else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways,.authorizedWhenInUse: manager.requestLocation()
        case .denied,.restricted: finishLocation(["ok":false,"error":"permission"])
        default: break
        }
    }
    private func finishLocation(_ data:[String:Any]) { let ids = locationIDs; locationIDs.removeAll(); for id in ids { reply(id,data) } }
    func locationManager(_ manager: CLLocationManager,didUpdateLocations locations:[CLLocation]) {
        guard let l = locations.last else { finishLocation(["ok":false,"error":"No location"]); return }
        finishLocation(["ok":true,"lat":l.coordinate.latitude,"lng":l.coordinate.longitude,"accuracy":l.horizontalAccuracy])
    }
    func locationManager(_ manager: CLLocationManager,didFailWithError error:Error) { finishLocation(["ok":false,"error":error.localizedDescription]) }
}
