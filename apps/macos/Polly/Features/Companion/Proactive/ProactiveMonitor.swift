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
///   Every change in that wait counts: a click in a table that also moves the focus is still a cell.
/// - While nothing changes, the same screen is read again every 15 s for 5 minutes, so a moment the
///   backend had to let pass (the user typing, the scout's gap, another card) is offered again.
/// - An app on the deny list, a private window and a secure field are never read (the same rules the
///   backend applies again).
@MainActor
final class ProactiveMonitor {
    private static let settle: Duration = .milliseconds(1500)
    private static let refresh: Duration = .seconds(30)
    private static let notifications = [
        kAXFocusedUIElementChangedNotification, kAXSelectedTextChangedNotification, kAXTitleChangedNotification,
        kAXFocusedWindowChangedNotification, "AXSelectedCellsChanged",
        // A click on a Numbers cell sends only this, not AXSelectedCellsChanged (a script's change
        // sends both). It counts only while a table has the focus; typing elsewhere is not a cell.
        kAXValueChangedNotification,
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
    private static let again: Duration = .seconds(15)
    private static let maxAgain = 20
    /// The triggers seen since the last read, and those of the last read (for reading again).
    private var pending: Set<String> = []
    private var lastTriggers: Set<String> = []
    private var againTask: Task<Void, Never>?
    private var againCount = 0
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
        againTask?.cancel()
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
        frontChanged(refresh: true)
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

    /// `refresh`: the adapter list was loaded again. That is no change on screen, so it only starts
    /// watching a new front app and reads nothing by itself.
    private func frontChanged(refresh: Bool = false) {
        guard let app = NSWorkspace.shared.frontmostApplication,
              app.bundleIdentifier != Bundle.main.bundleIdentifier else { return }
        let bundle = app.bundleIdentifier ?? ""
        guard !candidates(bundle: bundle).isEmpty, Permissions.accessibility else {
            unwatch()
            return
        }
        let isNew = watchedPid != app.processIdentifier
        if isNew {
            unwatch()
            watchedPid = app.processIdentifier
            watch = AXWatch(pid: app.processIdentifier, notifications: Self.notifications) { [weak self] name in
                guard let self else { return }
                if name == kAXValueChangedNotification {
                    guard self.tableHasFocus() else { return }
                    self.changed(trigger: "cell")
                    return
                }
                self.changed(trigger: Self.trigger(for: name))
            }
        }
        if refresh && !isNew { return }
        changed(trigger: "switch")
    }

    /// The watched app's focus is a table (or a cell in one): a value change there is a cell change.
    private func tableHasFocus() -> Bool {
        guard watchedPid != 0,
              let focused = AXSnapshot.element(AXUIElementCreateApplication(watchedPid), kAXFocusedUIElementAttribute) else { return false }
        return SheetsReader.table(around: focused) != nil
    }

    /// The most telling first: a selected cell or text says more than a window coming forward.
    static let priority = ["cell", "selection", "new-item", "pause", "switch"]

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
        // Typing stopping changes nothing on screen: what the last read was about still holds, so a
        // selection made with ⌘A is still a selection once the key is let go.
        if trigger == "pause" { pending.formUnion(lastTriggers) }
        lastChange = Date()
        pending.insert(trigger)
        settleTask?.cancel()
        againTask?.cancel()
        againCount = 0
        settleTask = Task { [weak self] in
            try? await Task.sleep(for: Self.settle)
            guard !Task.isCancelled, let self else { return }
            let triggers = self.pending
            self.pending = []
            self.read(triggers: triggers)
        }
    }

    /// Reads the same screen again later, while nothing changed and the same app is in front.
    private func readAgainLater(_ triggers: Set<String>) {
        guard againCount < Self.maxAgain else { return }
        againTask?.cancel()
        let pid = watchedPid
        againTask = Task { [weak self] in
            try? await Task.sleep(for: Self.again)
            guard !Task.isCancelled, let self, self.watchedPid == pid, pid != 0 else { return }
            self.againCount += 1
            self.read(triggers: triggers, again: true)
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
        EventSynth.secondsSinceUserKey()
    }

    private func read(triggers: Set<String>, again: Bool = false) {
        lastTriggers = triggers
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
        // A caret landing in a new box also says "selection changed": only real selected text makes
        // it a selection, so a reply window opening stays a new window.
        var triggers = triggers
        if triggers.contains("selection"), AXSnapshot.selection(app: appElement).text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            triggers.remove("selection")
            if triggers.isEmpty { triggers.insert("switch") }
        }
        guard let spec = candidates(bundle: bundle).first(where: { $0.matches(bundle: bundle, host: host, title: title) }),
              let trigger = Self.priority.first(where: { triggers.contains($0) && spec.triggers.contains($0) }) else { return }
        let field = GenericReader.focusedField(app: appElement)
        if field?["secure"] as? Bool == true { return }
        let values = GenericReader.facts(for: spec, appElement: appElement, window: window, title: title)
        // The same fact twice in a row is not sent again, except when reading again on purpose.
        let key = "\(spec.id)|\(trigger)|\(values.hashValue)"
        readAgainLater(triggers)
        guard again || lastKey[spec.id] != key else { return }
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
