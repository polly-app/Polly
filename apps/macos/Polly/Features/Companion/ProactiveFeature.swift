import Foundation

/// Proactive suggestions (M12): the monitor reads facts in the apps the user turned on and sends
/// them to the backend; the backend sends cards back (`NativeBridge` passes `companion.suggest` to
/// the page), and a press on a card comes here and goes on to the backend as a `suggest-action`
/// frame. Nothing is decided here.
@MainActor
final class ProactiveFeature: CompanionFeature {
    let id = "proactive"

    /// Set by `CompanionFeatures.all()`: sends a frame to the backend on the native socket.
    var sendToBackend: (([String: Any]) -> Void)? {
        didSet { monitor?.sendToBackend = sendToBackend }
    }
    var denyApps: () -> [String] = { [] } {
        didSet { monitor?.denyApps = denyApps }
    }
    private var monitor: ProactiveMonitor?

    func start(context: CompanionContext) {
        let monitor = ProactiveMonitor(backend: context.backend)
        monitor.sendToBackend = sendToBackend
        monitor.denyApps = denyApps
        monitor.start()
        self.monitor = monitor
    }

    func stop() {
        monitor?.stop()
        monitor = nil
    }

    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        guard message.type == "companion.suggest.action" else { return false }
        var frame: [String: Any] = ["type": "suggest-action"]
        for key in ["action", "id", "todo"] {
            if let value = message.body[key] as? String { frame[key] = String(value.prefix(60)) }
        }
        sendToBackend?(frame)
        return true
    }
}
