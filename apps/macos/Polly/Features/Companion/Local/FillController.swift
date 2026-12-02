import AppKit
import ApplicationServices
import CryptoKit
import PollyCompanionCore

/// Private Intelligence's Fill (requirement 11): three Control taps in a text field and a draft of
/// what belongs there appears under it.
///
/// 1. The focused field is read in the front app: role, label, placeholder, its text, its frame,
///    and the text around it in the window (the thread, the chat, the form's other labels). A secure
///    field or an app on the deny list stops here.
/// 2. The backend drafts on the local model (`local.fill` → `local.fill.draft`, the app's socket).
/// 3. The preview card shows under the field. While it is up, a key tap that can consume keys takes
///    Tab (put it in) and Esc (close); any other key closes the card and goes through. It is removed
///    when the card closes, the app changes, or after 60 s.
/// 4. On Tab the field is read again and `FillGuard` must say it is the same field; the draft goes in
///    the way `type` puts text (accessibility first, else paste) and never presses Return. The press
///    is the approval (D3); the action log gets the length and a hash, never the text.
@MainActor
final class FillController {
    var send: ([String: Any]) -> Void = { _ in }
    var sendToBackend: ([String: Any]) -> Void = { _ in }
    var denyApps: () -> [String] = { [] }
    var displayFrame: () -> CGRect? = { nil }

    private struct Pending {
        let id: String
        let field: FillField
        let pid: pid_t
        let app: String
        /// The caret's bounds (global top-left points), where the orbit turns; nil when the app
        /// does not say.
        let caret: [Double]?
    }

    private var pending: Pending?
    private var draft: String?
    private var tap: CFMachPort?
    private var tapSource: CFRunLoopSource?
    private var timeout: Task<Void, Never>?
    private var activation: (any NSObjectProtocol)?
    private static let aroundChars = 6000

    var isOpen: Bool { pending != nil }

    // MARK: - Start

