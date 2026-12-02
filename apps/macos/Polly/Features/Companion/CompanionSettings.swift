import AppKit
import Foundation
import Observation
import PollyCompanionCore

/// What the first-run consent screen says (Requirement 9.1). The tablet's Settings says the same
/// words (`web/src/office/settings/companion.ts`, `CONSENT_COPY`); a vitest test checks that every
/// line below is in both. Change a line, bump `CONSENT_VERSION` in the backend and the web copy.
enum ConsentCopy {
    static let title = "Before Polly turns on"
    static let reads = "Polly can read the app you are using, the text in its window, and a screenshot when it needs one."
    static let when = "It looks only while you hold the keys or a conversation is open, and in the apps you pick for suggestions."
    static let leaves = "Some of that leaves your Mac. It goes to two kinds of model call:"
    static let calls = [
        "Gemini Live, Polly's voice: what you say while you hold the keys, and her spoken replies.",
        "Your agent's own provider, on the harness you pick (Polly's brain): your request, the text on your screen, screenshots with your marks, and suggestions from the apps you turn on.",
    ]
    static let terms = "The terms depend on your Google key and your harness's plan. Check them with each provider."
    static let never = "Polly never reads password managers or Keychain Access. You can add more apps to that list."
    static let off = "You can turn Polly off at any time, in Settings or in the menu bar."
    static let accept = "Accept and turn on"
    static let decline = "Not now"
}

/// `GET /companion/settings` (the fields the Mac app uses).
struct CompanionWire: Codable, Equatable, Sendable {
    var enabled = false
    var consentVersion = 0
    var consentCurrent = 1
    var handsFree = false
    /// Like "control+option+space". Empty: none.
    var hotkey2 = ""
    var harness = ""
    var warmBrain = false
    /// "Let Polly use my Mac" (M10).
    var computerUse = false
    var browsers = false
    var denyApps: [String] = []
    /// Private Intelligence is on (`/companion/settings` says so; the mode's own settings are its own).
    var privateMode = false

    var needsConsent: Bool { consentVersion != consentCurrent }

    private enum CodingKeys: String, CodingKey {
        case enabled, consentVersion, consentCurrent, handsFree, hotkey2, harness, warmBrain, computerUse, browsers, denyApps, privateMode
    }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? false
        consentVersion = try c.decodeIfPresent(Int.self, forKey: .consentVersion) ?? 0
        consentCurrent = try c.decodeIfPresent(Int.self, forKey: .consentCurrent) ?? 1
        handsFree = try c.decodeIfPresent(Bool.self, forKey: .handsFree) ?? false
        hotkey2 = try c.decodeIfPresent(String.self, forKey: .hotkey2) ?? ""
        harness = try c.decodeIfPresent(String.self, forKey: .harness) ?? ""
        warmBrain = try c.decodeIfPresent(Bool.self, forKey: .warmBrain) ?? false
        computerUse = try c.decodeIfPresent(Bool.self, forKey: .computerUse) ?? false
        browsers = try c.decodeIfPresent(Bool.self, forKey: .browsers) ?? false
        denyApps = try c.decodeIfPresent([String].self, forKey: .denyApps) ?? []
        privateMode = try c.decodeIfPresent(Bool.self, forKey: .privateMode) ?? false
    }
}

/// The second hotkey as the settings name it: modifiers and one key, joined with "+".
enum HotkeySpec {
    static let modifiers: [String: HotkeyModifier] = [
        "control": .control, "option": .option, "shift": .shift, "command": .command,
    ]
    /// US key codes (kVK_ANSI_*), enough for the choices the settings offer.
    static let keys: [String: Int] = [
        "space": 49, "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
        "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "o": 31, "u": 32, "i": 34,
        "p": 35, "l": 37, "j": 38, "k": 40, "n": 45, "m": 46,
    ]

    /// Nil for empty text or a name the table does not know (the second hotkey then stays off).
    static func parse(_ text: String) -> HotkeyConfig.Second? {
        let parts = text.lowercased().split(separator: "+").map { String($0) }
        guard let last = parts.last, let code = keys[last] else { return nil }
        var flags: Set<HotkeyModifier> = []
        for name in parts.dropLast() {
            guard let flag = modifiers[name] else { return nil }
            flags.insert(flag)
        }
        // A key with no modifier would fire on every press of it.
        return flags.isEmpty ? nil : .init(code: code, flags: flags)
    }
}

