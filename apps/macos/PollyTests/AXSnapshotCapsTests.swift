import XCTest
import PollyCompanionCore

/// Runs `Fixtures/ax_caps_cases.json`, the same cases `backend/tests/test_companion_context.py`
/// runs against the Python walk.
final class AXSnapshotCapsTests: XCTestCase {
    private struct Table: Decodable {
        let cases: [Case]
    }

    private struct Case: Decodable {
        let name: String
        let tree: Tree
        let expect: Expect
    }

    private struct Tree: Decodable {
        let kind: String
        let n: Int?
        let length: Int?
        let msPerNode: Double?
        let secret: String?
    }

    private struct Expect: Decodable {
        let elements: Int
        let maxDepth: Int
        let maxValueLength: Int
        let truncated: Bool
        let bytesAtMost: Int?
        let valueAbsent: String?
    }

    private final class Node {
        let value: String
        let secure: Bool
        let kids: [Node]
        init(value: String = "", secure: Bool = false, kids: [Node] = []) {
            self.value = value
            self.secure = secure
            self.kids = kids
        }
    }

    private func build(_ t: Tree) -> Node {
        switch t.kind {
        case "wide", "slow":
            return Node(kids: (0..<(t.n ?? 0)).map { _ in Node() })
        case "deep":
            var node = Node()
            for _ in 0..<(t.n ?? 0) { node = Node(kids: [node]) }
            return node
        case "longValue":
            return Node(kids: [Node(value: String(repeating: "v", count: t.length ?? 0))])
        case "bulk":
            return Node(kids: (0..<(t.n ?? 0)).map { _ in Node(value: String(repeating: "v", count: t.length ?? 0)) })
        case "secure":
            return Node(kids: [Node(value: t.secret ?? "", secure: true)])
        default:
            XCTFail("unknown kind \(t.kind)")
            return Node()
        }
    }

    private func load() throws -> Table {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "ax_caps_cases", withExtension: "json"))
        return try JSONDecoder().decode(Table.self, from: Data(contentsOf: url))
    }

    func testSharedCases() throws {
        for c in try load().cases {
            var clock = 0.0
            let step = c.tree.msPerNode ?? 0
            let result = AXSnapshotCaps.walk(
                root: build(c.tree),
                children: { $0.kids },
                read: { node in
                    clock += step
                    return .init(role: "AXGroup", label: "", value: node.value, secure: node.secure, frame: nil)
                },
                nowMs: { clock })
            let want = c.expect
            XCTAssertEqual(result.elements.count, want.elements, c.name)
            XCTAssertEqual(result.elements.map(\.depth).max(), want.maxDepth, c.name)
            XCTAssertEqual(result.elements.map { $0.value.unicodeScalars.count }.max(), want.maxValueLength, c.name)
            XCTAssertEqual(result.truncated, want.truncated, c.name)
            let bytes = result.elements.reduce(0) { $0 + $1.label.utf8.count + $1.value.utf8.count }
            XCTAssertLessThanOrEqual(bytes, want.bytesAtMost ?? AXSnapshotCaps.maxBytes, c.name)
            if let secret = want.valueAbsent {
                XCTAssertFalse(result.elements.contains { $0.value.contains(secret) }, c.name)
            }
        }
    }

    func testLabelFallsBackPastEmptyNames() {
        XCTAssertEqual(AXSnapshotCaps.label(title: "Save", description: "Save file", placeholder: nil), "Save")
        XCTAssertEqual(AXSnapshotCaps.label(title: "", description: "Investor call", placeholder: nil), "Investor call")
        // Calendar's notes field: no title, no description, only a placeholder.
        XCTAssertEqual(AXSnapshotCaps.label(title: "", description: nil, placeholder: "Add Notes"), "Add Notes")
        XCTAssertEqual(AXSnapshotCaps.label(title: nil, description: "", placeholder: ""), "")
    }

    func testThinTree() {
        let one = AXSnapshotCaps.Element(id: "e1", role: "AXWindow", label: "A", value: "", secure: false, frame: nil, depth: 0)
        XCTAssertTrue(AXSnapshotCaps.isThin([one]))
        XCTAssertFalse(AXSnapshotCaps.isThin(Array(repeating: one, count: 8)))
    }
}
