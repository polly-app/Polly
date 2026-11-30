import XCTest
import PollyCompanionCore

/// An infinite size from Numbers made `JSONSerialization` raise an Objective-C exception that
/// crashed Polly on Apply. `JSONSafe` must turn it into `null` and never raise.
final class JSONSafeTests: XCTestCase {
    func testInfiniteAndNaNNumbersBecomeNull() throws {
        let reply: [String: Any] = [
            "ok": true,
            "elements": [["id": "e1", "frame": [0.0, 10.0, Double.infinity, 20.0]], ["id": "e2", "frame": [1, 2, 3, 4]]],
            "scale": CGFloat.nan,
        ]
        let data = try XCTUnwrap(JSONSafe.data(reply))
        let back = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let elements = try XCTUnwrap(back["elements"] as? [[String: Any]])
        let frame = try XCTUnwrap(elements[0]["frame"] as? [Any])
        XCTAssertTrue(frame[2] is NSNull)
        XCTAssertEqual(frame[1] as? Double, 10)
        XCTAssertTrue(back["scale"] is NSNull)
        XCTAssertEqual(back["ok"] as? Bool, true)  // a Bool stays a Bool
    }

    func testWhatJSONCannotHoldGivesNilNotAnException() {
        XCTAssertNil(JSONSafe.data(["when": Date()]))
        XCTAssertNotNil(JSONSafe.data("text", options: [.fragmentsAllowed]))
        XCTAssertNil(JSONSafe.data("text"))
    }
}
