import AppKit
import ApplicationServices
import PollyCompanionCore

/// Reads one window's accessibility tree through `AXSnapshotCaps` (300 elements, depth 12, 200
/// characters a value, 20 KB, 400 ms). The value of a secure text field is never read: the role
/// is checked before `AXValue` is asked for.
@MainActor
enum AXSnapshot {
    /// Roles whose value is never read.
    private static let secureRoles: Set<String> = ["AXSecureTextField"]

    static func string(_ element: AXUIElement, _ attribute: String) -> String? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else { return nil }
        return value as? String
    }

    /// Title, else description, else placeholder (`AXSnapshotCaps.label`).
    static func label(_ node: AXUIElement) -> String {
        AXSnapshotCaps.label(
            title: string(node, kAXTitleAttribute), description: string(node, kAXDescriptionAttribute),
            placeholder: string(node, kAXPlaceholderValueAttribute))
    }

    static func element(_ element: AXUIElement, _ attribute: String) -> AXUIElement? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success,
              let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return (value as! AXUIElement)
    }

    static func children(_ element: AXUIElement) -> [AXUIElement] {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value) == .success else { return [] }
        return value as? [AXUIElement] ?? []
    }

    /// x, y, w, h in global points (top-left origin, the same space the overlay's guide uses).
    static func frame(_ element: AXUIElement) -> [Double]? {
        var pos: CFTypeRef?
        var size: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXPositionAttribute as CFString, &pos) == .success,
              AXUIElementCopyAttributeValue(element, kAXSizeAttribute as CFString, &size) == .success,
              let pos, let size else { return nil }
        var p = CGPoint.zero
        var s = CGSize.zero
        guard AXValueGetValue(pos as! AXValue, .cgPoint, &p), AXValueGetValue(size as! AXValue, .cgSize, &s) else { return nil }
        let f = [Double(p.x), Double(p.y), Double(s.width), Double(s.height)]
        // Numbers reports an element with an infinite size; such a frame places nothing.
        return f.allSatisfy(\.isFinite) ? f : nil
    }

    static func isSecure(_ element: AXUIElement) -> Bool {
        let role = string(element, kAXRoleAttribute) ?? ""
        let subrole = string(element, kAXSubroleAttribute) ?? ""
        return secureRoles.contains(role) || secureRoles.contains(subrole)
    }

    /// The selected text of the focused element, unless that element is a secure field.
    /// The focused element's selected text, cut to `limit` characters (the screen snapshot's 200 by
    /// default; a proactive reader asks for more, since a summary needs a long selection).
    static func selection(app: AXUIElement, limit: Int = AXSnapshotCaps.maxValueChars) -> (text: String, focusedSecure: Bool) {
        let clip = { (t: String) in String(String.UnicodeScalarView(t.unicodeScalars.prefix(limit))) }
        guard let focused = element(app, kAXFocusedUIElementAttribute) else { return ("", false) }
        if isSecure(focused) { return ("", true) }
        if let text = string(focused, kAXSelectedTextAttribute), !text.isEmpty { return (clip(text), false) }
        // A web view (Mail's message, a browser page) has no AXSelectedText: ask for the string of
        // its selected text-marker range instead.
        var range: CFTypeRef?
        var text: CFTypeRef?
        guard AXUIElementCopyAttributeValue(focused, "AXSelectedTextMarkerRange" as CFString, &range) == .success, let range,
              AXUIElementCopyParameterizedAttributeValue(focused, "AXStringForTextMarkerRange" as CFString, range, &text) == .success
        else { return ("", false) }
        return (clip(text as? String ?? ""), false)
    }

    static func read(window: AXUIElement) -> AXSnapshotCaps.Result {
        AXUIElementSetMessagingTimeout(window, 0.1)
        let clock = ContinuousClock()
        let origin = clock.now
        return AXSnapshotCaps.walk(
            root: window,
            children: { children($0) },
            read: { node in
                let role = string(node, kAXRoleAttribute) ?? ""
                let secure = isSecure(node)
                let label = AXSnapshot.label(node)
                // The value is asked for only when the field is not secure.
                let value = secure ? "" : (string(node, kAXValueAttribute) ?? "")
                return .init(role: role, label: label, value: value, secure: secure, frame: frame(node))
            },
            nowMs: {
                let d = origin.duration(to: clock.now).components
                return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
            })
    }

    static func bool(_ element: AXUIElement, _ attribute: String) -> Bool {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else { return false }
        return (value as? Bool) ?? false
    }

    /// The menu bar's titles, and the items of every menu open now (a menu bar menu and its open
    /// submenus, or a context menu): what a guide may point at outside the window. Each with its
    /// element, so a guide can follow it. Separators and items off screen are left out.
    static func menus(app: AXUIElement, limit: Int = 150) -> [(node: AXUIElement, role: String, label: String, frame: [Double])] {
        AXUIElementSetMessagingTimeout(app, 0.1)
        var out: [(node: AXUIElement, role: String, label: String, frame: [Double])] = []
        func add(_ node: AXUIElement) {
            guard out.count < limit, let f = frame(node), f[2] > 0, f[3] > 0 else { return }
            let role = string(node, kAXRoleAttribute) ?? ""
            let label = AXSnapshot.label(node)
            if role == "AXMenuItem", label.isEmpty { return }
            out.append((node, role, AXSnapshotCaps.clip(label), f))
        }
        func open(_ menu: AXUIElement, depth: Int) {
            for item in children(menu) {
                add(item)
                guard depth < 4, bool(item, kAXSelectedAttribute) else { continue }
                for sub in children(item) where string(sub, kAXRoleAttribute) == "AXMenu" { open(sub, depth: depth + 1) }
            }
        }
        if let bar = element(app, kAXMenuBarAttribute) {
            for item in children(bar) {
                add(item)
                guard bool(item, kAXSelectedAttribute) else { continue }
                for menu in children(item) where string(menu, kAXRoleAttribute) == "AXMenu" { open(menu, depth: 1) }
            }
        }
        // A context menu (or a pop-up button's list) hangs off the app itself while it is open.
        for child in children(app) where string(child, kAXRoleAttribute) == "AXMenu" { open(child, depth: 1) }
        return out
    }

    static func wire(_ e: AXSnapshotCaps.Element) -> [String: Any] {
        var out: [String: Any] = ["role": e.role, "label": e.label, "value": e.value, "secure": e.secure, "depth": e.depth]
        if let frame = e.frame { out["frame"] = frame }
        return out
    }
}
