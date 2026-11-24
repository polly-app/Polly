import XCTest
import PollyCompanionCore

/// Runs `Fixtures/hotkey_cases.json`, the same table `web/src/overlay/hotkey/__tests__/hotkey.test.ts`
/// runs against the TypeScript reference.
final class HotkeyStateTests: XCTestCase {
    private struct Table: Decodable {
        let cases: [Case]
    }

    private struct Case: Decodable {
        let name: String
        let config: HotkeyConfig?
        let steps: [Step]
        let expect: [HotkeyOutput]
    }

    private struct Step: Decodable {
        let t: Double
        let flags: Set<HotkeyModifier>?
        let key: String?
        let code: Int?
        let `repeat`: Bool?
        let tick: Bool?
        let secureHold: Bool?

        var input: HotkeyInput {
            if let flags { return HotkeyInput(t: t, kind: .flags(flags)) }
            if key == "down" { return HotkeyInput(t: t, kind: .keyDown(code: code ?? 0, isRepeat: `repeat` ?? false)) }
            if key == "up" { return HotkeyInput(t: t, kind: .keyUp(code: code ?? 0)) }
            if secureHold == true { return HotkeyInput(t: t, kind: .secureHold) }
            return HotkeyInput(t: t, kind: .tick)
        }
    }

    private func loadCases() throws -> [Case] {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "hotkey_cases", withExtension: "json"))
        return try JSONDecoder().decode(Table.self, from: Data(contentsOf: url)).cases
    }

    func testSharedCases() throws {
        let cases = try loadCases()
        XCTAssertGreaterThan(cases.count, 40)
        for c in cases {
            var state = HotkeyState()
            let config = c.config ?? HotkeyConfig()
            var out: [HotkeyOutput] = []
            for step in c.steps { out += state.step(step.input, config: config) }
            XCTAssertEqual(out, c.expect, c.name)
        }
    }

    func testShortHoldNeverStartsTheMic() {
        var state = HotkeyState()
        var out = state.step(HotkeyInput(t: 0, kind: .flags([.control, .fn])))
        out += state.step(HotkeyInput(t: 249, kind: .flags([])))
        XCTAssertEqual(out, [])
        XCTAssertEqual(state.mode, .idle)
    }

    func testListeningAfterTheHoldThenRelease() {
        var state = HotkeyState()
        _ = state.step(HotkeyInput(t: 0, kind: .flags([.control, .fn])))
        XCTAssertEqual(state.step(HotkeyInput(t: 250, kind: .tick)), [.micStart, .pttDown])
        XCTAssertEqual(state.mode, .listening)
        XCTAssertEqual(state.step(HotkeyInput(t: 900, kind: .flags([]))), [.pttUp, .micStop])
    }
}
