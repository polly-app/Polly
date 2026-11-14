import SwiftUI
import WebKit

/// A message posted from a web surface via `window.webkit.messageHandlers.polly`.
struct BridgeMessage {
    let type: String
    let body: [String: Any]
}

/// How a web surface's first load went.
enum WebLoadState {
    case loaded, failed
}

/// Creates WKWebViews for the TypeScript surfaces in `web/` and wires up the JS bridge.
///
/// Debug: loads from the Vite dev server (POLLY_WEB_DEV_URL) and falls back to the bundle if
/// the dev server isn't running. Release: always loads the bundle via `polly://app/`.
@MainActor
enum WebSurfaces {
    static func makeWebView(page: String, transparent: Bool = false,
                            onLoadState: @escaping @MainActor (WebLoadState) -> Void = { _ in },
                            onMessage: @escaping @MainActor (BridgeMessage) -> Void) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(PollySchemeHandler(), forURLScheme: PollySchemeHandler.scheme)
        let coordinator = Coordinator(page: page, onMessage: onMessage, onLoadState: onLoadState)
        config.userContentController.add(coordinator, name: "polly")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = coordinator
        #if DEBUG
        webView.isInspectable = true
        #endif
        if transparent {
            // No public API for a fully transparent WKWebView on macOS.
            webView.setValue(false, forKey: "drawsBackground")
        }
        // Keep the coordinator alive as long as the web view.
        objc_setAssociatedObject(webView, &Coordinator.key, coordinator, .OBJC_ASSOCIATION_RETAIN)

        webView.load(URLRequest(url: devURL(page) ?? bundledURL(page)))
        return webView
    }

    /// Sends a message into the page (`window.polly.receive`).
    static func send(_ message: [String: Any], to webView: WKWebView) {
        guard let data = try? JSONSerialization.data(withJSONObject: message),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.polly && window.polly.receive(\(json))")
    }

    static func bundledURL(_ page: String) -> URL {
        URL(string: "\(PollySchemeHandler.scheme)://app/\(page).html")!
    }

    static func devURL(_ page: String) -> URL? {
        #if DEBUG
        guard let base = ProcessInfo.processInfo.environment["POLLY_WEB_DEV_URL"], !base.isEmpty else { return nil }
        return URL(string: "\(base)/\(page).html")
        #else
        return nil
        #endif
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        nonisolated(unsafe) static var key: UInt8 = 0

        let page: String
        let onMessage: @MainActor (BridgeMessage) -> Void
        let onLoadState: @MainActor (WebLoadState) -> Void
        private var fellBack = false

        init(page: String, onMessage: @escaping @MainActor (BridgeMessage) -> Void,
             onLoadState: @escaping @MainActor (WebLoadState) -> Void) {
            self.page = page
            self.onMessage = onMessage
            self.onLoadState = onLoadState
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            onLoadState(.loaded)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
            onLoadState(.failed)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            onMessage(BridgeMessage(type: type, body: body))
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
            // Dev server not running: use the bundled build instead.
            guard !fellBack, webView.url?.scheme != PollySchemeHandler.scheme else {
                onLoadState(.failed)
                return
            }
            fellBack = true
            webView.load(URLRequest(url: WebSurfaces.bundledURL(page)))
        }
    }
}

/// SwiftUI wrapper for embedding a web surface in a window.
struct WebSurfaceView: NSViewRepresentable {
    let page: String
    var onMessage: @MainActor (BridgeMessage) -> Void = { _ in }
    var onLoadState: @MainActor (WebLoadState) -> Void = { _ in }
    /// Called once with the created web view, so the owner can send messages to it.
    var onCreate: @MainActor (WKWebView) -> Void = { _ in }

    func makeNSView(context: Context) -> WKWebView {
        let webView = WebSurfaces.makeWebView(page: page, onLoadState: onLoadState, onMessage: onMessage)
        onCreate(webView)
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
