/// The `cell` fact for a table the app shows as cells (Numbers): the selected cell's address, the
/// numbers just above it, its column's header and the other cells of its row with their headers.
/// Only those cells are read, never the rest of the table.
///
///     E2
///     E3:E6=10,20,30,40          (only when two or more numbers are right above)
///     header=Margin after staff %
///     row=A2 Month: January | B2 Revenue: 18420 | C2 Cost of goods: 6630
///
/// The backend (`adapters/google_sheets.py`) checks each line again and drops what does not fit.
public enum SheetCell {
    public static let maxAbove = 12
    public static let maxRowCells = 10
    public static let maxText = 60

    /// 0 -> "A", 25 -> "Z", 26 -> "AA".
    public static func columnName(_ index: Int) -> String {
        var n = index + 1
        var out = ""
        while n > 0 {
            let r = (n - 1) % 26
            out = String(UnicodeScalar(UInt8(65 + r))) + out
            n = (n - 1) / 26
        }
        return out
    }

    /// A header cell's text without the app's ", Column header cell" ending.
    public static func headerText(_ title: String) -> String {
        guard let comma = title.range(of: ", ", options: .backwards),
              title[comma.upperBound...].lowercased().contains("header") else { return title }
        return String(title[..<comma.lowerBound])
    }

    /// "18,420", "$18420.50", "12%" -> a plain number; nil for anything else.
    public static func number(_ text: String) -> String? {
        let kept = text.filter { !" ,$€£¥%\u{00A0}".contains($0) }
        guard !kept.isEmpty, Double(kept) != nil else { return nil }
        return kept
    }

    private static func line(_ text: String) -> String {
        let flat = text.map { $0.isNewline || $0 == "|" || $0 == "=" ? " " : $0 }
        return String(String(flat).trimmingCharacters(in: .whitespaces).prefix(maxText))
    }

    /// - Parameters:
    ///   - row, column: the selected cell, from 0 at the table's top left.
    ///   - header: the table's first row when it is a header row, else nil.
    ///   - cells: the selected row's cells, left to right.
    ///   - above: the selected column's cells from the row just above upwards, header row left out.
    public static func describe(row: Int, column: Int, header: [String]?, cells: [String], above: [String]) -> String {
        let address = "\(columnName(column))\(row + 1)"
        var lines = [address]
        var run: [String] = []
        for text in above.prefix(maxAbove) {
            guard let n = number(text) else { break }
            run.append(n)
        }
        if run.count >= 2 {
            let top = row + 1 - run.count
            lines.append("\(columnName(column))\(top):\(columnName(column))\(row)=" + run.reversed().joined(separator: ","))
        }
        let name = { (c: Int) -> String in
            guard let header, c < header.count else { return "" }
            return line(headerText(header[c]))
        }
        if !name(column).isEmpty { lines.append("header=\(name(column))") }
        var parts: [String] = []
        for (c, text) in cells.enumerated() where c != column {
            let value = line(text)
            guard !value.isEmpty else { continue }
            let label = name(c)
            parts.append("\(columnName(c))\(row + 1)\(label.isEmpty ? "" : " \(label)"): \(value)")
            if parts.count == maxRowCells { break }
        }
        if !parts.isEmpty { lines.append("row=" + parts.joined(separator: " | ")) }
        return lines.joined(separator: "\n")
    }
}
