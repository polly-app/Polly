import XCTest
import PollyCompanionCore

/// Runs `Fixtures/companion_risk.json`, the same table `backend/tests/test_companion_risk.py` runs
/// against `risk()` in `companion/risk.py`.
final class RiskGuardTests: XCTestCase {
    private struct Table: Decodable {
        let cases: [Case]
    }

    private struct Case: Decodable {
        let name: String
        let action: Action
        let context: Context
        let expect: String
        let why: String
    }

    private struct Action: Decodable {
        let op: String
        let app: String
        let bundle: String?
        let label: String?
        let text: String?
        let keys: String?
        let secure: Bool?
        let point: Bool?
    }

    private struct Context: Decodable {
        let appAllowed: Bool?
        let denyApps: [String]?
    }

    private func load() throws -> Table {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "companion_risk", withExtension: "json"))
        return try JSONDecoder().decode(Table.self, from: Data(contentsOf: url))
    }

    func testSharedCases() throws {
        let table = try load()
        XCTAssertGreaterThan(table.cases.count, 40)
        for c in table.cases {
            let a = c.action
            let action = RiskAction(op: a.op, app: a.app, bundle: a.bundle ?? "", label: a.label ?? "",
                                    text: a.text ?? "", keys: a.keys ?? "", secure: a.secure ?? false, point: a.point ?? false)
            let got = RiskGuard.risk(action, RiskContext(appAllowed: c.context.appAllowed ?? false, denyApps: c.context.denyApps ?? []))
            XCTAssertEqual(got.cls.rawValue, c.expect, c.name)
            XCTAssertEqual(got.why, c.why, c.name)
        }
    }

    func testWhichKeysTypeIntoAField() {
        for keys in ["a", "cmd+v", "Command+V", "return", "enter"] { XCTAssertTrue(RiskGuard.typesIntoField(keys), keys) }
        for keys in ["cmd+c", "tab", "cmd+a", "escape"] { XCTAssertFalse(RiskGuard.typesIntoField(keys), keys) }
    }

    func testWholeWordsOnly() {
        XCTAssertTrue(RiskGuard.hasDanger("  SEND-now "))
        XCTAssertFalse(RiskGuard.hasDanger("Sender"))
        XCTAssertEqual(RiskGuard.normalKeys("⌘Return"), ["cmd", "return"])
    }

    func testClassOfStillAnswersByOp() {
        XCTAssertEqual(RiskGuard.classOf(op: "snapshot"), .allow)
        XCTAssertEqual(RiskGuard.classOf(op: "click"), .ask)
        XCTAssertEqual(RiskGuard.classOf(op: "something_new"), .ask)
    }
}
