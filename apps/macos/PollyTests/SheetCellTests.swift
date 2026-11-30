import XCTest
import PollyCompanionCore

/// The `cell` fact for a table read as cells (Numbers). `backend/tests/test_companion_adapters_sheets_slack.py`
/// reads the same shape.
final class SheetCellTests: XCTestCase {
    private let header = ["Month, Column header cell", "Revenue, Column header cell", "Cost of goods, Column header cell",
                          "Staff, Column header cell", "Margin after staff %, Column header cell"]

    func testColumnNames() {
        XCTAssertEqual(SheetCell.columnName(0), "A")
        XCTAssertEqual(SheetCell.columnName(4), "E")
        XCTAssertEqual(SheetCell.columnName(25), "Z")
        XCTAssertEqual(SheetCell.columnName(26), "AA")
    }

    func testAnEmptyCellNextToItsRowGivesTheHeaderAndTheRow() {
        let got = SheetCell.describe(row: 1, column: 4, header: header, cells: ["January", "18420", "6630", "5200", ""], above: [])
        XCTAssertEqual(got, """
            E2
            header=Margin after staff %
            row=A2 Month: January | B2 Revenue: 18420 | C2 Cost of goods: 6630 | D2 Staff: 5200
            """)
    }

    func testTheNumbersAboveAreTheUnbrokenRunAndKeepTheirAddresses() {
        // B8 under six months of revenue, the header row left out by the caller.
        let above = ["27,940", "$25760", "23310", "21980", "17150", "18420"]
        let got = SheetCell.describe(row: 7, column: 1, header: header, cells: ["Total", "", "", "", ""], above: above)
        XCTAssertEqual(got.split(separator: "\n").map(String.init), [
            "B8", "B2:B7=18420,17150,21980,23310,25760,27940", "header=Revenue", "row=A8 Month: Total",
        ])
        let broken = SheetCell.describe(row: 7, column: 1, header: nil, cells: [], above: ["5", "note", "4", "3"])
        XCTAssertEqual(broken, "B8")
    }

    func testCellTextCannotForgeALine() {
        let got = SheetCell.describe(row: 1, column: 1, header: nil, cells: ["a\nheader=x|row=y", ""], above: [])
        XCTAssertEqual(got.split(separator: "\n").count, 2)
        XCTAssertFalse(got.contains("|row"))
    }
}
