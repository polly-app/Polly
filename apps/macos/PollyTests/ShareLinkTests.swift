import XCTest
@testable import Polly

/// The app takes only `polly://agent/<22 URL-safe characters>` from outside; anything else that
/// arrives on the `polly` scheme is ignored.
final class ShareLinkTests: XCTestCase {
    private func check(_ text: String) -> Bool {
        guard let url = URL(string: text) else { return false }
        return AppState.isShareLink(url)
    }

    func testTakesAnAgentLink() {
        XCTAssertTrue(check("polly://agent/AbCdEfGhIjKlMnOpQrSt-_"))
        XCTAssertTrue(check("POLLY://agent/AbCdEfGhIjKlMnOpQrSt-_"))
    }

    func testIgnoresEverythingElse() {
        XCTAssertFalse(check("polly://app/office.html"))
        XCTAssertFalse(check("polly://agent/short"))
        XCTAssertFalse(check("polly://agent/AbCdEfGhIjKlMnOpQrSt-_/more"))
        XCTAssertFalse(check("polly://agent/AbCdEfGhIjKlMnOpQrSt-_?x=1"))
        XCTAssertFalse(check("polly://agent/AbCdEfGhIjKlMnOpQrSt.."))
        XCTAssertFalse(check("https://d2xls5n65cxffj.cloudfront.net/a/AbCdEfGhIjKlMnOpQrSt-_"))
        XCTAssertFalse(check("polly://agent/"))
    }
}
