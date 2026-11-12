import AppKit
import Observation
import WebKit

/// Owns the on-screen companion overlay (`web/src/overlay`).
/// Screen understanding (ScreenCaptureKit) and Gemini Live voice will plug in here.
@MainActor
@Observable
final class CompanionController {
    private(set) var isOverlayVisible = false

    @ObservationIgnored private var panel: OverlayPanel?
    @ObservationIgnored private var webView: WKWebView?

    func showOverlay() {
        guard panel == nil, let screen = NSScreen.main else { return }
        let panel = OverlayPanel(screen: screen)
        let webView = WebSurfaces.makeWebView(page: "overlay", transparent: true) { _ in }
        webView.frame = CGRect(origin: .zero, size: screen.frame.size)
        webView.autoresizingMask = [.width, .height]
        panel.contentView = webView
        panel.orderFrontRegardless()
        self.panel = panel
        self.webView = webView
        isOverlayVisible = true
    }

    func hideOverlay() {
        panel?.close()
        panel = nil
        webView = nil
        isOverlayVisible = false
    }

    func showCard(title: String, body: String) {
        guard let webView else { return }
        WebSurfaces.send(["type": "overlay.showCard", "title": title, "body": body], to: webView)
    }
}
