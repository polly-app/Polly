import Foundation
import Observation

/// Spawns and supervises the Python sidecar (`backend/`).
///
/// The backend binds a random localhost port and prints `POLLY_BACKEND_READY port=<n>` on
/// stdout. Every request must carry the per-launch token generated here.
@MainActor
@Observable
final class BackendProcess {
    enum State: Equatable {
        case stopped
        case starting
        case running(port: Int)
        case failed(String)
    }

    private(set) var state: State = .stopped
    private(set) var logTail: [String] = []

    let token = UUID().uuidString
    /// Per launch, for `/companion/native` only. The backend removes it from its environment after
    /// reading it, so the agents it starts never see it (review-2, finding 5).
    let nativeSecret = UUID().uuidString
    private var process: Process?

    var baseURL: URL? {
        if case .running(let port) = state { URL(string: "http://127.0.0.1:\(port)") } else { nil }
    }

    func start() {
        guard process == nil else { return }

        guard let launch = Self.launchCommand() else {
            state = .failed("Bundled backend not available yet. Run a Debug build from the repo.")
            return
        }

        let proc = Process()
        proc.executableURL = launch.executable
        proc.arguments = launch.arguments
        proc.currentDirectoryURL = launch.workingDirectory

        var env = ProcessInfo.processInfo.environment
        env["POLLY_TOKEN"] = token
        env["POLLY_COMPANION_NATIVE_SECRET"] = nativeSecret
        env["POLLY_PORT"] = "0"
        env["PATH"] = Self.searchPath
        env["PYTHONUNBUFFERED"] = "1"
        // Bytecode is written once, so the large live voice SDK is not compiled on every start
        // (voice mode: a shell that sets this made the first voice call wait up to a minute).
        env.removeValue(forKey: "PYTHONDONTWRITEBYTECODE")
        proc.environment = env

        let stdout = Pipe()
        let stderr = Pipe()
        proc.standardOutput = stdout
        proc.standardError = stderr

        stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let text = String(decoding: handle.availableData, as: UTF8.self)
            Task { @MainActor in self?.consume(text) }
        }
        stderr.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let text = String(decoding: handle.availableData, as: UTF8.self)
            Task { @MainActor in self?.appendLog(text) }
        }
        proc.terminationHandler = { [weak self] p in
            let code = p.terminationStatus
            Task { @MainActor in
                guard let self else { return }
                self.process = nil
                if case .stopped = self.state { return }
                self.state = .failed("Backend exited with code \(code)")
            }
        }

        do {
            state = .starting
            try proc.run()
            process = proc
        } catch {
            state = .failed("Could not launch backend: \(error.localizedDescription)")
        }
    }

    func stop() {
        state = .stopped
        process?.terminate()
        process = nil
    }

    func restart() {
        stop()
        start()
    }

    // MARK: - Output handling

    private func consume(_ text: String) {
        for line in text.split(whereSeparator: \.isNewline) {
            if line.hasPrefix("POLLY_BACKEND_READY"),
               let portString = line.split(separator: "=").last,
               let port = Int(portString) {
                state = .running(port: port)
            }
        }
        appendLog(text)
    }

    private func appendLog(_ text: String) {
        let lines = text.split(whereSeparator: \.isNewline).map(String.init)
        logTail = Array((logTail + lines).suffix(200))
    }

    // MARK: - Launch configuration

    private struct Launch {
        let executable: URL
        let arguments: [String]
        let workingDirectory: URL
    }

    /// GUI apps get a minimal PATH; include where developer tools usually live.
    static let searchPath: String = {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let extra = ["\(home)/.local/bin", "\(home)/.bun/bin", "\(home)/.cargo/bin",
                     "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        let current = ProcessInfo.processInfo.environment["PATH"]?.split(separator: ":").map(String.init) ?? []
        var seen = Set<String>()
        return (current + extra).filter { seen.insert($0).inserted }.joined(separator: ":")
    }()

    /// Debug builds run the backend from source with `uv run`. Release builds will run a
    /// bundled Python runtime (not set up yet).
    private static func launchCommand() -> Launch? {
        guard let root = Bundle.main.object(forInfoDictionaryKey: "PollyRepoRoot") as? String,
              !root.isEmpty else { return nil }
        let backendDir = URL(fileURLWithPath: root).appendingPathComponent("backend").standardizedFileURL
        guard let uv = which("uv") else { return nil }
        return Launch(executable: uv,
                      arguments: ["run", "--project", backendDir.path, "polly-backend"],
                      workingDirectory: backendDir)
    }

    private static func which(_ tool: String) -> URL? {
        for dir in searchPath.split(separator: ":") {
            let candidate = URL(fileURLWithPath: String(dir)).appendingPathComponent(tool)
            if FileManager.default.isExecutableFile(atPath: candidate.path) { return candidate }
        }
        return nil
    }
}
