import AppKit
import ApplicationServices
import CoreAudio

/// Watches the front app for the adapters the user turned on, and sends the backend a `fact` frame
/// when something settled (requirement 7.3). It decides nothing: the gate, the rate limits, the
/// proxies and the model call are all in `suggest.py`.
///
/// - The list comes from `GET /companion/suggest/adapters` (403 while the companion is off, so an
///   off companion stops every observer). It is asked again every 30 s.
/// - Observers (`AXWatch`) exist only for the front app, and only if an enabled adapter could match
///   it. An app or tab switch, a new window title, a selection and a selected cell are triggers.
/// - A change waits 1.5 s without another one before it is read; a pause in typing is a trigger too.
/// - An app on the deny list, a private window and a secure field are never read (the same rules the
///   backend applies again).
@MainActor
final class ProactiveMonitor {
    private static let settle: Duration = .milliseconds(1500)
    private static let refresh: Duration = .seconds(30)
    private static let notifications = [
        kAXFocusedUIElementChangedNotification, kAXSelectedTextChangedNotification, kAXTitleChangedNotification,
        kAXFocusedWindowChangedNotification, "AXSelectedCellsChanged",
    ]

    var sendToBackend: (([String: Any]) -> Void)?
    var denyApps: () -> [String] = { [] }
    private let backend: BackendProcess?
    private var specs: [AdapterSpec] = []
    private var readArgs: [String: Any] = [:]
    private var watch: AXWatch?
    private var watchedPid: pid_t = 0
    private var activation: NSObjectProtocol?
    private var settleTask: Task<Void, Never>?
    /// When the last change was seen: `settledMs` in a fact is the real quiet since then.
    private var lastChange = Date()
    private var refreshTask: Task<Void, Never>?
    private var typingTimer: Timer?
    private var wasTyping = false
    private var lastKey: [String: String] = [:]

    init(backend: BackendProcess?) { self.backend = backend }

