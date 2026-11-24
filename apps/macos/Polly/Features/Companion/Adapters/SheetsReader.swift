import ApplicationServices
import PollyCompanionCore

/// The `cell` fact for Google Sheets, Excel and Numbers: the selected cell's address, then the
/// numbers just above it in the same column. Two lines, nothing else from the sheet:
///
///     C7
///     B2:B6=10,20,30,40,50
///
/// The backend (`adapters/google_sheets.py`) checks the shape again and drops what does not fit.
/// shortcut: the address is read from the focused cell's title or description ("C7"); an app that
/// gives no address gives no fact. Roles and labels need a Mac check per app (Sheets, Excel, Numbers).
@MainActor
enum SheetsReader {
    private static let maxAbove = 12

    static func cell(app: AXUIElement, elements: [AXSnapshotCaps.Element]) -> String {
        guard let focused = AXSnapshot.element(app, kAXFocusedUIElementAttribute), !AXSnapshot.isSecure(focused) else { return "" }
        let name = AXSnapshot.string(focused, kAXTitleAttribute) ?? AXSnapshot.string(focused, kAXDescriptionAttribute) ?? ""
        guard let (column, row) = parse(name) else { return "" }
        var above: [(row: Int, text: String)] = []
        for e in elements where !e.secure {
            guard let (c, r) = parse(e.label), c == column, r < row, Double(e.value) != nil else { continue }
            above.append((r, e.value))
        }
        // Only the unbroken run right above the selected cell.
        var run: [(row: Int, text: String)] = []
        for item in above.sorted(by: { $0.row > $1.row }) {
            if let last = run.last, last.row - item.row != 1 { break }
            if run.isEmpty, row - item.row != 1 { break }
            run.append(item)
            if run.count == maxAbove { break }
        }
        guard run.count >= 2 else { return name }
        let ordered = Array(run.reversed())
        return "\(name)\n\(column)\(ordered[0].row):\(column)\(ordered.last!.row)=" + ordered.map(\.text).joined(separator: ",")
    }

    /// "C7" -> ("C", 7). nil for anything else.
    private static func parse(_ text: String) -> (String, Int)? {
        let t = text.trimmingCharacters(in: .whitespaces)
        let letters = t.prefix { $0.isLetter && $0.isASCII && $0.isUppercase }
        let digits = t.dropFirst(letters.count)
        guard (1...3).contains(letters.count), !digits.isEmpty, digits.count <= 7, let n = Int(digits), n > 0 else { return nil }
        return (String(letters), n)
    }
}
