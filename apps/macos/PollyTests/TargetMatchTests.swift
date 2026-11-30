import XCTest
import PollyCompanionCore

/// A guide's target found again by what it is, not by counting (GuideAnchors).
final class TargetMatchTests: XCTestCase {
    typealias T = TargetMatch.Target
    typealias C = TargetMatch.Candidate

    func testANamedTargetIsFoundWhereverItMovedAndNotConfusedWithOthers() {
        let target = T(role: "AXButton", label: "Export", frame: [100, 100, 80, 24])
        let now = [
            C(role: "AXButton", label: "Cancel", frame: [100, 100, 80, 24]),
            C(role: "AXStaticText", label: "Export", frame: [300, 300, 80, 24]),
            C(role: "AXButton", label: "export", frame: [420, 260, 80, 24]),
        ]
        XCTAssertEqual(TargetMatch.best(target, in: now), 2)
    }

    func testOfTwoWithTheSameNameTheNearerWins() {
        let target = T(role: "AXButton", label: "Add", frame: [10, 10, 20, 20])
        let now = [C(role: "AXButton", label: "Add", frame: [500, 500, 20, 20]), C(role: "AXButton", label: "Add", frame: [14, 12, 20, 20])]
        XCTAssertEqual(TargetMatch.best(target, in: now), 1)
    }

    func testAnUnnamedTargetMustStayNearItsPlace() {
        let target = T(role: "AXSlider", label: "", frame: [200, 200, 100, 10])
        XCTAssertEqual(TargetMatch.best(target, in: [C(role: "AXSlider", label: "", frame: [210, 205, 100, 10])]), 0)
        XCTAssertNil(TargetMatch.best(target, in: [C(role: "AXSlider", label: "", frame: [600, 200, 100, 10])]))
    }

    func testGoneOrHiddenIsNil() {
        let target = T(role: "AXMenuItem", label: "Save As…", frame: [0, 30, 120, 20])
        XCTAssertNil(TargetMatch.best(target, in: []))
        XCTAssertNil(TargetMatch.best(target, in: [C(role: "AXMenuItem", label: "Save As…", frame: [0, 0, 0, 0])]))
        XCTAssertNil(TargetMatch.best(target, in: [C(role: "AXMenuItem", label: "Save As…", frame: nil)]))
    }
}
