import Foundation

/// Finds a guide's target again among the elements on screen now (the window, the menu bar and
/// any open menu). A target is remembered by what it is, not by where it came in the last walk:
/// its role, its name and where it was. Counting elements again would point at a different button
/// as soon as a dialog opened or the window's layout changed.
///
/// - With a name: the same role and the same name; of several, the nearest to where it was.
/// - Without a name (an icon, a slider): the same role, near where it was (`maxShift` points).
/// - Nothing that fits: `nil`, and the page says it lost the spot instead of pointing wrongly.
public enum TargetMatch {
    public struct Target: Sendable, Equatable {
        public let role: String
        public let label: String
        /// x, y, w, h in global points, when it was seen.
        public let frame: [Double]?

        public init(role: String, label: String, frame: [Double]?) {
            self.role = role
            self.label = label
            self.frame = frame
        }
    }

    public struct Candidate: Sendable, Equatable {
        public let role: String
        public let label: String
        public let frame: [Double]?

        public init(role: String, label: String, frame: [Double]?) {
            self.role = role
            self.label = label
            self.frame = frame
        }
    }

    /// How far an unnamed element may have moved and still be taken for the same one.
    public static let maxShift: Double = 48

    static func normalized(_ s: String) -> String {
        s.lowercased().split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    static func center(_ f: [Double]) -> (Double, Double) { (f[0] + f[2] / 2, f[1] + f[3] / 2) }

    static func distance(_ a: [Double]?, _ b: [Double]?) -> Double {
        guard let a, let b, a.count == 4, b.count == 4 else { return .infinity }
        let (ax, ay) = center(a)
        let (bx, by) = center(b)
        return ((ax - bx) * (ax - bx) + (ay - by) * (ay - by)).squareRoot()
    }

    static func onScreen(_ f: [Double]?) -> Bool {
        guard let f, f.count == 4 else { return false }
        return f[2] > 0 && f[3] > 0
    }

    /// The index of the candidate that is `target` now, or nil.
    public static func best(_ target: Target, in candidates: [Candidate]) -> Int? {
        let label = normalized(target.label)
        var best: (index: Int, distance: Double)?
        for (i, c) in candidates.enumerated() where c.role == target.role && onScreen(c.frame) {
            let d = distance(target.frame, c.frame)
            if !label.isEmpty {
                guard normalized(c.label) == label else { continue }
            } else {
                // Unnamed: it must be close to where it was (another icon of the same role elsewhere
                // is not it).
                guard normalized(c.label).isEmpty, d <= maxShift else { continue }
            }
            if best == nil || d < best!.distance { best = (i, d) }
        }
        return best?.index
    }
}
