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
        if let table = table(around: focused), let text = fromTable(table) { return text }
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

    // MARK: - A table shown as cells (Numbers)

    /// The focused table, or the table around a focused cell.
    static func table(around element: AXUIElement) -> AXUIElement? {
        var node: AXUIElement? = element
        for _ in 0..<3 {
            guard let current = node else { return nil }
            if AXSnapshot.string(current, kAXRoleAttribute) == "AXTable" { return current }
            node = AXSnapshot.element(current, kAXParentAttribute)
        }
        return nil
    }

    /// The selected cell's (row, column) from 0, or nil when no single cell is selected.
    static func selected(in table: AXUIElement) -> (row: Int, column: Int)? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(table, "AXSelectedCells" as CFString, &value) == .success,
              let cells = value as? [AXUIElement], let cell = cells.first,
              let row = index(cell, "AXRowIndexRange"), let column = index(cell, "AXColumnIndexRange") else { return nil }
        return (row, column)
    }

    private static func index(_ element: AXUIElement, _ attribute: String) -> Int? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success, let value,
              CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
        var range = CFRange()
        guard AXValueGetValue(value as! AXValue, .cfRange, &range) else { return nil }
        return range.location
    }

    /// Reads only the header row, the selected row and the cells above the selected one.
    private static func fromTable(_ table: AXUIElement) -> String? {
        guard let (row, column) = selected(in: table) else { return nil }
        let rows = AXSnapshot.children(table).filter { AXSnapshot.string($0, kAXRoleAttribute) == "AXRow" }
        guard row < rows.count else { return nil }
        let cellsOf = { (r: Int) -> [AXUIElement] in
            AXSnapshot.children(rows[r]).filter { AXSnapshot.string($0, kAXRoleAttribute) == "AXCell" }
        }
        let title = { (cell: AXUIElement) -> String in AXSnapshot.string(cell, kAXTitleAttribute) ?? "" }
        let texts = { (r: Int) -> [String] in cellsOf(r).map(title) }
        let first = texts(0)
        let hasHeader = row > 0 && first.contains { $0.lowercased().contains("header cell") }
        var above: [String] = []
        let lowest = hasHeader ? 1 : 0
        if row - 1 >= lowest {
            for r in stride(from: row - 1, through: max(lowest, row - SheetCell.maxAbove), by: -1) {
                let cells = cellsOf(r)
                above.append(column < cells.count ? title(cells[column]) : "")
            }
        }
        return SheetCell.describe(row: row, column: column, header: hasHeader ? first : nil, cells: texts(row), above: above)
    }

    /// The selected cell's address in a focused table ("E2"), so a card's field changes with the cell.
    static func address(focused: AXUIElement) -> String? {
        guard let table = table(around: focused), let (row, column) = selected(in: table) else { return nil }
        return "\(SheetCell.columnName(column))\(row + 1)"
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