    func start() {
        activation = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.frontChanged() }
        }
        refreshTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.loadSpecs()
                try? await Task.sleep(for: Self.refresh)
            }
        }
        typingTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.pollTyping() }
        }
    }

    func stop() {
        if let activation { NSWorkspace.shared.notificationCenter.removeObserver(activation) }
        activation = nil
        refreshTask?.cancel()
        settleTask?.cancel()
        typingTimer?.invalidate()
        typingTimer = nil
        unwatch()
        specs = []
    }

    // MARK: - The adapter list

    private func loadSpecs() async {
        guard let backend, let client = BackendClient(backend) else { return }
        var request = URLRequest(url: client.baseURL.appendingPathComponent("companion/suggest/adapters"))
        request.setValue("Bearer \(client.token)", forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse else { return }
        // Off (403) or anything else but 200: watch nothing.
        guard http.statusCode == 200,
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            specs = []
            unwatch()
            return
        }
        specs = (json["adapters"] as? [[String: Any]] ?? []).compactMap(AdapterSpec.init)
        readArgs = json["read"] as? [String: Any] ?? [:]
        frontChanged()
    }

    // MARK: - Watching

    private func unwatch() {
        watch?.stop()
        watch = nil
        watchedPid = 0
    }

    /// Every adapter that could match this app: by bundle id, or any browser for a site adapter.
    private func candidates(bundle: String) -> [AdapterSpec] {
        let knownBrowsers = (readArgs["knownBrowsers"] as? [String] ?? []) + (readArgs["otherBrowsers"] as? [String] ?? [])
        let isBrowser = knownBrowsers.contains { bundle.lowercased() == $0 || bundle.lowercased().hasPrefix($0 + ".") }
        return specs.filter { $0.bundles.contains(bundle.lowercased()) || ($0.browser && isBrowser) }
    }

    private func frontChanged() {
        guard let app = NSWorkspace.shared.frontmostApplication,
              app.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
        let bundle = app.bundleIdentifier ?? ""
        guard !candidates(bundle: bundle).isEmpty, Permissions.accessibility else {
            unwatch()
            return
        }
        if watchedPid != app.processIdentifier {
            unwatch()
            watchedPid = app.processIdentifier
            watch = AXWatch(pid: app.processIdentifier, notifications: Self.notifications) { [weak self] name in
                self?.changed(trigger: Self.trigger(for: name))
            }
        }
        changed(trigger: "switch")
    }

    private static func trigger(for notification: String) -> String {
        switch notification {
        case kAXSelectedTextChangedNotification: "selection"
        case "AXSelectedCellsChanged": "cell"
        case kAXTitleChangedNotification, kAXFocusedWindowChangedNotification: "new-item"
        default: "switch"
        }
    }

    /// A change: wait 1.5 s with no other change, then read.
    private func changed(trigger: String) {
        lastChange = Date()
        settleTask?.cancel()
        settleTask = Task { [weak self] in
            try? await Task.sleep(for: Self.settle)
            guard !Task.isCancelled else { return }
            self?.read(trigger: trigger)
        }
    }

    /// A pause in typing is a trigger: typing for a while, then 1.5 s of quiet.
    private func pollTyping() {
        guard watchedPid != 0 else { return }
        let idle = Self.idleSeconds()
        if idle < 1.5 { wasTyping = true } else if wasTyping {
            wasTyping = false
            changed(trigger: "pause")
        }
    }

    // MARK: - Facts

    private static func idleSeconds() -> Double {
        CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
    }

    private func read(trigger: String) {
        guard let front = NSWorkspace.shared.frontmostApplication,
              front.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
        let name = front.localizedName ?? ""
        let bundle = front.bundleIdentifier ?? ""
        let appElement = AXUIElementCreateApplication(front.processIdentifier)
        let window = AXSnapshot.element(appElement, kAXFocusedWindowAttribute)
        let title = window.flatMap { AXSnapshot.string($0, kAXTitleAttribute) } ?? ""
        var args = readArgs
        args["deny"] = denyApps()
        // A deny-listed app, a private window, or a browser that is off is not read at all.
        guard ContextReader.blockedReason(args: args, name: name, bundle: bundle, title: title) == nil else { return }
        let host = GenericReader.host(of: window)
        guard let spec = candidates(bundle: bundle).first(where: { $0.matches(bundle: bundle, host: host, title: title) }),
              spec.triggers.contains(trigger) else { return }
        let field = GenericReader.focusedField(app: appElement)
        if field?["secure"] as? Bool == true { return }
        let values = GenericReader.facts(for: spec, appElement: appElement, window: window, title: title)
        // The same fact twice in a row is not sent again.
        let key = "\(spec.id)|\(trigger)|\(values.hashValue)"
        guard lastKey[spec.id] != key else { return }
        lastKey[spec.id] = key
        var fact: [String: Any] = [
            "type": "fact", "adapter": spec.id, "trigger": trigger,
            "app": ["name": name, "bundle": bundle], "title": title, "host": host, "values": values,
            "idle": Self.idleSeconds(), "settledMs": Int(Date().timeIntervalSince(lastChange) * 1000), "micOther": Self.micRunningElsewhere(),
            "front": ["name": name, "bundle": bundle, "title": title],
        ]
        if let field { fact["field"] = field }
        sendToBackend?(fact)
    }

    /// Best effort: the default input device is running in some process (maybe not this one).
    private static func micRunningElsewhere() -> Bool {
        var device = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device) == noErr, device != kAudioObjectUnknown else { return false }
        var running: UInt32 = 0
        size = UInt32(MemoryLayout<UInt32>.size)
        address = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDeviceIsRunningSomewhere, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(device, &address, 0, nil, &size, &running) == noErr else { return false }
        // Polly's own mic use (the hotkey) is not "another process", but it only runs while the keys
        // are held, and no card is wanted then either.
        return running != 0
    }
}
