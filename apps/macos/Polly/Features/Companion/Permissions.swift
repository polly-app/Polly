import AppKit
import ApplicationServices
import AVFoundation
import CoreGraphics

/// macOS privacy permissions Polly depends on. The companion asks for each one only when the
/// feature that needs it is used (Input Monitoring when it is turned on, the microphone at the
/// first hold, Screen Recording at the first look), never all at once.
@MainActor
enum Permissions {
    /// Needed by the companion to see the screen.
    static var screenRecording: Bool { CGPreflightScreenCaptureAccess() }

    static func requestScreenRecording() {
        if !CGRequestScreenCaptureAccess() {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        }
    }

    /// Needed to read other apps' windows (e.g. snow settling on window tops).
    static var accessibility: Bool { AXIsProcessTrusted() }

    static func requestAccessibility() {
        let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        if !AXIsProcessTrustedWithOptions(options) {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
        }
    }

    /// Needed by the companion's key tap (Control + Fn) to see the keys.
    static var inputMonitoring: Bool { CGPreflightListenEventAccess() }

    /// Shows the system prompt the first time; after a refusal opens the Settings pane.
    static func requestInputMonitoring() {
        if !CGRequestListenEventAccess() {
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent")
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
            open("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
            return false
        }
    }

    private static func open(_ url: String) {
        if let url = URL(string: url) { NSWorkspace.shared.open(url) }
    }
}
