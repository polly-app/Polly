import AppKit
import ApplicationServices
import PollyCompanionCore

/// Computer use on the Mac side (M10): carries out `click`, `type`, `press`, `scroll`, `select` and
/// `open_app` after `NativeBridge` has checked `RiskGuard` and the grant, and owns stop and undo.
///
/// - `describe` reads the real element and the real front app, so `RiskGuard` judges what is there,
///   not what the backend says. A secure field or a deny-listed app is refused there, always.
/// - `run` refuses everything while stopped, when the user is typing in the app (`user-typing`, so
///   the backend stops and asks "You are typing here. Go on?"), and in Polly's own windows.
/// - Stop: Esc (a global key monitor, while a run is on), Control + Fn held 2 s (`longHold`, from
///   `HotkeyFeature`), or the page's Stop button (`companion.act.stop`). It refuses every action at
///   once and tells the backend (`stop` frame), which cancels the brain.
/// - Undo: after a run the page offers it only when the front app has an enabled Edit > Undo
///   (`decorate`); the press (`companion.act.undo`) presses that item.
///
/// Page to app: `companion.act.stop`, `companion.act.undo`. App to page: `companion.act` (from the
/// backend, plus `undo` on `done`), `companion.actUndone`.
@MainActor
final class ActFeature: CompanionFeature {
    let id = "act"

    private static let stopSeconds: Duration = .seconds(5)
    private static let activeSeconds: Duration = .seconds(20)
    private static let typingSeconds = 2.0

    /// Set by `CompanionFeatures.all()`: sends a frame to the backend on the native socket.
    var sendToBackend: (([String: Any]) -> Void)?
    private var context: CompanionContext?
    private var escMonitor: Any?
    private let clock = ContinuousClock()
    private var stoppedUntil: ContinuousClock.Instant?
    private var lastAction: ContinuousClock.Instant?
    private var cache: (id: String, pid: pid_t, found: AXActions.Found)?

    /// Set by `CompanionFeatures.all()`: an Allow card is waiting for the user.
    var askPending: () -> Bool = { false }

    /// A run is on: an Allow card waits, or an action ran in the last 20 s. Esc and a long hold stop
    /// a run from its first ask on, not only after its first action (review-2, finding 16).
    var active: Bool {
        if askPending() { return true }
        guard let last = lastAction else { return false }
        return last.duration(to: clock.now) < Self.activeSeconds
    }

    private var stopped: Bool {
        guard let until = stoppedUntil else { return false }
        return clock.now < until
    }

    // MARK: - Feature

