import Foundation
import PollyCompanionCore

/// Hold Control + Fn (or the second hotkey) to talk. Turns the key tap's outputs into the page's
/// `companion.ptt` events, takes the microphone only while a hold is on and sends its audio to the
/// page as `companion.mic`. Started with the overlay, so it exists only while the companion is on.
@MainActor
final class HotkeyFeature: CompanionFeature {
    let id = "hotkey"

    private let monitor = HotkeyMonitor()
    private let mic = MicCapture()
    private var context: CompanionContext?
    /// The microphone is running for the hold that is on (set at `mic.start`, read at `ptt.down`).
    private var micReady = false
    /// The turn the page was told about; a later release or cancel is sent only for it.
    private var turnOpen = false
    private var secureSaid = false
    /// M10: Control + Fn held for 2 s stops a computer-use run (requirement 5.7).
    var onLongHold: (() -> Void)?
    /// The keys went down (before the mic starts): `ContextReader` switches the front app's
    /// accessibility on, so the first `look` of a Chromium or Electron app is not empty (3.1).
    var onKeyDown: (() -> Void)?
    /// Esc, from the key tap (the controller counts two for "stop everything").
    var onEsc: (() -> Void)?
    /// Private Intelligence is on: no voice. Three Control taps are Fill (`onFill`), and a Control +
    /// Fn hold opens the ask box (`onAskHold`) instead of the microphone.
    var privateMode: () -> Bool = { false }
    var onFill: (() -> Void)?
    var onAskHold: (() -> Void)?
    private var holdTimer: Task<Void, Never>?
    /// Retries the key tap until macOS allows it (Input Monitoring granted after the companion
    /// was turned on: the user should not have to switch it off and on again).
    private var tapRetry: Timer?
    /// Speech was heard since this hold began. A hold of 2 s that was spent talking is a normal
    /// turn and stops nothing; only a hold with no speech stops a run (requirement 5.7).
    private var spoke = false
    private static let speechLevel: Float = 0.15

    /// The settings the hotkey reads (hands-free, the second hotkey). M4's settings call this.
    func apply(config: HotkeyConfig) {
        monitor.update(config: config)
    }

    /// The mode turned on or off: three Control taps change meaning (Fill, or hands-free).
    func setPrivateMode(_ on: Bool) {
        var config = monitor.config
        guard config.privateMode != on else { return }
        config.privateMode = on
        monitor.update(config: config)
    }

    func start(context: CompanionContext) {
        self.context = context
        mic.onChunk = { [weak self] pcm, level in
            guard let self, let context = self.context else { return }
            if level > Self.speechLevel { self.spoke = true }
            context.send(["type": "companion.mic", "pcm": pcm])
            context.send(["type": "companion.level", "level": Double(level)])
        }
        monitor.onOutput = { [weak self] in self?.handle(output: $0) }
        monitor.onProblem = { [weak self] in self?.handle(problem: $0) }
        monitor.onEsc = { [weak self] in self?.onEsc?() }
        // Input Monitoring is asked for when the companion is turned on, the one thing that needs it.
        if !Permissions.inputMonitoring { Permissions.requestInputMonitoring() }
        if !monitor.start() {
            let timer = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.context != nil else { return }
                    if Permissions.inputMonitoring, self.monitor.start() {
                        self.tapRetry?.invalidate()
                        self.tapRetry = nil
                        self.context?.send(["type": "companion.permission", "kind": "inputMonitoring", "granted": true])
                    }
                }
            }
            RunLoop.main.add(timer, forMode: .common)
            tapRetry = timer
        }
    }

    func stop() {
        tapRetry?.invalidate()
        tapRetry = nil
        monitor.stop()
        mic.stop()
        micReady = false
        if turnOpen { InkTrail.shared.clear() }
        turnOpen = false
        holdTimer?.cancel()
        context = nil
    }

    // MARK: - Hold events

    private func handle(output: HotkeyOutput) {
        guard let context else { return }
        if privateMode() {
            switch output {
            case .fill: onFill?()
            case .pttDown: onAskHold?()
            case .secureLost: break
            default: break  // no microphone, no voice turn
            }
            return
        }
        switch output {
        case .fill:
            break
        case .micStart:
            onKeyDown?()
            micReady = false
            switch Permissions.microphone {
            case .authorized:
                micReady = mic.start()
            case .notDetermined:
                // The first hold asks; this hold is lost, the next one works.
                Task { _ = await Permissions.requestMicrophone() }
            default:
                break
            }
        case .pttDown:
            guard micReady else {
                context.send(["type": "companion.permission", "kind": "microphone", "granted": false])
                context.send(["type": "companion.live.error", "code": "no-microphone",
                              "message": "Polly needs the microphone. Allow it in Privacy settings."])
                return
            }
            turnOpen = true
            spoke = false
            holdTimer?.cancel()
            holdTimer = Task { [weak self] in
                try? await Task.sleep(for: .seconds(2))
                if !Task.isCancelled, let self, !self.spoke { self.onLongHold?() }
            }
            context.send(["type": "companion.ptt", "action": "down"])
            // While the keys are held, a press-and-drag draws: the marks go into this turn's picture.
            InkTrail.shared.begin(send: context.send, display: context.displayFrame, catchMouse: context.catchMouse)
        case .pttUp, .pttCancel:
            // The mic stops first so no audio follows the release.
            mic.stop()
            micReady = false
            holdTimer?.cancel()
            guard turnOpen else { return }
            turnOpen = false
            if output == .pttUp {
                let marked = InkTrail.shared.end()
                context.send(["type": "companion.ptt", "action": "up", "ink": marked])
            } else {
                InkTrail.shared.clear()
                context.send(["type": "companion.ptt", "action": "cancel"])
            }
        case .micStop:
            mic.stop()
            micReady = false
        case .secureLost:
            guard !secureSaid else { return }
            secureSaid = true
            context.send(["type": "companion.live.error", "code": "secure-input",
                          "message": "Polly can't hear the keys while a password field is open."])
        }
    }

    private func handle(problem: HotkeyMonitor.Problem) {
        guard let context else { return }
        switch problem {
        case .noInputMonitoring:
            // M4's first-run row shows the button for this.
            context.send(["type": "companion.permission", "kind": "inputMonitoring", "granted": false])
        case .tapLost:
            context.send(["type": "companion.live.error", "code": "hotkey-lost", "message": "Hotkey lost, restarting"])
        }
    }
}
