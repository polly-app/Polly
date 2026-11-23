import CoreGraphics
import XCTest
import PollyCompanionCore

final class CoordinateMapTests: XCTestCase {
    // A Retina screenshot (2x) of a display area of 1000 x 600 points at (100, 50).
    private let map = CoordinateMap(imageSize: CGSize(width: 2000, height: 1200),
                                    displayFrame: CGRect(x: 100, y: 50, width: 1000, height: 600))!

    func testImagePointToDisplayPoint() {
        XCTAssertEqual(map.displayPoint(forImagePoint: CGPoint(x: 0, y: 0)), CGPoint(x: 100, y: 50))
        XCTAssertEqual(map.displayPoint(forImagePoint: CGPoint(x: 1000, y: 600)), CGPoint(x: 600, y: 350))
        XCTAssertEqual(map.displayPoint(forImagePoint: CGPoint(x: 2000, y: 1200)), CGPoint(x: 1100, y: 650))
    }

    func testRoundTrip() {
        let p = CGPoint(x: 733, y: 281)
        let back = map.imagePoint(forDisplayPoint: map.displayPoint(forImagePoint: p))
        XCTAssertEqual(back.x, p.x, accuracy: 1e-9)
        XCTAssertEqual(back.y, p.y, accuracy: 1e-9)
    }

    func testRectMapsByItsCorners() {
        let r = map.displayRect(forImageRect: CGRect(x: 200, y: 100, width: 400, height: 200))
        XCTAssertEqual(r, CGRect(x: 200, y: 100, width: 200, height: 100))
    }

    func testAnImageOfADifferentShapeScalesEachAxisOnItsOwn() {
        let m = CoordinateMap(imageSize: CGSize(width: 800, height: 400), displayFrame: CGRect(x: 0, y: 0, width: 400, height: 400))!
        XCTAssertEqual(m.displayPoint(forImagePoint: CGPoint(x: 800, y: 400)), CGPoint(x: 400, y: 400))
    }

    func testEmptySizesGiveNoMap() {
        XCTAssertNil(CoordinateMap(imageSize: .zero, displayFrame: CGRect(x: 0, y: 0, width: 10, height: 10)))
        XCTAssertNil(CoordinateMap(imageSize: CGSize(width: 10, height: 10), displayFrame: .zero))
    }

    func testFlipBetweenAppKitAndTopLeftOrigin() {
        let r = CGRect(x: 10, y: 100, width: 50, height: 20) // AppKit: bottom-left origin
        let flipped = CoordinateMap.flip(r, primaryHeight: 900)
        XCTAssertEqual(flipped, CGRect(x: 10, y: 780, width: 50, height: 20))
        XCTAssertEqual(CoordinateMap.flip(flipped, primaryHeight: 900), r)
        XCTAssertEqual(CoordinateMap.flipY(100, primaryHeight: 900), 800)
    }
}
