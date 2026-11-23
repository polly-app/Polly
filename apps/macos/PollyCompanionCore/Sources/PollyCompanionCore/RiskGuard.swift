import Foundation

/// How careful an op needs to be.
public enum RiskClass: String, Sendable, Equatable {
    case allow, ask, deny
}

/// Class lookup only. shortcut: a skeleton, so every op that does something is `ask`; M10 adds the
/// table (labels, apps, secure fields) and the fixture `companion_risk.json`. Mirrors
/// `OP_CLASSES` in `companion/native.py`.
public enum RiskGuard {
    static let classes: [String: RiskClass] = [
        "snapshot": .allow, "click": .ask, "type": .ask, "press": .ask,
        "scroll": .ask, "select": .ask, "open_app": .ask,
    ]

    /// An op the table does not know is asked about.
    public static func classOf(op: String) -> RiskClass {
        classes[op] ?? .ask
    }
}
