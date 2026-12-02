import XCTest
import PollyCompanionCore

/// Runs `Fixtures/fill_guard_cases.json`: the check before a fill's draft goes into the field.
final class FillGuardTests: XCTestCase {
    private struct Table: Decodable { let cases: [Case] }
    private struct Case: Decodable {
        let name: String
        let before: FillField
        let now: FillField?
        let deny: [String]
        let expect: FillVerdict
    }

    func testSharedCases() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "fill_guard_cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Table.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThan(cases.count, 8)
        for c in cases {
            XCTAssertEqual(FillGuard.check(before: c.before, now: c.now, denyApps: c.deny), c.expect, c.name)
        }
    }
}
