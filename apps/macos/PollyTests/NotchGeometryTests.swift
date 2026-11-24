import CoreGraphics
import XCTest
import PollyCompanionCore

final class NotchGeometryTests: XCTestCase {
    private let laptop = CGRect(x: 0, y: 0, width: 1512, height: 982)

    func testNotchMacUsesTheGapBetweenTheTopAreas() {
        let g = NotchGeometry(screenFrame: laptop, safeAreaTop: 32, auxLeftWidth: 663.5, auxRightWidth: 663.5)
        XCTAssertTrue(g.hasNotch)
        XCTAssertEqual(g.frame, CGRect(x: 663.5, y: 950, width: 185, height: 32))
    }

    func testNotchNeedNotBeCentred() {
        let g = NotchGeometry(screenFrame: laptop, safeAreaTop: 38, auxLeftWidth: 600, auxRightWidth: 700)
        XCTAssertEqual(g.frame.minX, 600)
        XCTAssertEqual(g.frame.width, 212)
        XCTAssertEqual(g.frame.maxY, laptop.maxY)
    }

    func testNoNotchGivesACentredPillFlushWithTheTop() {
        let g = NotchGeometry(screenFrame: laptop, safeAreaTop: 0, auxLeftWidth: nil, auxRightWidth: nil)
        XCTAssertFalse(g.hasNotch)
        XCTAssertEqual(g.size, NotchGeometry.pillSize)
        XCTAssertEqual(g.frame.midX, laptop.midX)
        XCTAssertEqual(g.frame.maxY, laptop.maxY)
    }

    func testSecondDisplayAtAnOffsetKeepsItsOwnOrigin() {
        let external = CGRect(x: 1512, y: -200, width: 2560, height: 1440)
        let g = NotchGeometry(screenFrame: external, safeAreaTop: 0, auxLeftWidth: nil, auxRightWidth: nil)
        XCTAssertEqual(g.frame.midX, external.midX)
        XCTAssertEqual(g.frame.maxY, external.maxY)
    }

    func testNonsenseAreasFallBackToThePill() {
        // top areas that fill the whole width leave no gap
        let a = NotchGeometry(screenFrame: laptop, safeAreaTop: 32, auxLeftWidth: 800, auxRightWidth: 800)
        XCTAssertFalse(a.hasNotch)
        // a safe area with no areas reported
        let b = NotchGeometry(screenFrame: laptop, safeAreaTop: 32, auxLeftWidth: nil, auxRightWidth: nil)
        XCTAssertFalse(b.hasNotch)
        // negative widths
        let c = NotchGeometry(screenFrame: laptop, safeAreaTop: 32, auxLeftWidth: -5, auxRightWidth: 100)
        XCTAssertFalse(c.hasNotch)
    }

    func testPanelIsNotchSizedIdleAndFullDisplayWhenOpen() {
        let g = NotchGeometry(screenFrame: laptop, safeAreaTop: 32, auxLeftWidth: 663.5, auxRightWidth: 663.5)
        XCTAssertEqual(g.panelFrame(screenFrame: laptop, open: false), g.frame)
        XCTAssertEqual(g.panelFrame(screenFrame: laptop, open: true), laptop)
    }

    func testFocusedWindowPicksTheDisplay() {
        let a = CGRect(x: 0, y: 0, width: 1000, height: 800)
        let b = CGRect(x: 1000, y: 0, width: 1000, height: 800)
        let window = CGRect(x: 1100, y: 100, width: 400, height: 300)
        XCTAssertEqual(NotchGeometry.screenIndex(screens: [a, b], focusedWindow: window, pointer: CGPoint(x: 10, y: 10)), 1)
    }

    func testPointerThenFirstWhenThereIsNoWindow() {
        let a = CGRect(x: 0, y: 0, width: 1000, height: 800)
        let b = CGRect(x: 1000, y: 0, width: 1000, height: 800)
        XCTAssertEqual(NotchGeometry.screenIndex(screens: [a, b], focusedWindow: nil, pointer: CGPoint(x: 1500, y: 10)), 1)
        XCTAssertEqual(NotchGeometry.screenIndex(screens: [a, b], focusedWindow: .zero, pointer: CGPoint(x: 5000, y: 10)), 0)
        XCTAssertNil(NotchGeometry.screenIndex(screens: [], focusedWindow: nil, pointer: .zero))
    }
}
