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
        return [Double(p.x), Double(p.y), Double(s.width), Double(s.height)]
    }

    static func isSecure(_ element: AXUIElement) -> Bool {
        let role = string(element, kAXRoleAttribute) ?? ""
        let subrole = string(element, kAXSubroleAttribute) ?? ""
        return secureRoles.contains(role) || secureRoles.contains(subrole)
    }

    /// The selected text of the focused element, unless that element is a secure field.
    static func selection(app: AXUIElement) -> (text: String, focusedSecure: Bool) {
        guard let focused = element(app, kAXFocusedUIElementAttribute) else { return ("", false) }
        if isSecure(focused) { return ("", true) }
        return (AXSnapshotCaps.clip(string(focused, kAXSelectedTextAttribute) ?? ""), false)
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
                let label = string(node, kAXTitleAttribute) ?? string(node, kAXDescriptionAttribute) ?? ""
                // The value is asked for only when the field is not secure.
                let value = secure ? "" : (string(node, kAXValueAttribute) ?? "")
                return .init(role: role, label: label, value: value, secure: secure, frame: frame(node))
            },
            nowMs: {
                let d = origin.duration(to: clock.now).components
                return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
            })
    }

    static func wire(_ e: AXSnapshotCaps.Element) -> [String: Any] {
        var out: [String: Any] = ["role": e.role, "label": e.label, "value": e.value, "secure": e.secure, "depth": e.depth]
        if let frame = e.frame { out["frame"] = frame }
        return out
    }
}
