import XCTest
import PollyCompanionCore

/// Runs `Fixtures/companion_grants.json`, the same table `backend/tests/test_companion_native.py`
/// runs against the Python `GrantStore`.
final class GrantStoreTests: XCTestCase {
    private struct Table: Decodable {
        let ttlMs: Double
        let cases: [Case]
        let digests: [Digest]
        let targets: [Target]
    }

    private struct Target: Decodable {
        let op: String
        let args: [String: JSONValue]
        let label: String
        let target: String
    }

    /// Just enough JSON for the `args` of a target case.
    private enum JSONValue: Decodable {
        case string(String), number(Double)
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let n = try? c.decode(Double.self) { self = .number(n) } else { self = .string(try c.decode(String.self)) }
        }
        var any: Any {
            switch self {
            case .string(let s): s
            case .number(let n): NSNumber(value: n)
            }
        }
    }

    private struct Case: Decodable {
        let name: String
        let steps: [Step]
    }

    private struct Ref: Decodable {
        let askId: String
        let digest: String
        let app: String
    }

    private struct Step: Decodable {
        let t: Double
        let mint: Ref?
        let use: Ref?
        let expect: String?
    }

    private struct Digest: Decodable {
        let op: String
        let app: String
        let target: String
        let sha256: String
    }

    private func load() throws -> Table {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "companion_grants", withExtension: "json"))
        return try JSONDecoder().decode(Table.self, from: Data(contentsOf: url))
    }

    func testSharedCases() throws {
        let table = try load()
        for c in table.cases {
            var store = GrantStore(ttlMs: table.ttlMs)
            for step in c.steps {
                if let m = step.mint {
                    store.mint(askId: m.askId, digest: m.digest, app: m.app, nowMs: step.t)
                } else if let u = step.use {
                    let got = store.use(askId: u.askId, digest: u.digest, app: u.app, nowMs: step.t)
                    XCTAssertEqual(got.rawValue, step.expect, c.name)
                }
            }
        }
    }

    func testDigestMatchesTheBackend() throws {
        for d in try load().digests {
            XCTAssertEqual(GrantStore.digest(op: d.op, app: d.app, target: d.target), d.sha256)
        }
    }

    func testTargetsMatchTheBackend() throws {
        for t in try load().targets {
            let args = t.args.mapValues { $0.any }
            XCTAssertEqual(GrantTarget.of(op: t.op, args: args, label: t.label), t.target, t.op)
        }
    }

    func testRiskSkeleton() {
        XCTAssertEqual(RiskGuard.classOf(op: "snapshot"), .allow)
        XCTAssertEqual(RiskGuard.classOf(op: "click"), .ask)
        XCTAssertEqual(RiskGuard.classOf(op: "something_new"), .ask)
    }
}
