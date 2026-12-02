import CoreGraphics
import Foundation
import IOKit.ps

/// Private Intelligence: what the nightly build waits for, sent to the backend about once a minute
/// as `local.idle`: seconds since the last key, click or move; whether the Mac is on power; its
/// thermal state. The backend decides when to start and when to stop.
enum IdleWatch {
    static func frame() -> [String: Any] {
        ["type": "local.idle", "idleSeconds": idleSeconds(), "onPower": onPower(), "thermal": thermal()]
    }

    static func idleSeconds() -> Double {
        // kCGAnyInputEventType: any key, click, move or scroll.
        guard let any = CGEventType(rawValue: ~0) else { return 0 }
        return CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: any)
    }

    static func onPower() -> Bool {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let type = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() as String? else { return true }
        return type == kIOPMACPowerKey
    }

    static func thermal() -> String {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: "nominal"
        case .fair: "fair"
        case .serious: "serious"
        case .critical: "critical"
        @unknown default: "nominal"
        }
    }
}