    func start(context: CompanionContext) {
        self.context = context
        escMonitor = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard event.keyCode == 53, !EventSynth.isOurs(event) else { return }
            MainActor.assumeIsolated { self?.halt("esc") }
        }
    }

    func stop() {
        if let escMonitor { NSEvent.removeMonitor(escMonitor) }
        escMonitor = nil
        context = nil
        stoppedUntil = nil
        lastAction = nil
        cache = nil
    }

    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        switch message.type {
        case "companion.act.stop":
            halt("button")
            return true
        case "companion.act.undo":
            undo()
            return true
        default:
            return false
        }
    }

    // MARK: - Stop

    /// Esc, Control + Fn held, or Stop. Only while a run is on, so Esc in other apps does nothing here.
    func halt(_ reason: String) {
        guard active || reason == "button" else { return }
        stoppedUntil = clock.now + Self.stopSeconds
        lastAction = nil
        ActionLog.write(ActionLog.entry(op: "stop", app: "", label: "", text: nil, keys: nil, outcome: reason))
        context?.send(["type": "companion.act", "state": "stopped", "text": "Polly stopped."])
        sendToBackend?(["type": "stop"])
    }

    /// Control + Fn has been held for 2 s (`HotkeyFeature`).
    func longHold() { halt("hold") }

    // MARK: - Undo

    private func frontPid() -> pid_t? {
        WorkApp.current?.processIdentifier
    }

    /// The backend's `act` event on its way to the page: `done` gets `undo` when the front app has
    /// an Undo that is enabled right now.
    func decorate(_ message: [String: Any]) -> [String: Any] {
        guard message["state"] as? String == "done" else { return message }
        var out = message
        out["type"] = "companion.act"
        out["undo"] = frontPid().flatMap(AXActions.undoItem) != nil
        return out
    }

    private func undo() {
        guard let pid = frontPid(), let item = AXActions.undoItem(pid: pid),
              AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else {
            context?.send(["type": "companion.actUndone", "ok": false])
            return
        }
        ActionLog.write(ActionLog.entry(op: "undo", app: WorkApp.current?.localizedName ?? "", label: "", text: nil, keys: nil, outcome: "ok"))
        context?.send(["type": "companion.actUndone", "ok": true])
    }

    // MARK: - Describe (for RiskGuard)

    private func find(_ id: String, pid: pid_t) -> AXActions.Found? {
        if let c = cache, c.id == id, c.pid == pid { return c.found }
        guard let found = AXActions.find(id, pid: pid) else { return nil }
        cache = (id, pid, found)
        return found
    }

    /// The action as it really is: the real front app, the element's own label, whether it is secure.
    func describe(op: String, args: [String: Any], app claimed: String) -> RiskAction {
        if op == "open_app" {
            let name = args["name"] as? String ?? claimed
            let bundle = AXActions.appURL(named: name).flatMap { Bundle(url: $0)?.bundleIdentifier } ?? ""
            return RiskAction(op: op, app: name, bundle: bundle)
        }
        guard let front = WorkApp.current else { return RiskAction(op: op, app: claimed) }
        let pid = front.processIdentifier
        let name = front.localizedName ?? claimed
        let bundle = front.bundleIdentifier ?? ""
        cache = nil
        var action = RiskAction(op: op, app: name, bundle: bundle, text: args["text"] as? String ?? "", keys: args["keys"] as? String ?? "")
        if let id = args["el"] as? String {
            // An id that names nothing leaves the label empty; `run` answers not-found.
            if let found = find(id, pid: pid) {
                action.label = found.label
                action.secure = found.secure
            }
        } else if op == "click" {
            action.point = true
        } else if op == "type" || (op == "press" && RiskGuard.typesIntoField(action.keys)) {
            action.secure = AXActions.focused(pid: pid)?.secure ?? false
        }
        return action
    }

    // MARK: - Run

    /// Refuses before a grant is spent: the user is typing in the app, so the backend stops and asks
    /// "You are typing here. Go on?" and opens a fresh ask. `open_app` is not typing into an app.
    func precheck(op: String) -> String? {
        guard op != "open_app" else { return nil }
        if EventSynth.secondsSinceUserKey() < Self.typingSeconds {
            return "user-typing"
        }
        return nil
    }

    /// `NativeBridge.executor` for every op but `snapshot`. The risk check and the grant are done.
    func run(op: String, args: [String: Any]) async -> [String: Any] {
        guard !stopped else { return ["ok": false, "error": "stopped"] }
        guard Permissions.accessibility else {
            Permissions.requestAccessibility()
            return ["ok": false, "error": "no-permission"]
        }
        if op == "open_app" { return await openApp(args["name"] as? String ?? "") }
        guard let front = WorkApp.current else { return ["ok": false, "error": "self"] }
        if WorkApp.pollyInFront {
            // Polly's own window is in front: bring the user's app back first, so keys and clicks
            // reach it and not Polly.
            front.activate()
            for _ in 0..<20 where NSWorkspace.shared.frontmostApplication?.processIdentifier != front.processIdentifier {
                try? await Task.sleep(for: .milliseconds(50))
            }
            // Being the front app is not yet having its window take keys: typed keys sent at once
            // were lost (Numbers, after the Allow card was clicked). Give it a moment.
            try? await Task.sleep(for: .milliseconds(350))
        }
        // The typing check is `precheck`, done by `NativeBridge` before the grant is spent.
        let pid = front.processIdentifier
        let app = front.localizedName ?? ""
        var label = ""
        var result: [String: Any]
        switch op {
        case "click":
            if let id = args["el"] as? String {
                guard let found = find(id, pid: pid) else { return ["ok": false, "error": "not-found"] }
                label = found.label
                result = AXActions.press(found) ? ["ok": true] : ["ok": false, "error": "failed"]
            } else if let x = (args["x"] as? NSNumber)?.doubleValue, let y = (args["y"] as? NSNumber)?.doubleValue {
                EventSynth.click(at: CGPoint(x: x, y: y))
                result = ["ok": true]
            } else {
                result = ["ok": false, "error": "failed"]
            }
        case "type":
            let text = args["text"] as? String ?? ""
            var target: AXActions.Found?
            if let id = args["el"] as? String { target = find(id, pid: pid) } else { target = AXActions.focused(pid: pid) }
            guard let target else { return ["ok": false, "error": "not-found"] }
            guard !target.secure else { return ["ok": false, "error": "secure-field"] }
            label = target.label
            result = await AXActions.insert(text, into: target) ? ["ok": true] : ["ok": false, "error": "failed"]
            ActionLog.write(ActionLog.entry(op: op, app: app, label: label, text: text, keys: nil, outcome: result["ok"] as? Bool == true ? "ok" : "failed"))
            if result["ok"] as? Bool == true { lastAction = clock.now }
            return result
        case "press":
            let keys = args["keys"] as? String ?? ""
            result = EventSynth.press(keys) ? ["ok": true] : ["ok": false, "error": "unsupported"]
            ActionLog.write(ActionLog.entry(op: op, app: app, label: "", text: nil, keys: keys, outcome: result["ok"] as? Bool == true ? "ok" : "failed"))
            if result["ok"] as? Bool == true { lastAction = clock.now }
            return result
        case "scroll":
            guard let id = args["el"] as? String, let found = find(id, pid: pid), let point = AXActions.center(found.frame) else {
                return ["ok": false, "error": "not-found"]
            }
            label = found.label
            EventSynth.scroll(at: point, lines: Int((args["dy"] as? NSNumber)?.intValue ?? 0))
            result = ["ok": true]
        case "select":
            guard let id = args["el"] as? String, let found = find(id, pid: pid) else { return ["ok": false, "error": "not-found"] }
            guard !found.secure else { return ["ok": false, "error": "secure-field"] }
            label = found.label
            let start = (args["start"] as? NSNumber)?.intValue ?? 0
            let length = (args["length"] as? NSNumber)?.intValue ?? 0
            result = AXActions.select(found, start: start, length: length) ? ["ok": true] : ["ok": false, "error": "failed"]
        default:
            return ["ok": false, "error": "unsupported"]
        }
        ActionLog.write(ActionLog.entry(op: op, app: app, label: label, text: nil, keys: nil, outcome: result["ok"] as? Bool == true ? "ok" : "failed"))
        if result["ok"] as? Bool == true { lastAction = clock.now }
        return result
    }

    private func openApp(_ name: String) async -> [String: Any] {
        guard let url = AXActions.appURL(named: name) else { return ["ok": false, "error": "not-found"] }
        do {
            _ = try await NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration())
            ActionLog.write(ActionLog.entry(op: "open_app", app: name, label: "", text: nil, keys: nil, outcome: "ok"))
            lastAction = clock.now
            // Give the window a moment to come up before the backend asks for a snapshot.
            try? await Task.sleep(for: .milliseconds(600))
            return ["ok": true]
        } catch {
            return ["ok": false, "error": "failed"]
        }
    }
}