/// The companion's settings as the backend keeps them. It is the one place that turns the
/// companion on or off: on starts the overlay and the keys, off stops them and the backend then
/// refuses every companion route. Nothing runs before consent is accepted.
@MainActor
@Observable
final class CompanionSettings {
    private(set) var wire = CompanionWire()
    /// False until the backend has answered once.
    private(set) var loaded = false
    private(set) var message: String?
    /// The consent screen is up (the user asked to turn on and has not accepted yet).
    var consentShown = false
    /// Harnesses installed on this Mac, for the brain's choice.
    private(set) var harnesses: [HarnessStatus] = []

    @ObservationIgnored weak var controller: CompanionController?
    @ObservationIgnored private var backend: BackendProcess?

    var enabled: Bool { wire.enabled }

    var hotkeyConfig: HotkeyConfig {
        HotkeyConfig(handsFree: wire.handsFree, hotkey2: HotkeySpec.parse(wire.hotkey2), privateMode: wire.privateMode)
    }

    /// Waits for the backend to come up (up to two minutes), then reads the settings. If the
    /// companion was left on, it starts again.
    func start(backend: BackendProcess) async {
        self.backend = backend
        for _ in 0..<240 {
            if backend.baseURL != nil { break }
            try? await Task.sleep(for: .milliseconds(500))
        }
        await refresh()
    }

    func refresh() async {
        do {
            wire = try await call("GET", "/companion/settings")
            loaded = true
            message = nil
            if let backend, let client = BackendClient(backend) {
                harnesses = ((try? await client.harnesses()) ?? []).filter(\.installed)
            }
            apply()
        } catch {
            message = "The companion's settings could not be read. Is the backend running?"
        }
    }

    // MARK: - Changes

    /// Turning on with no current consent only shows the consent screen: nothing is read or stored
    /// until Accept. Turning off is always allowed.
    func setEnabled(_ on: Bool) async {
        if on && wire.needsConsent {
            consentShown = true
            return
        }
        await change { try await self.call("PUT", "/companion/settings", body: ["enabled": on]) }
    }

    func acceptConsent() async {
        let version = wire.consentCurrent
        var turnOn: [String: Any] = ["enabled": true]
        // The second hotkey starts as Control + Option + Space (Requirement 1.2).
        if wire.hotkey2.isEmpty { turnOn["hotkey2"] = "control+option+space" }
        await change {
            _ = try await self.call("POST", "/companion/consent", body: ["version": version])
            return try await self.call("PUT", "/companion/settings", body: turnOn)
        }
        if !wire.needsConsent { consentShown = false }
    }

    func patch(_ fields: [String: Any]) async {
        await change { try await self.call("PUT", "/companion/settings", body: fields) }
    }

    func addDeny(_ text: String) async {
        let name = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, !wire.denyApps.contains(where: { $0.caseInsensitiveCompare(name) == .orderedSame }) else { return }
        await patch(["denyApps": wire.denyApps + [name]])
    }

    func removeDeny(_ name: String) async {
        await patch(["denyApps": wire.denyApps.filter { $0 != name }])
    }

    /// "Delete my companion data": the backend turns the companion off and removes its folder.
    func deleteData() async {
        consentShown = false
        await change { try await self.call("DELETE", "/companion/data") }
    }

    private func change(_ job: () async throws -> CompanionWire) async {
        do {
            wire = try await job()
            message = nil
        } catch {
            message = error.localizedDescription
        }
        apply()
    }

    /// Makes the Mac match the settings: the overlay and keys run only while on.
    private func apply() {
        guard let controller else { return }
        if wire.enabled {
            controller.showOverlay()
            controller.applyHotkey(hotkeyConfig)
        } else {
            controller.hideOverlay()
        }
    }

    // MARK: - HTTP

    private struct Failure: LocalizedError {
        let errorDescription: String?
    }

    private func call(_ method: String, _ path: String, body: [String: Any]? = nil) async throws -> CompanionWire {
        guard let backend, let base = backend.baseURL else { throw Failure(errorDescription: "The backend is not running.") }
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("Bearer \(backend.token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
            throw Failure(errorDescription: detail ?? "The backend refused the change.")
        }
        return try JSONDecoder().decode(CompanionWire.self, from: data)
    }
}
