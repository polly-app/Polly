import Foundation

/// How careful an op needs to be.
public enum RiskClass: String, Sendable, Equatable {
    case allow, ask, deny
}

/// One action the backend asks for, as the app itself reads it: the label and the secure flag come
/// from the real element, the bundle from the real front app.
public struct RiskAction: Sendable, Equatable {
    public var op: String
    public var app: String
    public var bundle: String
    public var label: String
    public var text: String
    public var keys: String
    public var secure: Bool
    public var point: Bool

    public init(op: String, app: String = "", bundle: String = "", label: String = "", text: String = "",
                keys: String = "", secure: Bool = false, point: Bool = false) {
        self.op = op; self.app = app; self.bundle = bundle; self.label = label
        self.text = text; self.keys = keys; self.secure = secure; self.point = point
    }
}

public struct RiskContext: Sendable, Equatable {
    /// An action in this app already ran this session (the user allowed the app).
    public var appAllowed: Bool
    public var denyApps: [String]

    public init(appAllowed: Bool = false, denyApps: [String] = []) {
        self.appAllowed = appAllowed
        self.denyApps = denyApps
    }
}

public struct RiskResult: Sendable, Equatable {
    public let cls: RiskClass
    /// A short, stable word. The fixture pins it, so Swift says what Python says.
    public let why: String
}

/// `risk(action, context)`: allow, ask or deny. The mirror of `companion/risk.py` (the authority);
/// both run `PollyTests/Fixtures/companion_risk.json`. Change a rule in both, and in the fixture.
public enum RiskGuard {
    static let classes: [String: RiskClass] = [
        "snapshot": .allow, "click": .ask, "type": .ask, "press": .ask,
        "scroll": .ask, "select": .ask, "open_app": .ask,
    ]

    static let danger = [
        "send", "post", "buy", "purchase", "pay", "delete", "remove", "erase", "trash", "submit",
        "publish", "order", "checkout", "transfer", "install", "uninstall", "overwrite", "reset",
        "format", "sign in", "sign up", "sign out", "log in", "log out", "login", "logout",
        "place order", "empty trash", "replace all",
    ]
    static let shellApps: Set<String> = [
        "com.apple.terminal", "com.googlecode.iterm2", "dev.warp.warp-stable", "net.kovidgoyal.kitty",
        "com.mitchellh.ghostty", "org.alacritty", "com.github.wez.wezterm",
    ]
    static let shellNames: Set<String> = ["terminal", "iterm", "iterm2", "warp", "kitty", "ghostty", "alacritty", "wezterm"]
    static let sendsOnReturn: Set<String> = [
        "com.apple.mail", "com.apple.mobilesms", "com.tinyspeck.slackmacgap", "com.microsoft.teams2",
        "com.microsoft.outlook", "com.hnc.discord", "ru.keepcoder.telegram", "net.whatsapp.whatsapp",
        "org.whispersystems.signal-desktop", "com.apple.ichat", "com.readdle.smartemail-mac",
        "com.apple.safari", "com.google.chrome", "com.microsoft.edgemac", "com.brave.browser",
        "org.mozilla.firefox", "company.thebrowser.browser",
    ]
    static let settingsApps: Set<String> = ["com.apple.systempreferences", "com.apple.systemsettings"]
    static let keyAliases = [
        "command": "cmd", "meta": "cmd", "super": "cmd", "enter": "return", "backspace": "delete",
        "del": "delete", "control": "ctrl", "option": "alt", "opt": "alt",
    ]

    /// Class lookup by op alone (the old skeleton). An op the table does not know is asked about.
    public static func classOf(op: String) -> RiskClass {
        classes[op] ?? .ask
    }

    /// a-z and 0-9 runs joined by one space, with a space at both ends (as `words` in risk.py).
    static func words(_ text: String) -> String {
        var out: [String] = []
        var cur = ""
        for s in text.lowercased().unicodeScalars {
            if (97...122).contains(s.value) || (48...57).contains(s.value) {
                cur.unicodeScalars.append(s)
            } else if !cur.isEmpty {
                out.append(cur)
                cur = ""
            }
        }
        if !cur.isEmpty { out.append(cur) }
        return " " + out.joined(separator: " ") + " "
    }

    /// A key press that puts something into the focused field: one character, Cmd + V, or Return.
    /// Refused in a secure field like typing. Mirrors `types_into_field` in `risk.py`.
    public static func typesIntoField(_ keys: String) -> Bool {
        let parts = normalKeys(keys)
        return keys.trimmingCharacters(in: .whitespacesAndNewlines).count == 1 || parts == ["return"]
            || (parts.contains("cmd") && parts.contains("v"))
    }

    public static func hasDanger(_ label: String) -> Bool {
        let padded = words(label)
        return danger.contains { padded.contains(" \($0) ") }
    }

    public static func normalKeys(_ keys: String) -> [String] {
        keys.replacingOccurrences(of: "⌘", with: "cmd+").replacingOccurrences(of: "↩", with: "return")
            .split(separator: "+", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
            .filter { !$0.isEmpty }
            .map { keyAliases[$0] ?? $0 }
    }

    static func onDenyList(_ a: RiskAction, _ deny: [String]) -> Bool {
        let denied = Set(deny.map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }).subtracting([""])
        let ids = Set([a.app, a.bundle].map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }).subtracting([""])
        if !ids.isDisjoint(with: denied) { return true }
        // An app opened by name has no bundle id yet; the app checks the real one before it opens.
        let flat = String(a.app.lowercased().filter { $0.isLetter || $0.isNumber })
        guard a.bundle.isEmpty, flat.count >= 4 else { return false }
        return denied.contains { $0.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: "-", with: "").contains(flat) }
    }

    public static func risk(_ a: RiskAction, _ c: RiskContext) -> RiskResult {
        if a.op == "snapshot" { return RiskResult(cls: .allow, why: "read") }
        guard ["click", "type", "press", "scroll", "select", "open_app"].contains(a.op) else {
            return RiskResult(cls: .ask, why: "unknown-op")
        }
        if onDenyList(a, c.denyApps) { return RiskResult(cls: .deny, why: "deny-app") }
        if a.secure { return RiskResult(cls: .deny, why: "secure-field") }
        let bundle = a.bundle.lowercased()
        if shellApps.contains(bundle) || shellNames.contains(a.app.trimmingCharacters(in: .whitespaces).lowercased()) {
            return RiskResult(cls: .ask, why: "shell")
        }
        if settingsApps.contains(bundle) { return RiskResult(cls: .ask, why: "settings") }
        if (a.op == "click" || a.op == "select") && hasDanger(a.label) { return RiskResult(cls: .ask, why: "consequence") }
        // A click on something with no label (a point, or an unnamed element) is a guess.
        if a.op == "click" && a.label.isEmpty { return RiskResult(cls: .ask, why: "unseen-target") }
        if a.op == "type", let last = a.text.unicodeScalars.last, last == "\n" || last == "\r", sendsOnReturn.contains(bundle) {
            return RiskResult(cls: .ask, why: "sends")
        }
        if a.op == "press" {
            let keys = normalKeys(a.keys)
            if keys.contains("cmd") && ["return", "q", "delete"].contains(where: keys.contains) {
                return RiskResult(cls: .ask, why: "key-consequence")
            }
            if keys == ["return"] && sendsOnReturn.contains(bundle) { return RiskResult(cls: .ask, why: "sends") }
        }
        if !c.appAllowed { return RiskResult(cls: .ask, why: "new-app") }
        return RiskResult(cls: .allow, why: "ok")
    }
}
