import AppKit
import ApplicationServices
import PollyCompanionCore

/// Answers the backend's `snapshot` op (design D6): the frontmost app, its focused window's title,
/// the selection, the capped tree, and a still when asked for or when the tree is thin.
///
/// Rules, checked here before anything is read (the backend checks again):
/// - an app on the deny list is not touched, and no picture is taken;
/// - Safari, Chrome, Edge and Brave are read only when the window title shows no private marker;
///   any other browser only when "Read browser windows" is on;
/// - Polly's own window is never the subject;
/// - nothing is written to disk.
/// Chromium and Electron apps are asked for their tree (`AXManualAccessibility`) when a read
/// happens, and it is switched off again after 10 s without a read.
@MainActor
final class ContextReader: CompanionFeature {
    let id = "context"
    private static let idleSeconds: Duration = .seconds(10)
    nonisolated(unsafe) private static let privateMarker = try! Regex("private|incognito|inprivate").ignoresCase()

    /// Apps whose `AXManualAccessibility` this reader switched on.
    private var switchedOn: Set<pid_t> = []
    private var idle: Task<Void, Never>?

    /// The `NativeBridge.executor`. Only `snapshot` is handled here; the actions are M10's.
    func run(op: String, args: [String: Any]) async -> [String: Any] {
        guard op == "snapshot" else { return ["ok": false, "error": "unsupported"] }
        return await snapshot(args: args)
    }

    /// At key-down: switch the front app's accessibility tree on ahead of the first `look`. Skips
    /// Polly itself and any app on the deny list, which is not touched at all.
    func prepare(deny: [String]) {
        guard let app = WorkApp.current,
              Self.blockedReason(args: ["deny": deny], name: app.localizedName ?? "", bundle: app.bundleIdentifier ?? "", title: "") == nil
        else { return }
        setManual(app.processIdentifier, element: AXUIElementCreateApplication(app.processIdentifier))
        scheduleReset()
    }

    func stop() {
        idle?.cancel()
        resetManual()
    }

    // MARK: - Snapshot

    private func snapshot(args: [String: Any]) async -> [String: Any] {
        guard Permissions.accessibility else {
            Permissions.requestAccessibility()
            return ["ok": false, "error": "no-permission"]
        }
        // Polly in front (just opened, its window clicked): the app under it is the one to read.
        guard let app = WorkApp.current else {
            return ["ok": false, "error": WorkApp.pollyInFront ? "self" : "no-app"]
        }
        let name = app.localizedName ?? ""
        let bundle = app.bundleIdentifier ?? ""
        let appElement = AXUIElementCreateApplication(app.processIdentifier)
        let window = WorkApp.window(of: appElement)
        let title = window.flatMap { AXSnapshot.string($0, kAXTitleAttribute) } ?? ""
        // Blocked: say nothing about the window, read nothing, take no picture.
        if let why = Self.blockedReason(args: args, name: name, bundle: bundle, title: title) {
            return ["ok": true, "blocked": why]
        }
        setManual(app.processIdentifier, element: appElement)

        var reply: [String: Any] = ["ok": true, "app": ["name": name, "bundle": bundle], "title": title]
        let tree = window.map { AXSnapshot.read(window: $0) } ?? .init(elements: [], truncated: false)
        reply["elements"] = tree.elements.map(AXSnapshot.wire)
        reply["truncated"] = tree.truncated
        // The menu bar and any open menu: guides point at menus too ("File, then Export").
        reply["menu"] = AXSnapshot.menus(app: appElement).map { ["role": $0.role, "label": $0.label, "frame": $0.frame] }
        let selection = AXSnapshot.selection(app: appElement)
        reply["selection"] = selection.text
        reply["focusedSecure"] = selection.focusedSecure
        // M12: the focused field as a signature (never its text), so Apply can tell it changed.
        if let focused = GenericReader.focusedField(app: appElement) { reply["focused"] = focused }

        let mode = args["image"] as? String ?? "auto"
        if mode == "always" || (mode == "auto" && AXSnapshotCaps.isThin(tree.elements)) {
            // A region (global points): a close-up of one part of the screen, for small targets.
            let r = (args["region"] as? [Double]).flatMap { $0.count == 4 && $0[2] > 0 && $0[3] > 0 ? CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) : nil }
            await attachImage(to: &reply, pid: app.processIdentifier, title: title, scope: args["scope"] as? String ?? "window", rules: args, region: r)
        }
        scheduleReset()
        return reply
    }

    private func attachImage(to reply: inout [String: Any], pid: pid_t, title: String, scope: String, rules: [String: Any], region: CGRect? = nil) async {
        guard Permissions.screenRecording else {
            // The row shows again in System Settings; the answer says why there is no picture.
            Permissions.requestScreenRecording()
            reply["imageError"] = "no-permission"
            return
        }
        do {
            let ink = InkTrail.shared.recent
            let shot = try await ScreenGrab.capture(pid: pid, windowTitle: title, scope: scope, rules: rules, ink: ink, region: region)
            if !ink.isEmpty { reply["inked"] = true }
            reply["image"] = shot.jpeg.base64EncodedString()
            reply["imageMime"] = "image/jpeg"
            reply["imageFrame"] = ["x": shot.frame.minX, "y": shot.frame.minY, "w": shot.frame.width, "h": shot.frame.height]
            reply["imageSize"] = [Double(shot.size.width), Double(shot.size.height)]
        } catch {
            NSLog("companion: no picture: %@", String(describing: error))
            reply["imageError"] = "failed"
        }
    }

    // MARK: - Privacy

    /// "deny", "private", "browser", or nil. The same rules as `blocked_reason` in `context.py`.
    nonisolated static func blockedReason(args: [String: Any], name: String, bundle: String, title: String) -> String? {
        let deny = Set((args["deny"] as? [String] ?? []).map { $0.trimmingCharacters(in: .whitespaces).lowercased() })
        let ids = Set([name, bundle].map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty })
        if !deny.isDisjoint(with: ids) { return "deny" }
        let b = bundle.lowercased()
        func matches(_ list: [String]) -> Bool { list.contains { b == $0 || b.hasPrefix($0 + ".") } }
        if matches(args["knownBrowsers"] as? [String] ?? []) {
            return title.contains(privateMarker) ? "private" : nil
        }
        if matches(args["otherBrowsers"] as? [String] ?? []) {
            return (args["readBrowsers"] as? Bool ?? false) ? nil : "browser"
        }
        return nil
    }

    // MARK: - Manual accessibility (Chromium, Electron)

    private func setManual(_ pid: pid_t, element: AXUIElement) {
        AXUIElementSetAttributeValue(element, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        switchedOn.insert(pid)
    }

    private func scheduleReset() {
        idle?.cancel()
        idle = Task { [weak self] in
            try? await Task.sleep(for: Self.idleSeconds)
            guard !Task.isCancelled else { return }
            self?.resetManual()
        }
    }

    private func resetManual() {
        for pid in switchedOn {
            AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanFalse)
        }
        switchedOn = []
    }
}
