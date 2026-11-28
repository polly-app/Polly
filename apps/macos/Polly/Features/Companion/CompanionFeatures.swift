import Foundation

/// What a companion feature gets from the controller.
@MainActor
struct CompanionContext {
    /// Sends a message to the overlay page (`window.polly.receive`).
    let send: ([String: Any]) -> Void
    let backend: BackendProcess?
    /// The frame of the display the overlay sits on (AppKit coordinates), nil while it is hidden.
    var displayFrame: () -> CGRect? = { nil }
    /// The overlay takes every click on its display (true) or only its own parts' (false): on while
    /// the user marks the screen, so a press-and-drag draws instead of reaching the app below.
    var catchMouse: (Bool) -> Void = { _ in }
}

/// One feature of the companion's native side. Each lives in its own file and is filled by its own
/// milestone; the list below is the only thing that names them.
@MainActor
protocol CompanionFeature: AnyObject {
    var id: String { get }
    /// The overlay posted a message. Return true when this feature took it.
    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool
    func start(context: CompanionContext)
    func stop()
}

extension CompanionFeature {
    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool { false }
    func start(context: CompanionContext) {}
    func stop() {}
}

enum CompanionFeatures {
    /// Guide (M9), Act (M10), Proactive (M12). Later milestones add their feature here only if they
    /// are new; these three are created empty by M2.
    @MainActor static func all() -> [any CompanionFeature] {
        // M8: the bridge runs `snapshot` through the context reader, which is a feature itself so
        // its idle timer stops with the overlay.
        let reader = ContextReader()
        let bridge = NativeBridge()
        // M10: the actions run in ActFeature after the bridge's risk and grant check; a hold of
        // Control + Fn past 2 s stops a run; the backend's act events pick up an Undo offer.
        let act = ActFeature()
        let hotkey = HotkeyFeature()
        bridge.executor = { op, args in
            op == "snapshot" ? await reader.run(op: op, args: args) : await act.run(op: op, args: args)
        }
        bridge.describe = { op, args, app in act.describe(op: op, args: args, app: app) }
        bridge.precheck = { act.precheck(op: $0) }
        bridge.decorateAct = { act.decorate($0) }
        act.askPending = { [weak bridge] in bridge?.hasPendingAsk ?? false }
        act.sendToBackend = { [weak bridge] in bridge?.sendFrame($0) }
        hotkey.onLongHold = { act.longHold() }
        hotkey.onKeyDown = { [weak bridge] in reader.prepare(deny: bridge?.denyApps() ?? []) }
        // M12: facts go to the backend and card presses follow, on the same native socket.
        let proactive = ProactiveFeature()
        proactive.sendToBackend = { [weak bridge] in bridge?.sendFrame($0) }
        proactive.denyApps = { [weak bridge] in bridge?.denyApps() ?? [] }
        return [hotkey, bridge, reader, GuideFeature(), act, proactive]
    }
}

