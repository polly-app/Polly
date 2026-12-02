import Foundation

/// Private Intelligence: the check before a fill's draft goes into the field (requirement 11.6).
///
/// The draft is put in only if the field the user pressed Tab in is the field it was written for:
/// the same app, the same window, the same element (role, label and position), and the field is not
/// secure and its app is not on the deny list. The press itself is the user's approval (D3), so the
/// check is all that stands between a stale draft and the wrong field. Pure, so it runs on
/// `PollyTests/Fixtures/fill_guard_cases.json`.
public struct FillField: Sendable, Equatable, Codable {
    public var pid: Int32
    public var bundle: String
    public var window: String
    public var role: String
    public var label: String
    /// The field's frame in global points, `[x, y, w, h]`; empty when the app does not say.
    public var frame: [Double]
    public var secure: Bool

    public init(pid: Int32, bundle: String, window: String, role: String, label: String, frame: [Double], secure: Bool) {
        self.pid = pid
        self.bundle = bundle
        self.window = window
        self.role = role
        self.label = label
        self.frame = frame
        self.secure = secure
    }
}

public enum FillVerdict: String, Sendable, Equatable, Codable {
    case ok
    case secure
    case denied
    case changed
    case missing
}

public enum FillGuard {
    /// How far a field may move (a window that scrolled a little, a growing reply box) and still be
    /// the same field.
    public static let slack: Double = 24

    public static func check(before: FillField, now: FillField?, denyApps: [String]) -> FillVerdict {
        guard let now else { return .missing }
        if now.secure || before.secure { return .secure }
        let deny = Set(denyApps.map { $0.lowercased() })
        if deny.contains(now.bundle.lowercased()) { return .denied }
        guard now.pid == before.pid, now.bundle == before.bundle, now.window == before.window,
              now.role == before.role, now.label == before.label else { return .changed }
        if before.frame.count == 4, now.frame.count == 4 {
            // The top left corner stays put; the size may grow as the user types.
            if abs(before.frame[0] - now.frame[0]) > slack || abs(before.frame[1] - now.frame[1]) > slack { return .changed }
        }
        return .ok
    }
}
