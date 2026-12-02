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
        WorkApp.track()
    }

    /// Set by `AppState`. The overlay page asks where the backend is (`office.backendRequest`).
    @ObservationIgnored var backend: BackendProcess?
    /// Set by `AppState`: shows the office with a chat open (an office card's Open button).
    @ObservationIgnored var openOffice: (([String: Any]) -> Void)?

    @ObservationIgnored private var panel: OverlayPanel?
    @ObservationIgnored private var webView: WKWebView?
    @ObservationIgnored private var screen: NSScreen?
    @ObservationIgnored private var open = false
    @ObservationIgnored private var observers: [any NSObjectProtocol] = []
    @ObservationIgnored private let features = CompanionFeatures.all()

    func showOverlay() {
        guard panel == nil, let screen = NSScreen.focused ?? NSScreen.main else { return }
        // Accessibility calls into a hung app wait about 6 s each by default, and they run on the
        // main thread (the read at key-down, the guide's anchors). Cap every call app-wide.
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.25)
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
        for case let local as LocalFeature in features {
            local.privateMode = { [weak self] in self?.settings.wire.privateMode ?? false }
            local.onModeChange = { [weak self] on in
                guard let self else { return }
                for case let hotkey as HotkeyFeature in self.features { hotkey.setPrivateMode(on) }
            }
        }
        applyHotkey(settings.hotkeyConfig)
        #if DEBUG
        startDebugHook()
        #endif
    }

    /// M4: the hands-free choice and the second hotkey, from the settings.
    func applyHotkey(_ config: HotkeyConfig) {
        var config = config
        for case let local as LocalFeature in features { config.privateMode = local.isOn }
        for case let feature as HotkeyFeature in features { feature.apply(config: config) }
    }

    /// Settings › Private Intelligence changed (the tablet says so): read the mode again now.
    func localChanged() {
        for case let local as LocalFeature in features { Task { await local.refreshStatus() } }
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
        #if DEBUG
        stopDebugHook()
        #endif
        features.forEach { $0.stop() }
        streamPointer(false)
        observers.forEach { NotificationCenter.default.removeObserver($0); NSWorkspace.shared.notificationCenter.removeObserver($0) }
        observers = []
        watchEsc(false)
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
        case "companion.copy":
            // The page's clipboard API is refused in a window that is never focused.
            if let text = message.body["text"] as? String {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(String(text.prefix(20_000)), forType: .string)
            }
        case "companion.office.open":
            // An office card in the notch: open the chat of whoever has the work.
            var chat: [String: Any] = [:]
            if let id = message.body["agentId"] as? String, Self.isId(id) { chat["agentId"] = id }
            if let id = message.body["teamId"] as? String, Self.isId(id) { chat["teamId"] = id }
            if message.body["chief"] as? Bool == true { chat["chief"] = true }
            if !chat.isEmpty { openOffice?(chat) }
        case "companion.takeover":
            // Polly has the Mac's hands: the page draws its frame and cursor, so it needs the pointer.
            streamPointer(message.body["on"] as? Bool ?? false)
        case "companion.setOpen":
            open = message.body["open"] as? Bool ?? false
            layout()
            watchEsc(open)
        default:
            let context = featureContext()
            for feature in features where feature.handle(message, context: context) { break }
        }
    }

    /// An agent or team id as the backend makes them: short, letters, digits, `-` and `_`.
    static func isId(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }

    private static func rect(_ d: [String: Any]) -> CGRect? {
        guard let x = (d["x"] as? NSNumber)?.doubleValue, let y = (d["y"] as? NSNumber)?.doubleValue,
              let w = (d["w"] as? NSNumber)?.doubleValue, let h = (d["h"] as? NSNumber)?.doubleValue else { return nil }
        return CGRect(x: x, y: y, width: w, height: h)
    }

    private func featureContext() -> CompanionContext {
        CompanionContext(send: { [weak self] in
            if let webView = self?.webView { WebSurfaces.send($0, to: webView) }
        }, backend: backend, displayFrame: { [weak self] in self?.screen?.frame },
        catchMouse: { [weak self] on in self?.panel?.catchAll = on },
        takeKeys: { [weak self] on in self?.takeKeys(on) })
    }

    /// The ask box: the overlay takes the keyboard while it is open. The app that was in front is
    /// remembered and gets its focus back when the box closes.
    @ObservationIgnored private var keysFrom: NSRunningApplication?

    private func takeKeys(_ on: Bool) {
        guard let panel else { return }
        if on {
            keysFrom = WorkApp.current
            panel.allowsKey = true
            panel.makeKeyAndOrderFront(nil)
            if let webView { panel.makeFirstResponder(webView) }
        } else {
            panel.allowsKey = false
            panel.resignKey()
            keysFrom?.activate()
            keysFrom = nil
        }
    }

    // MARK: - The pointer, while Polly has the Mac's hands

    @ObservationIgnored private var pointerTimer: Timer?
    @ObservationIgnored private var lastPointer: CGPoint?

    /// While a takeover shows, the pointer's position goes to the page 60 times a second (only when
    /// it moved), in page points, so Polly's cursor rides on it.
    private func streamPointer(_ on: Bool) {
        pointerTimer?.invalidate()
        pointerTimer = nil
        lastPointer = nil
        guard on else { return }
        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.sendPointer() }
        }
        RunLoop.main.add(timer, forMode: .common)
        pointerTimer = timer
        sendPointer()
    }

    private func sendPointer() {
        guard let webView, let screen else { return }
        let m = NSEvent.mouseLocation
        let p = CGPoint(x: m.x - screen.frame.minX, y: screen.frame.maxY - m.y)
        if let last = lastPointer, abs(last.x - p.x) < 0.5, abs(last.y - p.y) < 0.5 { return }
        lastPointer = p
        WebSurfaces.send(["type": "companion.pointer", "x": p.x, "y": p.y], to: webView)
    }

    // MARK: - Esc twice: stop everything

    @ObservationIgnored private var lastEsc: Date?
    static let escWindow: TimeInterval = 1.6

    /// While anything of Polly shows, Esc counts (it is only seen, never taken: the app in front
    /// still gets it). It comes from the hotkey's key tap (Input Monitoring only). The first press
    /// asks for a second; the second, within `escWindow`, stops everything Polly is doing: her
    /// voice, the brain's run, a computer-use run, the guide, the explainer and the marks.
    private func watchEsc(_ on: Bool) {
        if !on { lastEsc = nil }
        for case let hotkey as HotkeyFeature in features {
            hotkey.onEsc = on ? { [weak self] in self?.esc() } : nil
        }
    }

    private func esc() {
        guard let webView else { return }
        let now = Date()
        if let last = lastEsc, now.timeIntervalSince(last) < Self.escWindow {
            lastEsc = nil
            stopAll()
        } else {
            lastEsc = now
            WebSurfaces.send(["type": "companion.esc.armed"], to: webView)
        }
    }

    /// Everything stops: the page silences Polly and tells the backend (which cancels the brain),
    /// and closes the guide, the explainer and the marks; a computer-use run halts here.
    func stopAll() {
        InkTrail.shared.clear()
        for case let act as ActFeature in features { act.halt("esc") }
        if let webView { WebSurfaces.send(["type": "companion.stopAll"], to: webView) }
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

    // MARK: - Debug hook (Debug builds only)

    #if DEBUG
    @ObservationIgnored private var debugObserver: (any NSObjectProtocol)?
    @ObservationIgnored private var debugTurn: Task<Void, Never>?

    /// A test hook for checking the companion end to end without a person at the keys. Post the
    /// distributed notification `app.polly.companion.debug` with `action`:
    ///  - `turn`, `pcm` (a file of 16 kHz mono PCM16): a hold of Control + Fn with that audio as the
    ///    microphone, through the same page messages the hotkey sends; `ink` ("x,y;x,y;…", global
    ///    top-left points) draws that path during the hold, as the pointer would;
    ///  - `permguide`, `kind`: opens that privacy pane with the drag helper over System Settings;
    ///  - `inkshot`, `ink`, `out` (a .jpg path): those marks drawn, and the screen captured with them;
    ///  - `snapshot`, `out` (a .png path): the overlay page as it is drawn now;
    ///  - `message`, `json`: one bridge message into the page (a guide, a card);
    ///  - `eval`, `js`, `out`: runs `js` in the page (an async function body), its result to `out`.
    /// Compiled out of Release builds.
    private func startDebugHook() {
        debugObserver = DistributedNotificationCenter.default().addObserver(
            forName: Notification.Name("app.polly.companion.debug"), object: nil, queue: .main
        ) { [weak self] note in
            let info = note.userInfo as? [String: String] ?? [:]
            MainActor.assumeIsolated { self?.debug(info) }
        }
    }

    private func stopDebugHook() {
        if let debugObserver { DistributedNotificationCenter.default().removeObserver(debugObserver) }
        debugObserver = nil
        debugTurn?.cancel()
    }

    private func debug(_ info: [String: String]) {
        guard let webView else { return }
        switch info["action"] {
        case "turn":
            guard let path = info["pcm"], let pcm = FileManager.default.contents(atPath: path) else { return }
            debugTurn?.cancel()
            debugTurn = Task { [weak self] in
                guard let self else { return }
                let send = { (m: [String: Any]) in WebSurfaces.send(m, to: webView) }
                send(["type": "companion.ptt", "action": "down"])
                // `ink`: "x,y;x,y;…" in global top-left points, drawn as if the pointer moved there.
                let ink: [CGPoint] = (info["ink"] ?? "").split(separator: ";").compactMap { pair in
                    let v = pair.split(separator: ",").compactMap { Double($0) }
                    return v.count == 2 ? CGPoint(x: v[0], y: v[1]) : nil
                }
                if !ink.isEmpty {
                    InkTrail.shared.begin(send: send, display: { [weak self] in self?.screen?.frame }, pen: true)
                }
                let frame = 3200 // 100 ms
                var at = 0
                var drawn = 0
                while at < pcm.count, !Task.isCancelled {
                    if drawn < ink.count {
                        let next = min(ink.count, drawn + max(1, ink.count / 10))
                        ink[drawn..<next].forEach { InkTrail.shared.add($0) }
                        drawn = next
                    }
                    let chunk = pcm.subdata(in: at..<min(pcm.count, at + frame))
                    var sum = 0.0
                    chunk.withUnsafeBytes { raw in
                        for s in raw.bindMemory(to: Int16.self) { sum += Double(s) * Double(s) }
                    }
                    let rms = (sum / Double(max(1, chunk.count / 2))).squareRoot() / 32768
                    send(["type": "companion.mic", "pcm": chunk.base64EncodedString()])
                    send(["type": "companion.level", "level": min(1, rms * 6)])
                    at += frame
                    try? await Task.sleep(for: .milliseconds(100))
                }
                send(["type": "companion.ptt", "action": "up", "ink": ink.isEmpty ? false : InkTrail.shared.end()])
                _ = self
            }
        case "permguide":
            // The System Settings helper for `kind`, with its pane opened.
            let kind = info["kind"] ?? "inputMonitoring"
            let pane = ["inputMonitoring": "Privacy_ListenEvent", "accessibility": "Privacy_Accessibility", "screenRecording": "Privacy_ScreenCapture"][kind] ?? "Privacy_ListenEvent"
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane)") { NSWorkspace.shared.open(url) }
            PermissionGuide.shared.show(kind: kind, preview: info["preview"] == "1")
        case "inkshot":
            // `ink` drawn as in a hold, then the screen captured with the marks to `out` (a .jpg),
            // the picture a turn with those marks would send. Written locally only.
            guard let out = info["out"] else { return }
            let points: [CGPoint] = (info["ink"] ?? "").split(separator: ";").compactMap { pair in
                let v = pair.split(separator: ",").compactMap { Double($0) }
                return v.count == 2 ? CGPoint(x: v[0], y: v[1]) : nil
            }
            InkTrail.shared.begin(send: { WebSurfaces.send($0, to: webView) }, display: { [weak self] in self?.screen?.frame }, pen: true)
            points.forEach { InkTrail.shared.add($0) }
            InkTrail.shared.end()
            Task {
                let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
                if let shot = try? await ScreenGrab.capture(pid: pid, windowTitle: "", scope: "screen", ink: InkTrail.shared.recent) {
                    try? shot.jpeg.write(to: URL(fileURLWithPath: out))
                }
            }
        case "snapshot":
            guard let out = info["out"] else { return }
            webView.takeSnapshot(with: nil) { image, _ in
                guard let image, let tiff = image.tiffRepresentation,
                      let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return }
                try? png.write(to: URL(fileURLWithPath: out))
            }
        case "eval":
            // `js` is run as an async function body; its JSON result goes to `out`.
            guard let js = info["js"], let out = info["out"] else { return }
            webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
                let text: String
                switch result {
                case .success(let value):
                    let data = JSONSafe.data(value, options: [.fragmentsAllowed]) ?? Data("\(value)".utf8)
                    text = String(decoding: data, as: UTF8.self)
                case .failure(let error):
                    text = "error: \(error)"
                }
                try? text.write(toFile: out, atomically: true, encoding: .utf8)
            }
        case "window":
            // The panel as macOS sees it, to `out`.
            guard let out = info["out"], let panel else { return }
            let text = "visible=\(panel.isVisible) occlusionVisible=\(panel.occlusionState.contains(.visible)) frame=\(panel.frame) level=\(panel.level.rawValue) onActiveSpace=\(panel.isOnActiveSpace) alpha=\(panel.alphaValue)"
            try? text.write(toFile: out, atomically: true, encoding: .utf8)
        case "message":
            guard let json = info["json"]?.data(using: .utf8),
                  let message = try? JSONSerialization.jsonObject(with: json) as? [String: Any] else { return }
            WebSurfaces.send(message, to: webView)
        default:
            break
        }
    }
    #endif
}
