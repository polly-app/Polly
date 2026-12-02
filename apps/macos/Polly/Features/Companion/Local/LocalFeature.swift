import AppKit
import PollyCompanionCore

/// Private Intelligence on the Mac app's side. It exists with the overlay (so only while the
/// companion is on) and does nothing while the mode is off.
///
/// - Hands the memory's Keychain key to the backend when the native socket connects, and every
///   minute sends the idle, power and thermal state the nightly build waits for (`local.idle`).
/// - Reads the mode's status from the backend each minute (on, which sources are on), so a read
///   for a source the user turned off is refused here too.
/// - Fill: the hotkey's `fill` output goes to `FillController`; its card's buttons come back here.
/// - Ask: resting the pointer on the notch for 300 ms opens the ask box (`companion.local.ask.open`),
///   and so does a Control + Fn hold (there is no voice in the mode). The page says when the box
///   wants the keyboard; the panel takes keys only then.
/// - Runs `local_read` (Calendar, screenshot text) for the backend's build.
@MainActor
final class LocalFeature: CompanionFeature {
    let id = "local"

    var sendToBackend: ([String: Any]) -> Void = { _ in }
    var denyApps: () -> [String] = { [] }
    /// The companion settings say the mode is on (`privateMode` in `/companion/settings`).
    var privateMode: () -> Bool = { false }
    /// The mode turned on or off (the hotkey's three taps change meaning).
    var onModeChange: (Bool) -> Void = { _ in }

    let fill = FillController()
    private var context: CompanionContext?
    private var timer: Timer?
    private var hoverMonitor: Any?
    private var hoverStart: Date?
    private var hoverTask: Task<Void, Never>?
    private var askOpen = false
    private(set) var status: [String: Any] = [:]
    private static let hoverDelay: Duration = .milliseconds(300)

    var isOn: Bool { privateMode() || status["on"] as? Bool == true }

    func start(context: CompanionContext) {
        self.context = context
        fill.send = context.send
        fill.sendToBackend = { [weak self] in self?.sendToBackend($0) }
        fill.denyApps = { [weak self] in self?.denyApps() ?? [] }
        fill.displayFrame = context.displayFrame
        let timer = Timer(timeInterval: 60, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        hoverMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved]) { [weak self] _ in
            MainActor.assumeIsolated { self?.pointerMoved() }
        }
        Task { await refreshStatus() }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        if let hoverMonitor { NSEvent.removeMonitor(hoverMonitor) }
        hoverMonitor = nil
        hoverTask?.cancel()
        fill.close(silently: true)
        if askOpen { context?.takeKeys(false) }
        askOpen = false
        context = nil
    }

    /// The native socket (re)connected: the key and the state go at once.
    func connected() {
        sendKeyIfOn()
        sendToBackend(IdleWatch.frame())
    }

    private func tick() {
        sendKeyIfOn()
        sendToBackend(IdleWatch.frame())
        Task { await refreshStatus() }
    }

    private func sendKeyIfOn() {
        // The key is made the first time the mode is wanted, never before.
        guard isOn || status["wanted"] as? Bool == true, let hex = LocalKey.hex() else { return }
        sendToBackend(["type": "local.key", "key": hex])
    }

    func refreshStatus() async {
        guard let backend = context?.backend, let base = backend.baseURL else { return }
        var request = URLRequest(url: base.appendingPathComponent("/companion/local/status"))
        request.setValue("Bearer \(backend.token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        let wasOn = isOn
        status = json
        if isOn != wasOn {
            onModeChange(isOn)
            if isOn { sendKeyIfOn() } else { fill.close(silently: true) }
        }
    }

    // MARK: - Hotkey

    /// Three Control taps (the hotkey says `fill` only while the mode is on).
    func fillRequested() {
        guard isOn else { return }
        fill.trigger()
    }

    /// A Control + Fn hold while the mode is on: the ask box instead of the voice.
    func askRequested() {
        guard isOn else { return }
        context?.send(["type": "companion.local.ask.open", "via": "hotkey"])
    }

    // MARK: - Hover on the notch

    private func pointerMoved() {
        guard isOn, !askOpen, let display = context?.displayFrame(),
              let screen = NSScreen.screens.first(where: { $0.frame == display }) else {
            hoverTask?.cancel()
            hoverTask = nil
            return
        }
        let notch = NotchGeometry(screen: screen)
        let w = max(notch.size.width, 180) + 40
        let h = max(notch.size.height, 24) + 6
        let zone = CGRect(x: display.midX - w / 2, y: display.maxY - h, width: w, height: h)
        if zone.contains(NSEvent.mouseLocation) {
            guard hoverTask == nil else { return }
            hoverTask = Task { [weak self] in
                try? await Task.sleep(for: Self.hoverDelay)
                guard !Task.isCancelled, let self else { return }
                if zone.contains(NSEvent.mouseLocation), self.isOn, !self.askOpen {
                    self.context?.send(["type": "companion.local.ask.open", "via": "hover"])
                }
                self.hoverTask = nil
            }
        } else {
            hoverTask?.cancel()
            hoverTask = nil
        }
    }

    // MARK: - From the page

    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        switch message.type {
        case "companion.local.fill.accept":
            Task { await fill.accept() }
        case "companion.local.fill.dismiss":
            fill.close()
        case "companion.local.ask.keys":
            // The ask box is open and wants to be typed into (or is closing).
            let on = message.body["on"] as? Bool ?? false
            askOpen = on
            context.takeKeys(on)
        default:
            return false
        }
        return true
    }

    // MARK: - From the backend

    /// `local.*` frames on the native socket.
    func backendFrame(_ message: [String: Any]) {
        if message["type"] as? String == "local.fill.draft" { fill.received(message) }
    }

    /// `local_read`: only while the mode and that source are on.
    func read(args: [String: Any]) async -> [String: Any] {
        await refreshStatus()
        let source = args["source"] as? String ?? ""
        let sources = status["sources"] as? [String: Any]
        guard isOn, (sources?[source] as? [String: Any])?["on"] as? Bool == true else { return ["ok": false, "error": "source-off"] }
        let since = (args["since"] as? NSNumber)?.doubleValue ?? 0
        let cursor = args["cursor"] as? String ?? ""
        let limit = (args["limit"] as? NSNumber)?.intValue ?? 200
        return await LocalSources.read(source: source, since: since, cursor: cursor, limit: limit)
    }
}
