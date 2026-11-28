import Carbon.HIToolbox
import CoreGraphics
import Foundation
import PollyCompanionCore

/// Watches Control + Fn (and the second hotkey) with one listen-only event tap and feeds
/// `HotkeyState`. It never changes or swallows a key.
///
/// - The tap sits on the main run loop, so its callback runs on the main thread.
/// - macOS turns a tap off when its callback is slow or the user types a secure field; the callback
///   sees `tapDisabled...` and turns it back on. If that fails the tap is rebuilt after a second.
/// - While secure input is on (a password field, Terminal's Secure Keyboard Entry) the tap sees no
///   keys. A light poll reads the modifier state instead and reports one lost hold.
@MainActor
final class HotkeyMonitor {
    enum Problem: Equatable {
        /// The tap could not be made: Input Monitoring is not granted.
        case noInputMonitoring
        /// The tap was turned off and could not be turned on again. The monitor retries.
        case tapLost
    }

    var onOutput: ((HotkeyOutput) -> Void)?
    var onProblem: ((Problem) -> Void)?
    /// Esc pressed by the user (not a repeat, not one Polly posted), seen by the same tap: the
    /// companion's "Esc twice stops everything" needs no permission beyond Input Monitoring.
    var onEsc: (() -> Void)?

    private(set) var config = HotkeyConfig()
    private var state = HotkeyState()
    private var tap: CFMachPort?
    private var runLoopSource: CFRunLoopSource?
    private var holdTimer: Timer?
    private var secureTimer: Timer?
    private var retryTimer: Timer?

    var isRunning: Bool { tap != nil }

    func update(config: HotkeyConfig) {
        self.config = config
    }

    /// Makes the tap. False (and `onProblem(.noInputMonitoring)`) when macOS refuses it.
    @discardableResult
    func start() -> Bool {
        guard tap == nil else { return true }
        let mask: CGEventMask = (1 << CGEventType.flagsChanged.rawValue)
            | (1 << CGEventType.keyDown.rawValue)
            | (1 << CGEventType.keyUp.rawValue)
        guard let port = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .listenOnly,
            eventsOfInterest: mask,
            callback: hotkeyTapCallback,
            userInfo: Unmanaged.passUnretained(self).toOpaque()
        ) else {
            onProblem?(.noInputMonitoring)
            return false
        }
        tap = port
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, port, 0)
        runLoopSource = source
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
        startSecurePoll()
        return true
    }

    /// Removes the tap and every timer. A hold in progress ends as a release.
    func stop() {
        feed(.flags([]))
        retryTimer?.invalidate()
        retryTimer = nil
        holdTimer?.invalidate()
        holdTimer = nil
        secureTimer?.invalidate()
        secureTimer = nil
        if let source = runLoopSource { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
        runLoopSource = nil
        tap = nil
    }

    // MARK: - Events (main thread, from the C callback)

    fileprivate func handle(type: CGEventType, keyCode: Int, isRepeat: Bool, flagBits: UInt64, ours: Bool = false) {
        switch type {
        case .flagsChanged:
            feed(.flags(Self.modifiers(flagBits)))
        case .keyDown:
            if keyCode == 53, !isRepeat, !ours { onEsc?() }
            feed(.keyDown(code: keyCode, isRepeat: isRepeat))
        case .keyUp:
            feed(.keyUp(code: keyCode))
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            reenable()
        default:
            break
        }
    }

    private func reenable() {
        // Keys may have been missed while the tap was off: treat it as a release.
        feed(.flags([]))
        guard let tap else { return }
        CGEvent.tapEnable(tap: tap, enable: true)
        if !CGEvent.tapIsEnabled(tap: tap) {
            onProblem?(.tapLost)
            rebuildSoon()
        }
    }

    private func rebuildSoon() {
        guard retryTimer == nil else { return }
        retryTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.retryTimer = nil
                self.stop()
                if !self.start() { self.rebuildSoon() }
            }
        }
    }

    private func feed(_ kind: HotkeyInput.Kind) {
        let now = ProcessInfo.processInfo.systemUptime * 1000
        for output in state.step(HotkeyInput(t: now, kind: kind), config: config) { onOutput?(output) }
        armHoldTimer()
    }

    /// The state machine starts the turn at the first input after 250 ms, so ask for one then.
    private func armHoldTimer() {
        holdTimer?.invalidate()
        holdTimer = nil
        guard state.mode == .pending else { return }
        let timer = Timer(timeInterval: HotkeyState.holdMs / 1000 + 0.005, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated { self?.feed(.tick) }
        }
        timer.tolerance = 0
        RunLoop.main.add(timer, forMode: .common)
        holdTimer = timer
    }

    // MARK: - Secure input

    /// A 2 Hz check that costs one call while secure input is off.
    private func startSecurePoll() {
        secureTimer?.invalidate()
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.pollSecureInput() }
        }
        timer.tolerance = 0.25
        RunLoop.main.add(timer, forMode: .common)
        secureTimer = timer
    }

    private func pollSecureInput() {
        guard IsSecureEventInputEnabled() else { return }
        let held = Self.modifiers(CGEventSource.flagsState(.combinedSessionState).rawValue)
        if held == [.control, .fn] { feed(.secureHold) }
    }

    // MARK: - Flags

    nonisolated static func modifiers(_ bits: UInt64) -> Set<HotkeyModifier> {
        let flags = CGEventFlags(rawValue: bits)
        var result: Set<HotkeyModifier> = []
        if flags.contains(.maskControl) { result.insert(.control) }
        if flags.contains(.maskSecondaryFn) { result.insert(.fn) }
        if flags.contains(.maskShift) { result.insert(.shift) }
        if flags.contains(.maskAlternate) { result.insert(.option) }
        if flags.contains(.maskCommand) { result.insert(.command) }
        return result
    }
}

/// The C callback: no captured context. `userInfo` is the monitor. The tap is on the main run
/// loop, so this runs on the main thread.
private func hotkeyTapCallback(
    proxy: CGEventTapProxy,
    type: CGEventType,
    event: CGEvent,
    userInfo: UnsafeMutableRawPointer?
) -> Unmanaged<CGEvent>? {
    if let userInfo {
        let keyCode = Int(event.getIntegerValueField(.keyboardEventKeycode))
        let isRepeat = event.getIntegerValueField(.keyboardEventAutorepeat) != 0
        let bits = event.flags.rawValue
        let ours = event.getIntegerValueField(.eventSourceUserData) == EventSynth.marker
        let monitor = Unmanaged<HotkeyMonitor>.fromOpaque(userInfo)
        MainActor.assumeIsolated {
            monitor.takeUnretainedValue().handle(type: type, keyCode: keyCode, isRepeat: isRepeat, flagBits: bits, ours: ours)
        }
    }
    return Unmanaged.passUnretained(event)
}
