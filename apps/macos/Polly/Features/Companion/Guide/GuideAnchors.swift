import AppKit
import ApplicationServices
import PollyCompanionCore

/// Sends the page the live positions a guide needs, only while a guide is shown (M9, Requirements
/// 4.5 to 4.7, 4.9).
///
/// - Ten times a second: `companion.anchors {origin, frames: {eN: [x, y, w, h] | null}, window, app}`.
///   All frames are global points, top-left origin (what `AXSnapshot.frame` gives); `origin` is
///   the overlay panel's top-left in the same space, which the page subtracts.
///   An id `eN` is the N-th element of the last snapshot's walk of the focused window. It is found
///   again by walking the window the same way (`AXSnapshotCaps.walk`, same order and caps).
/// - A left mouse-down anywhere (a global monitor, which sees clicks without taking them):
///   `companion.guide.click {x, y}` in global points. The page decides whether it hit the target.
/// - `AXFocusedUIElementChanged` in the front app (`AXWatch`): `companion.guide.focus {frame}`, for a
///   target reached with the keyboard.
/// - Esc (a global key monitor): `companion.guide.esc`. A switch of the front app:
///   `companion.guide.appChanged`.
/// The user's clicks, scrolls and keys are never taken: monitors only observe.
@MainActor
final class GuideAnchors {
    private var timer: Timer?
    private var clickMonitor: Any?
    private var keyMonitor: Any?
    private var appObserver: NSObjectProtocol?
    private var watch: AXWatch?
    private var ids: [String] = []
    private var send: (([String: Any]) -> Void)?
    /// The elements found for `ids`, kept until the window changes (a walk costs up to 400 ms).
    private var nodes: [String: AXUIElement] = [:]
    private var nodesFor: (pid_t, String)?

    func start(elementIds: [String], walk: Bool, send: @escaping ([String: Any]) -> Void) {
        stop()
        self.ids = elementIds
        self.send = send
        tick()
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        keyMonitor = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard event.keyCode == 53, !EventSynth.isOurs(event) else { return }
            MainActor.assumeIsolated { self?.send?(["type": "companion.guide.esc"]) }
        }
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        appObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] note in
            let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            // Polly's own overlay never counts as another app.
            guard let app, app.processIdentifier != front, app.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
            MainActor.assumeIsolated { self?.send?(["type": "companion.guide.appChanged"]) }
        }
        if walk {
            clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDown) { [weak self] _ in
                let p = NSEvent.mouseLocation
                MainActor.assumeIsolated {
                    guard let self else { return }
                    let top = self.primaryHeight - p.y // AppKit (y up) to global top-left
                    self.send?(["type": "companion.guide.click", "x": p.x, "y": top])
                }
            }
            if let pid = front {
                watch = AXWatch(pid: pid, notifications: [kAXFocusedUIElementChangedNotification as String]) { [weak self] _ in
                    self?.focusChanged(pid: pid)
                }
            }
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        if let m = clickMonitor { NSEvent.removeMonitor(m) }
        if let m = keyMonitor { NSEvent.removeMonitor(m) }
        clickMonitor = nil
        keyMonitor = nil
        if let o = appObserver { NSWorkspace.shared.notificationCenter.removeObserver(o) }
        appObserver = nil
        watch?.stop()
        watch = nil
        send = nil
        nodes = [:]
        nodesFor = nil
        ids = []
    }

    // MARK: - Positions

    private var primaryHeight: CGFloat { NSScreen.screens.first?.frame.height ?? 0 }

    /// The display the overlay sits on (set by `GuideFeature` from the controller).
    var display: () -> CGRect? = { nil }

    /// The overlay panel's top-left in global top-left points: the display it sits on. The page
    /// draws in that display's points, so this is the overlay's display, not the focused one.
    private var origin: CGPoint {
        guard let frame = display() ?? (NSScreen.focused ?? NSScreen.main)?.frame else { return .zero }
        return CGPoint(x: frame.minX, y: primaryHeight - frame.maxY)
    }

    private func tick() {
        guard let send, let app = NSWorkspace.shared.frontmostApplication,
              app.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
        let appElement = AXUIElementCreateApplication(app.processIdentifier)
        let window = AXSnapshot.element(appElement, kAXFocusedWindowAttribute)
        var frames: [String: Any] = [:]
        if let window, !ids.isEmpty {
            resolve(window: window, pid: app.processIdentifier)
            for id in ids { frames[id] = nodes[id].flatMap { AXSnapshot.frame($0) } ?? NSNull() }
        }
        let o = origin
        send([
            "type": "companion.anchors",
            "origin": [o.x, o.y],
            "frames": frames,
            "window": window.flatMap { AXSnapshot.frame($0) } ?? NSNull(),
            "app": app.bundleIdentifier ?? app.localizedName ?? "",
        ])
    }

    /// Finds `ids` again in the window: walks it as the snapshot did and keeps the nodes in order,
    /// so `eN` is the N-th kept. Redone only when the window changes (or the title does).
    private func resolve(window: AXUIElement, pid: pid_t) {
        let key = (pid, AXSnapshot.string(window, kAXTitleAttribute) ?? "")
        if let nodesFor, nodesFor == key, ids.allSatisfy({ nodes[$0] != nil }) { return }
        var order: [AXUIElement] = []
        let clock = ContinuousClock()
        let origin = clock.now
        _ = AXSnapshotCaps.walk(
            root: window,
            children: { AXSnapshot.children($0) },
            read: { node in
                order.append(node)
                let role = AXSnapshot.string(node, kAXRoleAttribute) ?? ""
                return .init(role: role, label: "", value: "", secure: AXSnapshot.isSecure(node), frame: nil)
            },
            nowMs: {
                let d = origin.duration(to: clock.now).components
                return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
            })
        nodes = [:]
        for id in ids {
            if let n = Int(id.dropFirst()), n >= 1, n <= order.count { nodes[id] = order[n - 1] }
        }
        nodesFor = key
    }

    private func focusChanged(pid: pid_t) {
        let app = AXUIElementCreateApplication(pid)
        guard let el = AXSnapshot.element(app, kAXFocusedUIElementAttribute), !AXSnapshot.isSecure(el),
              let f = AXSnapshot.frame(el) else { return }
        send?(["type": "companion.guide.focus", "frame": f])
    }
}
