import AppKit
import ApplicationServices
import AVFoundation
import CoreGraphics

/// macOS privacy permissions Polly depends on. The companion asks for each one only when the
/// feature that needs it is used (Input Monitoring when it is turned on, the microphone at the
/// first hold, Screen Recording at the first look), never all at once.
@MainActor
enum Permissions {
    /// The kinds whose prompt or Settings pane was shown this launch. A refused permission must
    /// not bring System Settings to the front at every key press: each kind asks once per launch,
    /// and the companion's settings keep a button for asking again.
    private static var asked: Set<String> = []

    private static func once(_ kind: String) -> Bool {
        asked.insert(kind).inserted
    }

    /// Lets the next request of `kind` ask again (the Settings button).
    static func allowAskingAgain(_ kind: String? = nil) {
        if let kind { asked.remove(kind) } else { asked.removeAll() }
    }

    /// Needed by the companion to see the screen.
    static var screenRecording: Bool { CGPreflightScreenCaptureAccess() }

    static func requestScreenRecording() {
        guard once("screen") else { return }
        UserDefaults.standard.set(true, forKey: promptedKey("screenRecording"))
        if !CGRequestScreenCaptureAccess() {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
            PermissionGuide.shared.show(kind: "screenRecording")
        }
    }

    /// Needed to read other apps' windows (e.g. snow settling on window tops).
    static var accessibility: Bool { AXIsProcessTrusted() }

    static func requestAccessibility() {
        guard once("accessibility") else { return }
        UserDefaults.standard.set(true, forKey: promptedKey("accessibility"))
        let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        if !AXIsProcessTrustedWithOptions(options) {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            PermissionGuide.shared.show(kind: "accessibility")
        }
    }

    /// Needed by the companion's key tap (Control + Fn) to see the keys.
    static var inputMonitoring: Bool { CGPreflightListenEventAccess() }

    /// Shows the system prompt the first time; after a refusal opens the Settings pane.
    static func requestInputMonitoring() {
        guard once("input") else { return }
        UserDefaults.standard.set(true, forKey: promptedKey("inputMonitoring"))
        if !CGRequestListenEventAccess() {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
            PermissionGuide.shared.show(kind: "inputMonitoring")
        }
    }

    /// Needed by the companion to hear the user while a key is held.
    static var microphone: AVAuthorizationStatus { AVCaptureDevice.authorizationStatus(for: .audio) }

    /// Asks the first time (the system prompt); a refusal opens the Settings pane. True when granted.
    static func requestMicrophone() async -> Bool {
        switch microphone {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: .audio)
        default:
            if once("microphone") { open("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") }
            return false
        }
    }

    // MARK: - For the pages (Settings › Companion, the office setup)

    /// Each kind as the page shows it: "granted", "ask" (the system prompt will show) or
    /// "settings" (refused, or asked before: only System Settings can change it).
    static func snapshot() -> [String: String] {
        func state(_ granted: Bool, _ key: String) -> String {
            granted ? "granted" : (UserDefaults.standard.bool(forKey: key) ? "settings" : "ask")
        }
        let mic: String = switch microphone {
        case .authorized: "granted"
        case .notDetermined: "ask"
        default: "settings"
        }
        return [
            "microphone": mic,
            "inputMonitoring": state(inputMonitoring, promptedKey("inputMonitoring")),
            "accessibility": state(accessibility, promptedKey("accessibility")),
            "screenRecording": state(screenRecording, promptedKey("screenRecording")),
        ]
    }

    private static func promptedKey(_ kind: String) -> String { "polly.permissions.prompted.\(kind)" }

    /// The page's Allow button: the system prompt the first time, the right pane of System
    /// Settings after that (macOS shows each prompt only once).
    static func request(_ kind: String) async {
        let key = promptedKey(kind)
        let first = !UserDefaults.standard.bool(forKey: key)
        UserDefaults.standard.set(true, forKey: key)
        switch kind {
        case "microphone":
            if microphone == .notDetermined { _ = await AVCaptureDevice.requestAccess(for: .audio) }
            else { open("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") }
        case "inputMonitoring":
            if first { _ = CGRequestListenEventAccess() } else if !inputMonitoring {
                open("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
            }
        case "accessibility":
            if first {
                _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
            } else if !accessibility {
                open("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            }
        case "screenRecording":
            if first { _ = CGRequestScreenCaptureAccess() } else if !screenRecording {
                open("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
            }
        default:
            return
        }
        // The Polly card at the bottom of System Settings: drag Polly into the list, switch it on.
        // It shows only while System Settings is in front, so after a system prompt it waits.
        PermissionGuide.shared.show(kind: kind)
        asked.remove(kind == "inputMonitoring" ? "input" : kind == "screenRecording" ? "screen" : kind)
    }

    private static func open(_ url: String) {
        if let url = URL(string: url) { NSWorkspace.shared.open(url) }
    }
}
