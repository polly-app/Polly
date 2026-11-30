import AppKit
import ApplicationServices
import PollyCompanionCore

/// Sends the page the live positions a guide needs, only while a guide is shown (M9, Requirements
/// 4.5 to 4.7, 4.9).
///
/// - Ten times a second: `companion.anchors {origin, frames: {id: [x, y, w, h] | null}, window, app}`.
///   All frames are global points, top-left origin (what `AXSnapshot.frame` gives); `origin` is
///   the overlay panel's top-left in the same space, which the page subtracts.
///   Each target comes with what it is (role, name, where it was, from the brain's last look) and
///   is found again by that (`TargetMatch`) in the window, the menu bar and any open menu, never
///   by counting: a count points at another button once a dialog opens. Not found: `null`.
/// - A scroll anywhere: `companion.guide.scrolled` (at most four a second), so a shape placed on a
///   picture stops pointing at what scrolled away.
/// - A left mouse-down and mouse-up anywhere (a global monitor, which sees clicks without taking
///   them): `companion.guide.click {x, y, phase}` in global points. The page decides whether the
///   press was on the target; the step is done when the button comes up (a click or a drag).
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
    private var targets: [String: TargetMatch.Target] = [:]
    private var scrollMonitor: Any?
    private var lastScroll = Date.distantPast
    private var lastWalk = Date.distantPast
    private var send: (([String: Any]) -> Void)?
    /// The elements found for the targets, kept while they are still on screen and still what they were.
    private var nodes: [String: AXUIElement] = [:]

    /// `targets`: `{id, role, label, frame}` for each element the guide points at.
    func start(targets list: [[String: Any]], walk: Bool, send: @escaping ([String: Any]) -> Void) {
        stop()
        for t in list {
            guard let id = t["id"] as? String else { continue }
            targets[id] = TargetMatch.Target(role: t["role"] as? String ?? "", label: t["label"] as? String ?? "", frame: t["frame"] as? [Double])
        }
        self.ids = Array(targets.keys)
        self.send = send
        tick()
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        scrollMonitor = NSEvent.addGlobalMonitorForEvents(matching: .scrollWheel) { [weak self] event in
            guard event.scrollingDeltaY != 0 || event.scrollingDeltaX != 0 else { return }
            MainActor.assumeIsolated {
                guard let self, Date().timeIntervalSince(self.lastScroll) > 0.25 else { return }
                self.lastScroll = Date()
                self.send?(["type": "companion.guide.scrolled"])
            }
        }
        keyMonitor = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard event.keyCode == 53, !EventSynth.isOurs(event) else { return }
            MainActor.assumeIsolated { self?.send?(["type": "companion.guide.esc"]) }
        }
        // The app being guided (the one under Polly when Polly is in front): going back to it, or
        // to Polly's own windows, is not a switch.
        let front = WorkApp.current?.processIdentifier
        appObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] note in
            let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            // Polly's own overlay never counts as another app.
            guard let app, app.processIdentifier != front, app.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
            MainActor.assumeIsolated { self?.send?(["type": "companion.guide.appChanged"]) }
        }
        if walk {
            // Down and up: a step is done when the button comes up again, so a drag that starts on
            // the target is finished before the brain looks at the screen.
            clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseUp]) { [weak self] event in
                let p = NSEvent.mouseLocation
                let phase = event.type == .leftMouseUp ? "up" : "down"
                MainActor.assumeIsolated {
                    guard let self else { return }
                    let top = self.primaryHeight - p.y // AppKit (y up) to global top-left
                    self.send?(["type": "companion.guide.click", "x": p.x, "y": top, "phase": phase])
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
        if let m = scrollMonitor { NSEvent.removeMonitor(m) }
        scrollMonitor = nil
        clickMonitor = nil
        keyMonitor = nil
        if let o = appObserver { NSWorkspace.shared.notificationCenter.removeObserver(o) }
        appObserver = nil
        watch?.stop()
        watch = nil
        send = nil
        nodes = [:]
        ids = []
        targets = [:]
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
        guard let send, let app = WorkApp.current else { return }
        let appElement = AXUIElementCreateApplication(app.processIdentifier)
        let window = WorkApp.window(of: appElement)
        var frames: [String: Any] = [:]
        if !ids.isEmpty {
            resolve(app: appElement, window: window)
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

    /// Finds the targets again: a node already found is kept while it is still on screen and still
    /// what it was; otherwise the window, the menu bar and open menus are walked (at most three
    /// times a second, a walk costs up to 400 ms) and matched by `TargetMatch`.
    private func resolve(app: AXUIElement, window: AXUIElement?) {
        let stale = ids.filter { id in
            guard let node = nodes[id], let target = targets[id], let f = AXSnapshot.frame(node), f[2] > 0, f[3] > 0 else { return true }
            let role = AXSnapshot.string(node, kAXRoleAttribute) ?? ""
            let label = AXSnapshot.string(node, kAXTitleAttribute) ?? AXSnapshot.string(node, kAXDescriptionAttribute) ?? ""
            return role != target.role || (!target.label.isEmpty && TargetMatch.best(target, in: [.init(role: role, label: label, frame: f)]) == nil)
        }
        guard !stale.isEmpty, Date().timeIntervalSince(lastWalk) > 0.3 else { return }
        lastWalk = Date()
        var found: [(node: AXUIElement, candidate: TargetMatch.Candidate)] = []
        if let window {
            let clock = ContinuousClock()
            let origin = clock.now
            _ = AXSnapshotCaps.walk(
                root: window,
                children: { AXSnapshot.children($0) },
                read: { node in
                    let role = AXSnapshot.string(node, kAXRoleAttribute) ?? ""
                    let label = AXSnapshot.string(node, kAXTitleAttribute) ?? AXSnapshot.string(node, kAXDescriptionAttribute) ?? ""
                    let f = AXSnapshot.frame(node)
                    found.append((node, .init(role: role, label: AXSnapshotCaps.clip(label), frame: f)))
                    return .init(role: role, label: "", value: "", secure: AXSnapshot.isSecure(node), frame: nil)
                },
                nowMs: {
                    let d = origin.duration(to: clock.now).components
                    return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
                })
        }
        for m in AXSnapshot.menus(app: app) {
            found.append((m.node, .init(role: m.role, label: m.label, frame: m.frame)))
        }
        let candidates = found.map(\.candidate)
        for id in stale {
            guard let target = targets[id] else { continue }
            if let i = TargetMatch.best(target, in: candidates) { nodes[id] = found[i].node } else { nodes[id] = nil }
        }
    }

    private func focusChanged(pid: pid_t) {
        let app = AXUIElementCreateApplication(pid)
        guard let el = AXSnapshot.element(app, kAXFocusedUIElementAttribute), !AXSnapshot.isSecure(el),
              let f = AXSnapshot.frame(el) else { return }
        send?(["type": "companion.guide.focus", "frame": f])
    }
}
