import AppKit
import Observation
import PollyCompanionCore
import WebKit

/// Owns the on-screen companion overlay (`web/src/overlay`).
///
/// The panel is the size of the notch while idle and grows to the whole display while the page has
/// something to show (`companion.setOpen`). It is click-through except inside the rectangles the
/// page reports (`overlay.hitRects`). It follows the display of the focused window.
@MainActor
@Observable
final class CompanionController {
    private(set) var isOverlayVisible = false

    /// The companion's settings: the one place that turns it on and off (`CompanionSettings`).
    @ObservationIgnored let settings = CompanionSettings()

    init() {
        settings.controller = self
    }

    /// Set by `AppState`. The overlay page asks where the backend is (`office.backendRequest`).
    @ObservationIgnored var backend: BackendProcess?

    @ObservationIgnored private var panel: OverlayPanel?
    @ObservationIgnored private var webView: WKWebView?
    @ObservationIgnored private var screen: NSScreen?
    @ObservationIgnored private var open = false
    @ObservationIgnored private var observers: [any NSObjectProtocol] = []
    @ObservationIgnored private let features = CompanionFeatures.all()

    func showOverlay() {
        guard panel == nil, let screen = NSScreen.focused ?? NSScreen.main else { return }
        let panel = OverlayPanel(screen: screen)
        panel.hitRectMode = true
        let webView = WebSurfaces.makeWebView(page: "overlay", transparent: true) { [weak self] message in
            self?.handle(message)
        }
        webView.frame = CGRect(origin: .zero, size: screen.frame.size)
        webView.autoresizingMask = [.width, .height]
        panel.contentView = webView
        self.panel = panel
        self.webView = webView
        self.screen = screen
        open = false
        layout()
        panel.orderFrontRegardless()
        isOverlayVisible = true
        followFocus()
        let context = featureContext()
        features.forEach { $0.start(context: context) }
        // M10: the bridge reads the deny list and "Let Polly use my Mac" from the settings itself.
        for case let bridge as NativeBridge in features {
            bridge.denyApps = { [weak self] in self?.settings.wire.denyApps ?? [] }
            bridge.computerUse = { [weak self] in self?.settings.wire.computerUse ?? false }
        }
        applyHotkey(settings.hotkeyConfig)
    }

    /// M4: the hands-free choice and the second hotkey, from the settings.
    func applyHotkey(_ config: HotkeyConfig) {
        for case let feature as HotkeyFeature in features { feature.apply(config: config) }
    }

    /// "Let Polly use my Mac" turns on only here (review-3, finding 18): the user confirms in a
    /// native alert, then the app tells the backend over its own socket (the HTTP route answers
    /// 403 for `computerUse: true`). The request comes from `messageHandlers.polly` only. Returns
    /// whether the setting is on afterwards.
    func enableComputerUse() async -> Bool {
        let alert = NSAlert()
        alert.messageText = "Let Polly use your Mac?"
        alert.informativeText = "Polly will still ask before each new app and before anything it cannot undo."
        alert.addButton(withTitle: "Allow")
        alert.addButton(withTitle: "Don't allow")
        guard alert.runModal() == .alertFirstButtonReturn else { return false }
        var sent = false
        for case let bridge as NativeBridge in features {
            bridge.sendFrame(["type": "set-computer-use", "on": true])
            sent = true
        }
        guard sent else { return false }  // the companion is off: no socket, nothing to turn on
        try? await Task.sleep(for: .milliseconds(400))
        await settings.refresh()
        return settings.wire.computerUse
    }

    func hideOverlay() {
        features.forEach { $0.stop() }
        observers.forEach { NotificationCenter.default.removeObserver($0); NSWorkspace.shared.notificationCenter.removeObserver($0) }
        observers = []
        panel?.hitRectMode = false
        panel?.close()
        panel = nil
        webView = nil
        screen = nil
        isOverlayVisible = false
    }

    /// The Debug "Send a test card" button.
    func showCard(title: String, body: String) {
        guard let webView else { return }
        WebSurfaces.send(["type": "overlay.showCard", "title": title, "body": body], to: webView)
    }

    // MARK: - Messages from the page

    private func handle(_ message: BridgeMessage) {
        switch message.type {
        case "office.backendRequest":
            // No answer while the backend is starting: the page asks again.
            if let webView, let url = backend?.baseURL, let token = backend?.token {
                WebSurfaces.send(["type": "office.backend", "url": url.absoluteString, "token": token], to: webView)
            }
        case "overlay.hitRects":
            let rects = (message.body["rects"] as? [[String: Any]] ?? []).compactMap(Self.rect)
            panel?.setHitRects(rects)
        case "companion.setOpen":
            open = message.body["open"] as? Bool ?? false
            layout()
        default:
            let context = featureContext()
            for feature in features where feature.handle(message, context: context) { break }
        }
    }

    private static func rect(_ d: [String: Any]) -> CGRect? {
        guard let x = (d["x"] as? NSNumber)?.doubleValue, let y = (d["y"] as? NSNumber)?.doubleValue,
              let w = (d["w"] as? NSNumber)?.doubleValue, let h = (d["h"] as? NSNumber)?.doubleValue else { return nil }
        return CGRect(x: x, y: y, width: w, height: h)
    }

    private func featureContext() -> CompanionContext {
        CompanionContext(send: { [weak self] in
            if let webView = self?.webView { WebSurfaces.send($0, to: webView) }
        }, backend: backend)
    }

    // MARK: - Placement

    /// Sizes the panel (the notch while idle, the display while open) and tells the page the notch.
    private func layout() {
        guard let panel, let screen else { return }
        let notch = NotchGeometry(screen: screen)
        panel.place(notch.panelFrame(screenFrame: screen.frame, open: open))
        guard let webView else { return }
        WebSurfaces.send([
            "type": "companion.display",
            "frame": ["x": screen.frame.minX, "y": screen.frame.minY, "w": screen.frame.width, "h": screen.frame.height],
            "notch": ["w": notch.size.width, "h": notch.size.height],
            "hasNotch": notch.hasNotch,
        ], to: webView)
    }

    /// Moves to the display of the focused window when the focused app, the Space or the displays
    /// change. shortcut: moving focus between two displays inside one app sends no notification, so
    /// the shape follows at the next app, Space or key-press change; add a light poll if that bites.
    private func followFocus() {
        let refresh: @Sendable (Notification) -> Void = { [weak self] _ in
            MainActor.assumeIsolated { self?.moveToFocusedScreen() }
        }
        let workspace = NSWorkspace.shared.notificationCenter
        observers = [
            workspace.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main, using: refresh),
            workspace.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main, using: refresh),
            NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main, using: refresh),
        ]
    }

    private func moveToFocusedScreen() {
        guard panel != nil, let target = NSScreen.focused else { return }
        screen = target
        layout()
    }
}
