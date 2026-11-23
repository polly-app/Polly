import CryptoKit
import Foundation

/// What Polly did on the Mac, one JSON line each, in `companion/actions-app.jsonl` next to the
/// backend's own log (requirement 5.3). It keeps the op, the app, the element's label, and for
/// typing only the length and a SHA-256 of the text. It never keeps what was typed. The folder goes
/// with "Delete my companion data".
/// shortcut: the file only grows, and the folder is the default data folder (a `POLLY_DATA_DIR`
/// override changes only the backend's log). Trim and follow the override when logs get large.
enum ActionLog {
    static let url: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return base.appendingPathComponent("Polly/companion/actions-app.jsonl")
    }()

    static func sha256(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// The entry for one action. Typed text becomes `length` and `sha256`; `keys` are kept only when
    /// they are a shortcut or a named key, a single character is typing and is hashed.
    static func entry(op: String, app: String, label: String, text: String?, keys: String?, outcome: String) -> [String: Any] {
        var out: [String: Any] = ["t": Date().timeIntervalSince1970, "op": op, "app": app, "outcome": outcome]
        if !label.isEmpty { out["label"] = String(label.prefix(60)) }  // a label can be screen text: capped
        if let text, !text.isEmpty {
            out["length"] = text.count
            out["sha256"] = sha256(text)
        }
        if let keys, !keys.isEmpty {
            if keys.count == 1 {
                out["length"] = 1
                out["sha256"] = sha256(keys)
            } else {
                out["keys"] = keys
            }
        }
        return out
    }

    static func write(_ entry: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: entry), var line = String(data: data, encoding: .utf8) else { return }
        line += "\n"
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            if let handle = try? FileHandle(forWritingTo: url) {
                defer { try? handle.close() }
                _ = try? handle.seekToEnd()
                try handle.write(contentsOf: Data(line.utf8))
            } else {
                try Data(line.utf8).write(to: url)
            }
        } catch {
            NSLog("companion: the action log could not be written")
        }
    }
}
