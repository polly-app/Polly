import Foundation
import PollyCompanionCore

/// The app's side of `WS /companion/native` (design D18, D10).
///
/// - Backend to app: ops `{id, op, args, app, target, askId?}`, and `ask` frames when an
///   ask-class action waits for the user.
/// - App to backend: the op's answer `{id, ok, error?, ...}`, `grant {askId}` and `deny {askId}`.
///
/// A grant is minted only here, from a message the overlay page posted to `messageHandlers.polly`
/// (`companion.approve`), so nothing that holds only the backend token can make one. An ask-class
/// op runs only when `RiskGuard` says so and an unused grant matches its askId, digest and app.
/// Later milestones set `executor` (M8 `snapshot`, M10 the actions).
@MainActor
final class NativeBridge: CompanionFeature {
    let id = "native"

    /// Runs an op that passed the grant check. Returns the answer's fields (`ok`, `error`, ...).
    /// shortcut: nothing runs ops until M8 and M10 set this.
    var executor: (_ op: String, _ args: [String: Any]) async -> [String: Any] = { _, _ in
        ["ok": false, "error": "unsupported"]
    }

    /// M10: the action as it really is (real front app, element label, secure flag) for `RiskGuard`.
    /// shortcut: the default knows only what the backend sent; `CompanionFeatures.all()` sets it.
    var describe: (_ op: String, _ args: [String: Any], _ app: String) -> RiskAction = { op, _, app in RiskAction(op: op, app: app) }
    /// M10: the user's deny list and "Let Polly use my Mac", read from the settings at each op.
    var denyApps: () -> [String] = { [] }
    var computerUse: () -> Bool = { false }
    /// M10: the backend's `act` events (step, done, notice) on their way to the page.
    var decorateAct: ([String: Any]) -> [String: Any] = { $0 }
    /// Apps an action already ran in this session: the first action in an app asks (`RiskGuard`).
    private var sessionApps: Set<String> = []

    private struct PendingAsk {
        let digest: String
        let app: String
    }

    private var grants = GrantStore()
    private var pending: [String: PendingAsk] = [:]
    private var context: CompanionContext?
    private var task: URLSessionWebSocketTask?
    private var loop: Task<Void, Never>?
    private let clock = ContinuousClock()
    private let origin = ContinuousClock.now

    private var nowMs: Double {
        let d = origin.duration(to: clock.now).components
        return Double(d.seconds) * 1000 + Double(d.attoseconds) / 1e15
    }

    // MARK: - Feature

    func start(context: CompanionContext) {
        self.context = context
        loop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.connectAndListen()
                try? await Task.sleep(for: .seconds(2))
            }
        }
    }

    func stop() {
        loop?.cancel()
        loop = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        pending = [:]
        grants = GrantStore()
        sessionApps = []
        context = nil
    }

    /// From the overlay page only (`messageHandlers.polly`).
    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        switch message.type {
        case "companion.approve", "companion.deny":
            guard let askId = message.body["askId"] as? String else { return true }
            let allow = message.type == "companion.approve"
            // Only an ask the backend really opened can be granted; the digest is the one it sent.
            guard let ask = pending.removeValue(forKey: askId) else { return true }
            if allow {
                grants.mint(askId: askId, digest: ask.digest, app: ask.app, nowMs: nowMs)
                NSLog("companion: grant minted for %@", askId)
                context.send(["type": "companion.grant", "askId": askId])
                sendJSON(["type": "grant", "askId": askId])
            } else {
                sendJSON(["type": "deny", "askId": askId])
            }
            return true
        default:
            return false
        }
    }

    // MARK: - Socket

    private func connectAndListen() async {
        guard let backend = context?.backend, let base = backend.baseURL,
              var parts = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return }
        parts.scheme = "ws"
        parts.path = "/companion/native"
        parts.queryItems = [URLQueryItem(name: "token", value: backend.token)]
        guard let url = parts.url else { return }
        let socket = URLSession.shared.webSocketTask(with: url)
        task = socket
        socket.resume()
        while !Task.isCancelled {
            do {
                switch try await socket.receive() {
                case .string(let text): await received(text)
                case .data: break
                @unknown default: break
                }
            } catch {
                break
            }
        }
        if task === socket { task = nil }
    }

    private func received(_ text: String) async {
        guard let data = text.data(using: .utf8),
              let message = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        if message["type"] as? String == "ask" {
            guard let askId = message["askId"] as? String, let digest = message["digest"] as? String else { return }
            pending[askId] = PendingAsk(digest: digest, app: message["app"] as? String ?? "")
            context?.send(["type": "companion.ask", "askId": askId,
                           "title": message["title"] as? String ?? "", "body": message["body"] as? String ?? ""])
        } else if message["type"] as? String == "act" {
            var event = decorateAct(message)
            event["type"] = "companion.act"
            context?.send(event)
        } else if let callId = message["id"] as? Int, let op = message["op"] as? String {
            var answer = await run(op: op, message: message)
            answer["id"] = callId
            sendJSON(answer)
        }
    }

    /// `RiskGuard` on the action as it really is, then the grant, then the executor. A refusal never
    /// reaches the executor, whatever the backend sent.
    private func run(op: String, message: [String: Any]) async -> [String: Any] {
        let app = message["app"] as? String ?? ""
        let target = message["target"] as? String ?? ""
        let args = message["args"] as? [String: Any] ?? [:]
        guard op == "snapshot" else {
            guard computerUse() else { return ["ok": false, "error": "computer-use-off"] }
            let action = describe(op, args, app)
            let decided = RiskGuard.risk(action, RiskContext(appAllowed: sessionApps.contains(action.app.lowercased()), denyApps: denyApps()))
            switch decided.cls {
            case .deny:
                return ["ok": false, "error": decided.why == "deny-app" ? "denied" : decided.why]
            case .ask:
                guard let askId = message["askId"] as? String else { return ["ok": false, "error": "no-grant"] }
                let digest = GrantStore.digest(op: op, app: app, target: target)
                let result = grants.use(askId: askId, digest: digest, app: app, nowMs: nowMs)
                guard result == .ok else {
                    NSLog("companion: op %@ refused: %@", op, result.rawValue)
                    return ["ok": false, "error": result.rawValue]
                }
            case .allow:
                break
            }
            grants.prune(nowMs: nowMs)
            let answer = await executor(op, args)
            if answer["ok"] as? Bool == true { sessionApps.insert(action.app.lowercased()) }
            return answer
        }
        grants.prune(nowMs: nowMs)
        return await executor(op, args)
    }

    /// A frame to the backend on the native socket (M10: `stop`).
    func sendFrame(_ object: [String: Any]) { sendJSON(object) }
    private func sendJSON(_ object: [String: Any]) {
        guard let task, let data = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: data, encoding: .utf8) else { return }
        task.send(.string(text)) { _ in }
    }

    /// Microphone PCM (16 kHz, PCM16) straight to the Live session. shortcut: the page still relays
    /// the mic it gets as `companion.mic` (M3); nothing calls this until that path moves here.
    func sendMic(_ pcm: Data) {
        task?.send(.data(pcm)) { _ in }
    }
}
