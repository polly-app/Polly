import AppKit
import ApplicationServices
import PollyCompanionCore

/// Finds the element an action names and does the action through accessibility (AX first). The
/// ids are the ones `snapshot` handed out: the front window's tree walked in the same order, with
/// the same caps, numbered e1, e2, ... in that order.
@MainActor
enum AXActions {
    struct Found {
        let node: AXUIElement
        let label: String
        let secure: Bool
        let frame: [Double]?
    }

    /// The nodes of the work app's window (`WorkApp`) in `snapshot`'s order.
    static func numbered(pid: pid_t) -> [AXUIElement] {
        let app = AXUIElementCreateApplication(pid)
        // The same window `snapshot` read, so the ids line up.
        guard let window = WorkApp.window(of: app) else { return [] }
        AXUIElementSetMessagingTimeout(window, 0.1)
        var nodes: [AXUIElement] = []
        let clock = ContinuousClock()
        let origin = clock.now
        let result = AXSnapshotCaps.walk(
            root: window,
            children: { AXSnapshot.children($0) },
            read: { node in
                nodes.append(node)
                let secure = AXSnapshot.isSecure(node)
                return .init(role: "", label: "", value: "", secure: secure, frame: nil)
            },
            nowMs: {
                let d = origin.duration(to: clock.now).components
                return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
            })
        // The walk reads a node and may then refuse it at a cap: keep only the ones it numbered.
        return Array(nodes.prefix(result.elements.count))
    }

    static func find(_ id: String, pid: pid_t) -> Found? {
        guard id.hasPrefix("e"), let n = Int(id.dropFirst()), n >= 1 else { return nil }
        let nodes = numbered(pid: pid)
        guard n <= nodes.count else { return nil }
        return describe(nodes[n - 1])
    }

    static func describe(_ node: AXUIElement) -> Found {
        let label = AXSnapshot.string(node, kAXTitleAttribute) ?? AXSnapshot.string(node, kAXDescriptionAttribute) ?? ""
        return Found(node: node, label: AXSnapshotCaps.clip(label), secure: AXSnapshot.isSecure(node), frame: AXSnapshot.frame(node))
    }

    static func focused(pid: pid_t) -> Found? {
        AXSnapshot.element(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute).map(describe)
    }

    static func center(_ frame: [Double]?) -> CGPoint? {
        guard let f = frame, f.count == 4, f[2] > 0, f[3] > 0 else { return nil }
        return CGPoint(x: f[0] + f[2] / 2, y: f[1] + f[3] / 2)
    }

    /// AXPress, or a click on the element's centre when it has no press action.
    static func press(_ found: Found) -> Bool {
        if AXUIElementPerformAction(found.node, kAXPressAction as CFString) == .success { return true }
        guard let point = center(found.frame) else { return false }
        EventSynth.click(at: point)
        return true
    }

    /// Puts text at the caret: focus the field, then set its selected text (which inserts), and
    /// paste when the field does not take that. Never called for a secure field.
    ///
    /// A table is typed into, not pasted into (see below). Only what the app says can be set is set. Setting the selected text of Numbers' table (which
    /// it does not allow) raised an exception inside the accessibility client and crashed Polly.
    /// Some fields say yes and do nothing: Mail's reply box (a web area) accepts the selected text
    /// and stays empty. So a web area is always pasted into, and any other field must show the text
    /// in its value afterwards, or it is pasted into too.
    static func insert(_ text: String, into found: Found) async -> Bool {
        guard !found.secure else { return false }
        let role = AXSnapshot.string(found.node, kAXRoleAttribute) ?? ""
        // A table (Numbers): typing goes into the selected cell, where "=" opens the formula editor
        // and the user presses Return to keep it. Its focus is left alone: focusing the table selects
        // it as an object and drops the cell, and a paste then lands as a text box on the canvas.
        if role == "AXTable" {
            // The press on Polly's card or its Allow card has just ended: let the app settle so the
            // first key (the "=" that opens the formula editor) reaches the cell.
            try? await Task.sleep(for: .milliseconds(300))
            await EventSynth.type(text)
            return true
        }
        if canSet(found.node, kAXFocusedAttribute) {
            AXUIElementSetAttributeValue(found.node, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        }
        if role != "AXWebArea", canSet(found.node, kAXSelectedTextAttribute) {
            let before = AXSnapshot.string(found.node, kAXValueAttribute)
            if AXUIElementSetAttributeValue(found.node, kAXSelectedTextAttribute as CFString, text as CFString) == .success {
                try? await Task.sleep(for: .milliseconds(80))
                let after = AXSnapshot.string(found.node, kAXValueAttribute)
                // A field whose value cannot be read is trusted; one that can must show a change.
                if before == nil && after == nil || after != before { return true }
            }
        }
        await EventSynth.paste(text)
        return true
    }

    static func canSet(_ node: AXUIElement, _ attribute: String) -> Bool {
        var settable: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(node, attribute as CFString, &settable) == .success && settable.boolValue
    }

    static func select(_ found: Found, start: Int, length: Int) -> Bool {
        var range = CFRange(location: start, length: length)
        guard let value = AXValueCreate(.cfRange, &range) else { return false }
        guard canSet(found.node, kAXSelectedTextRangeAttribute) else { return false }
        return AXUIElementSetAttributeValue(found.node, kAXSelectedTextRangeAttribute as CFString, value) == .success
    }

    // MARK: - Undo

    /// The front app's Edit > Undo menu item, when it exists and is enabled.
    static func undoItem(pid: pid_t) -> AXUIElement? {
        let app = AXUIElementCreateApplication(pid)
        guard let bar = AXSnapshot.element(app, kAXMenuBarAttribute) else { return nil }
        for top in AXSnapshot.children(bar) where AXSnapshot.string(top, kAXTitleAttribute) == "Edit" {
            guard let menu = AXSnapshot.children(top).first else { continue }
            for item in AXSnapshot.children(menu) {
                guard AXSnapshot.string(item, kAXTitleAttribute)?.hasPrefix("Undo") == true else { continue }
                var enabled: CFTypeRef?
                if AXUIElementCopyAttributeValue(item, kAXEnabledAttribute as CFString, &enabled) == .success, enabled as? Bool == true {
                    return item
                }
            }
        }
        return nil
    }

    // MARK: - Apps

    static func appURL(named name: String) -> URL? {
        // A name is a name: no path, no escape.
        guard !name.isEmpty, !name.contains("/"), !name.contains("..") else { return nil }
        let dirs = ["/Applications", "/System/Applications", "/System/Applications/Utilities",
                    "/Applications/Utilities", NSHomeDirectory() + "/Applications"]
        for dir in dirs {
            let url = URL(fileURLWithPath: dir).appendingPathComponent(name + ".app")
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }
        return NSWorkspace.shared.runningApplications
            .first { $0.localizedName?.caseInsensitiveCompare(name) == .orderedSame }?.bundleURL
    }
}
