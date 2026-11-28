import AppKit
import WebKit

/// Answers a page's questions about the companion's macOS permissions (Settings › Companion and the
/// office setup): `companion.permissions.get` and `companion.permissions.request`, answered with
/// `companion.permissions`. After a request it keeps looking for a minute and sends the states again
/// when one changes, since the user grants it in System Settings while Polly waits.
@MainActor
enum PermissionsBridge {
    private static var watch: Task<Void, Never>?

    /// True when the message was one of these.
    static func handle(_ message: BridgeMessage, webView: WKWebView?) -> Bool {
        switch message.type {
        case "companion.permissions.get":
            send(to: webView)
        case "companion.permissions.request":
            guard let kind = message.body["kind"] as? String else { return true }
            Task {
                await Permissions.request(kind)
                send(to: webView)
                watchForChanges(webView)
            }
        default:
            return false
        }
        return true
    }

    static func send(to webView: WKWebView?) {
        guard let webView else { return }
        WebSurfaces.send(["type": "companion.permissions", "state": Permissions.snapshot()], to: webView)
    }

    private static func watchForChanges(_ webView: WKWebView?) {
        watch?.cancel()
        watch = Task { @MainActor [weak webView] in
            var last = Permissions.snapshot()
            for _ in 0..<60 {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                let now = Permissions.snapshot()
                if now != last {
                    last = now
                    send(to: webView)
                }
            }
        }
    }
}
