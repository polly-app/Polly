import Foundation

struct HarnessStatus: Codable, Identifiable, Sendable {
    let id: String
    let name: String
    let installed: Bool
    let path: String?
    let command: [String]
    let docs: String
}

/// Typed HTTP calls to the backend.
struct BackendClient: Sendable {
    let baseURL: URL
    let token: String

    @MainActor
    init?(_ backend: BackendProcess) {
        guard let url = backend.baseURL else { return nil }
        self.baseURL = url
        self.token = backend.token
    }

    func harnesses() async throws -> [HarnessStatus] {
        try await get("harnesses")
    }

    private func get<T: Decodable>(_ path: String) async throws -> T {
        var request = URLRequest(url: baseURL.appendingPathComponent(path))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}