    func trigger() {
        // Triple Control again while a card is up: a new draft for the same field.
        if pending != nil { close(silently: true) }
        guard Permissions.accessibility else {
            Permissions.requestAccessibility()
            show(state: "error", text: "Polly needs Accessibility to read the field.")
            return
        }
        guard let app = WorkApp.current else { return }
        let pid = app.processIdentifier
        let bundle = app.bundleIdentifier ?? ""
        let name = app.localizedName ?? ""
        let appElement = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(appElement, 0.25)
        guard let node = AXSnapshot.element(appElement, kAXFocusedUIElementAttribute) else {
            show(state: "error", text: "Click into a text field, then tap Control three times.")
            return
        }
        let window = WorkApp.window(of: appElement)
        let title = window.flatMap { AXSnapshot.string($0, kAXTitleAttribute) } ?? ""
        let field = Self.read(node: node, pid: pid, bundle: bundle, window: title)
        if field.secure {
            show(state: "error", text: "Polly never writes in password fields.")
            return
        }
        if Set(denyApps().map { $0.lowercased() }).contains(bundle.lowercased()) || Set(denyApps().map { $0.lowercased() }).contains(name.lowercased()) {
            show(state: "error", text: "Polly does not read \(name). It is on your list of apps Polly never reads.")
            return
        }
        guard Self.takesText(node) else {
            show(state: "error", text: "This is not a field Polly can write in.")
            return
        }
        let id = UUID().uuidString
        pending = Pending(id: id, field: field, pid: pid, app: name, caret: Self.caret(node))
        draft = nil
        show(state: "thinking", text: "")
        let value = AXSnapshot.string(node, kAXValueAttribute) ?? ""
        let around = window.map { Self.around($0, skipping: value) } ?? ""
        sendToBackend([
            "type": "local.fill", "id": id, "app": name, "bundle": bundle, "window": title, "around": around,
            "field": [
                "role": field.role, "subrole": AXSnapshot.string(node, kAXSubroleAttribute) ?? "", "label": field.label,
                "placeholder": AXSnapshot.string(node, kAXPlaceholderValueAttribute) ?? "",
                "help": AXSnapshot.string(node, kAXHelpAttribute) ?? "", "value": String(value.prefix(2000)), "secure": false,
            ],
        ])
        watchApp()
        timeout?.cancel()
        timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(60))
            guard !Task.isCancelled, let self, self.pending?.id == id else { return }
            if self.draft == nil { self.show(state: "error", text: "The draft took too long. Try again.") }
            self.close(silently: self.draft == nil)
        }
    }

    // MARK: - The draft

    func received(_ message: [String: Any]) {
        guard let pending, message["id"] as? String == pending.id else { return }
        if let text = message["text"] as? String, !text.isEmpty {
            draft = text
            show(state: "draft", text: text, extra: ["usedMemory": message["usedMemory"] as? Bool ?? false])
            installTap()
        } else {
            let why: String = switch message["error"] as? String ?? "" {
            case "secure": "Polly never writes in password fields."
            case "denied": "This app is on your list of apps Polly never reads."
            case "not-a-field": "This is not a field Polly can write in."
            case "nothing": "Nothing to write here yet."
            case "off": "Private Intelligence is off."
            default: "The draft did not work this time. Try again."
            }
            show(state: "error", text: why)
            self.pending = nil
            stopWatching()
        }
    }

    // MARK: - Tab and Esc

    func accept() async {
        guard let pending, let draft else { return }
        removeTap()
        let appElement = AXUIElementCreateApplication(pending.pid)
        let node = AXSnapshot.element(appElement, kAXFocusedUIElementAttribute)
        let title = WorkApp.window(of: appElement).flatMap { AXSnapshot.string($0, kAXTitleAttribute) } ?? ""
        let now = node.map { Self.read(node: $0, pid: pending.pid, bundle: pending.field.bundle, window: title) }
        let frontPid = WorkApp.current?.processIdentifier
        let verdict = frontPid == pending.pid ? FillGuard.check(before: pending.field, now: now, denyApps: denyApps()) : .changed
        guard verdict == .ok, let node else {
            show(state: "error", text: verdict == .secure ? "Polly never writes in password fields." : "The field changed, so Polly did not fill it.")
            log(pending, draft, outcome: verdict.rawValue)
            self.pending = nil
            stopWatching()
            return
        }
        show(state: "filling", text: draft)
        let ok = await AXActions.insert(draft, into: AXActions.describe(node))
        log(pending, draft, outcome: ok ? "ok" : "failed")
        show(state: ok ? "done" : "error", text: ok ? "" : "Polly could not write in this field.")
        self.pending = nil
        self.draft = nil
        stopWatching()
    }

    func close(silently: Bool = false) {
        removeTap()
        timeout?.cancel()
        stopWatching()
        pending = nil
        draft = nil
        if !silently { send(["type": "companion.local.fill", "state": "closed"]) }
    }

    private func log(_ pending: Pending, _ text: String, outcome: String) {
        let hash = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        sendToBackend(["type": "local.fill.applied", "app": pending.app, "length": text.count, "sha256": hash, "outcome": outcome])
    }

    // MARK: - The page

    private func show(state: String, text: String, extra: [String: Any] = [:]) {
        var message: [String: Any] = ["type": "companion.local.fill", "state": state, "text": text]
        if let pending {
            message["app"] = pending.app
            if let rect = pageRect(pending.field.frame) { message["rect"] = rect }
            if let caret = pending.caret, let rect = pageRect(caret) { message["caret"] = rect }
        }
        for (k, v) in extra { message[k] = v }
        send(message)
    }

    /// A global top-left frame in the overlay page's points (the page covers one display).
    private func pageRect(_ f: [Double]) -> [String: Double]? {
        guard f.count == 4, let display = displayFrame(), let primary = NSScreen.screens.first else { return nil }
        let top = primary.frame.height - display.maxY
        return ["x": f[0] - display.minX, "y": f[1] - top, "w": f[2], "h": f[3]]
    }

    // MARK: - Reading the field

    static func read(node: AXUIElement, pid: pid_t, bundle: String, window: String) -> FillField {
        FillField(pid: pid, bundle: bundle, window: window,
                  role: AXSnapshot.string(node, kAXRoleAttribute) ?? "",
                  label: AXSnapshotCaps.clip(AXSnapshot.label(node)),
                  frame: AXSnapshot.frame(node) ?? [],
                  secure: AXSnapshot.isSecure(node))
    }

    /// The bounds of the selection (a zero-length range is the caret), from accessibility.
    static func caret(_ node: AXUIElement) -> [Double]? {
        var raw: CFTypeRef?
        guard AXUIElementCopyAttributeValue(node, kAXSelectedTextRangeAttribute as CFString, &raw) == .success, let raw else { return nil }
        var bounds: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(node, kAXBoundsForRangeParameterizedAttribute as CFString, raw, &bounds) == .success,
              let bounds, CFGetTypeID(bounds) == AXValueGetTypeID() else { return nil }
        var rect = CGRect.zero
        // swiftlint:disable:next force_cast
        guard AXValueGetValue(bounds as! AXValue, .cgRect, &rect), rect.height > 0, rect.height < 200,
              [rect.minX, rect.minY, rect.width, rect.height].allSatisfy(\.isFinite) else { return nil }
        return [Double(rect.minX), Double(rect.minY), Double(max(rect.width, 1)), Double(rect.height)]
    }

    static func takesText(_ node: AXUIElement) -> Bool {
        let role = AXSnapshot.string(node, kAXRoleAttribute) ?? ""
        if ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField", "AXWebArea"].contains(role) { return true }
        return AXActions.canSet(node, kAXValueAttribute) || AXActions.canSet(node, kAXSelectedTextAttribute)
    }

    /// The window's readable text around the field, newest last, without the field's own text and
    /// without secure fields.
    static func around(_ window: AXUIElement, skipping own: String) -> String {
        let tree = AXSnapshot.read(window: window)
        var lines: [String] = []
        for e in tree.elements where !e.secure {
            let parts = [e.label, e.value].filter { !$0.isEmpty && $0 != own }
            guard !parts.isEmpty else { continue }
            let line = parts.joined(separator: ": ")
            if lines.last != line { lines.append(line) }
        }
        let text = lines.joined(separator: "\n")
        return String(text.suffix(aroundChars))
    }

    // MARK: - The consuming key tap (only while a draft is shown)

    private func installTap() {
        guard tap == nil else { return }
        let mask: CGEventMask = 1 << CGEventType.keyDown.rawValue
        guard let port = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
                                           eventsOfInterest: mask, callback: fillTapCallback,
                                           userInfo: Unmanaged.passUnretained(self).toOpaque()) else { return }
        tap = port
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, port, 0)
        tapSource = source
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
    }

    private func removeTap() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        if let tapSource { CFRunLoopRemoveSource(CFRunLoopGetMain(), tapSource, .commonModes) }
        tap = nil
        tapSource = nil
    }

    /// From the tap: true when the key is taken (Tab, Esc), false when it goes on to the app.
    fileprivate func key(code: Int64, flags: CGEventFlags) -> Bool {
        let mods: CGEventFlags = [.maskCommand, .maskControl, .maskAlternate, .maskShift]
        guard draft != nil else { return false }
        if code == 48, flags.intersection(mods).isEmpty {
            Task { await accept() }
            return true
        }
        if code == 53 {
            close()
            return true
        }
        // The user typed on: the card goes, the key reaches the field.
        close()
        return false
    }

    fileprivate func reenable() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
    }

    // MARK: - The app changes

    private func watchApp() {
        guard activation == nil else { return }
        activation = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] note in
            let pid = (note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.processIdentifier
            MainActor.assumeIsolated {
                guard let self, let pending = self.pending, pid != pending.pid, pid != ProcessInfo.processInfo.processIdentifier else { return }
                self.close()
            }
        }
    }

    private func stopWatching() {
        if let activation { NSWorkspace.shared.notificationCenter.removeObserver(activation) }
        activation = nil
    }
}

private func fillTapCallback(proxy: CGEventTapProxy, type: CGEventType, event: CGEvent, refcon: UnsafeMutableRawPointer?) -> Unmanaged<CGEvent>? {
    guard let refcon else { return Unmanaged.passUnretained(event) }
    let controller = Unmanaged<FillController>.fromOpaque(refcon).takeUnretainedValue()
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
        MainActor.assumeIsolated { controller.reenable() }
        return Unmanaged.passUnretained(event)
    }
    guard type == .keyDown else { return Unmanaged.passUnretained(event) }
    let code = event.getIntegerValueField(.keyboardEventKeycode)
    let flags = event.flags
    let taken = MainActor.assumeIsolated { controller.key(code: code, flags: flags) }
    return taken ? nil : Unmanaged.passUnretained(event)
}
