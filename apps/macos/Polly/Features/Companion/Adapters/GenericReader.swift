import AppKit
import ApplicationServices
import CryptoKit
import PollyCompanionCore

/// What the backend's adapter config says to look for (`GET /companion/suggest/adapters`,
/// `Adapter.spec()` in `companion/adapters/__init__.py`). The reader holds no policy: it extracts
/// the facts the config names and nothing else.
struct AdapterSpec {
    let id: String
    let bundles: [String]
    let host: String
    let titlePattern: String
    let browser: Bool
    let triggers: [String]
    let reads: [String]

    init?(_ json: [String: Any]) {
        guard let id = json["id"] as? String, json["enabled"] as? Bool == true else { return nil }
        self.id = id
        bundles = (json["bundles"] as? [String] ?? []).map { $0.lowercased() }
        host = (json["host"] as? String ?? "").lowercased()
        titlePattern = json["title"] as? String ?? ""
        browser = json["browser"] as? Bool ?? false
        triggers = json["triggers"] as? [String] ?? []
        reads = json["reads"] as? [String] ?? []
    }

    /// The same match as `Adapter.matches`: a bundle id, or a browser site by host and title.
    func matches(bundle: String, host siteHost: String, title: String) -> Bool {
        if bundles.contains(bundle.lowercased()) { return true }
        guard !host.isEmpty, hostMatches(siteHost) else { return false }
        if titlePattern.isEmpty { return true }
        return title.range(of: titlePattern, options: [.regularExpression, .caseInsensitive]) != nil
    }

    private func hostMatches(_ siteHost: String) -> Bool {
        let h = siteHost.lowercased()
        if host.hasPrefix("*.") { return h.hasSuffix(String(host.dropFirst(1))) && h != String(host.dropFirst(2)) }
        return h == host
    }
}

/// Extracts the named facts from the front app's accessibility tree. Each fact is capped (the
/// backend caps again). Secure fields give nothing. Nothing is written anywhere.
/// shortcut: roles and labels are guesses that need a Mac check per app (Mail, Calendar); an app
/// that needs more gets its own named reader.
@MainActor
enum GenericReader {
    private static let textRoles: Set<String> = ["AXStaticText", "AXTextArea", "AXWebArea"]
    private static let valueCap = 2000

    /// The host of the window's page (`AXDocument`), for a browser window. Empty when unknown.
    static func host(of window: AXUIElement?) -> String {
        guard let window, let doc = AXSnapshot.string(window, kAXDocumentAttribute), let url = URL(string: doc) else { return "" }
        return url.host?.lowercased() ?? ""
    }

    static func facts(for spec: AdapterSpec, appElement: AXUIElement, window: AXUIElement?, title: String) -> [String: String] {
        var out: [String: String] = [:]
        let selection = AXSnapshot.selection(app: appElement, limit: valueCap)
        let tree = window.map { AXSnapshot.read(window: $0) }
        let elements = tree?.elements ?? []
        for name in spec.reads {
            switch name {
            case "title", "subject": out[name] = title
            case "selection": if !selection.focusedSecure { out[name] = selection.text }
            case "body":
                out[name] = join(elements.filter { textRoles.contains($0.role) && !$0.secure }.map(\.value))
            case "sender":
                out[name] = elements.first { $0.label.lowercased().hasPrefix("from") }.map(\.value) ?? ""
            case "events":
                out[name] = join(elements.filter { $0.role == "AXButton" || $0.role == "AXStaticText" }.map(\.label).filter { !$0.isEmpty }.prefix(20).map { $0 })
            case "notes":
                out[name] = elements.first { $0.label.lowercased().contains("notes") }.map(\.value) ?? ""
            case "cell": out[name] = SheetsReader.cell(app: appElement, elements: elements)
            default: break  // `field` is sent as `focusedField`
            }
        }
        return out.filter { !$0.value.isEmpty }.mapValues { String($0.prefix(valueCap)) }
    }

    private static func join(_ parts: [String]) -> String { parts.filter { !$0.isEmpty }.joined(separator: "\n") }

    /// The focused field as a signature, never its text: role, label, a hash of the value and
    /// whether it is empty. `secure: true` for a password field. nil when nothing is focused.
    /// The backend compares this at Apply: if it differs from the card's, the field changed.
    static func focusedField(app: AXUIElement) -> [String: Any]? {
        guard let focused = AXSnapshot.element(app, kAXFocusedUIElementAttribute) else { return nil }
        let secure = AXSnapshot.isSecure(focused)
        let value = secure ? "" : (AXSnapshot.string(focused, kAXValueAttribute) ?? "")
        return [
            "role": AXSnapshot.string(focused, kAXRoleAttribute) ?? "",
            // A table's label carries the selected cell, so Apply refuses once another cell is picked.
            "label": [AXSnapshot.label(focused), SheetsReader.address(focused: focused)].compactMap { $0 }.joined(separator: " "),
            "vh": hash(value),
            "empty": value.isEmpty,
            // Takes text: a reply box can be set, a message being read cannot. A table takes what
            // is typed into its selected cell.
            "editable": settable(focused) || SheetsReader.address(focused: focused) != nil,
            "secure": secure,
        ]
    }

    private static func settable(_ element: AXUIElement) -> Bool {
        var settable: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success && settable.boolValue
    }

    /// SHA-256 as lower-case hex, 12 characters: the same shape `field_sig` expects (it only compares).
    static func hash(_ text: String) -> String {
        String(SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined().prefix(12))
    }
}
