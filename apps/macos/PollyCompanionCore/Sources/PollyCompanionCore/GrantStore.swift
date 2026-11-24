import CryptoKit
import Foundation

/// What a grant check says. The raw values are the strings in `Fixtures/companion_grants.json`.
public enum GrantResult: String, Sendable, Equatable {
    case ok
    case noGrant = "no-grant"
    case used
    case expired
    case wrongDigest = "wrong-digest"
    case wrongApp = "wrong-app"
}

/// The grants the user's Allow presses made. One use, 60 s, tied to the action digest and the app.
/// Only the app's own `messageHandlers.polly` path calls `mint`; the backend cannot. Mirrored by
/// `GrantStore` in `backend/src/polly_backend/companion/native.py`; both run the same fixture.
public struct GrantStore: Sendable {
    public static let ttlMs: Double = 60_000

    private struct Grant {
        let digest: String
        let app: String
        let mintedMs: Double
        var used = false
    }

    private var grants: [String: Grant] = [:]
    private let ttlMs: Double

    public init(ttlMs: Double = GrantStore.ttlMs) {
        self.ttlMs = ttlMs
    }

    public mutating func mint(askId: String, digest: String, app: String, nowMs: Double) {
        grants[askId] = Grant(digest: digest, app: app, mintedMs: nowMs)
    }

    /// `.ok` spends the grant. A wrong digest or app leaves it for the right action.
    public mutating func use(askId: String, digest: String, app: String, nowMs: Double) -> GrantResult {
        guard var grant = grants[askId] else { return .noGrant }
        if grant.used { return .used }
        if nowMs - grant.mintedMs >= ttlMs { return .expired }
        if grant.digest != digest { return .wrongDigest }
        if grant.app != app { return .wrongApp }
        grant.used = true
        grants[askId] = grant
        return .ok
    }

    /// Drops grants that can no longer be used (call now and then; keeps the table small).
    public mutating func prune(nowMs: Double) {
        grants = grants.filter { !$0.value.used && nowMs - $0.value.mintedMs < ttlMs }
    }

    /// SHA-256 of `op|app|target`, lower-case hex: the same string `action_digest` makes.
    public static func digest(op: String, app: String, target: String) -> String {
        SHA256.hash(data: Data("\(op)|\(app)|\(target)".utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

/// The target string of an action, built from what the app itself sees (the real element's label,
/// the args it received), never from the backend's own `target`. Mirrors `target_of` in
/// `backend/src/polly_backend/companion/native.py`; both run `targets` in `companion_grants.json`.
public enum GrantTarget {
    public static func of(op: String, args: [String: Any], label: String) -> String {
        let el = args["el"] as? String
        switch op {
        case "open_app":
            return args["name"] as? String ?? ""
        case "press":
            return args["keys"] as? String ?? ""
        case "click" where el == nil:
            func floored(_ key: String) -> Int {
                let v = (args[key] as? NSNumber)?.doubleValue ?? 0
                return v.isFinite ? Int(max(-1e9, min(1e9, v)).rounded(.down)) : 0
            }
            return "point \(floored("x")),\(floored("y"))"
        case "type":
            let text = args["text"] as? String ?? ""
            let hash = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined().prefix(12)
            let whereTo = label.isEmpty ? (el ?? "the focused field") : label
            return "\(whereTo) (\(text.unicodeScalars.count) characters) #\(hash)"
        default:
            return label.isEmpty ? (el ?? "") : label
        }
    }
}
