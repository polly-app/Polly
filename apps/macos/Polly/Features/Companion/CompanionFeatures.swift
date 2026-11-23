import Foundation

/// What a companion feature gets from the controller.
@MainActor
struct CompanionContext {
    /// Sends a message to the overlay page (`window.polly.receive`).
    let send: ([String: Any]) -> Void
    let backend: BackendProcess?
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
        [HotkeyFeature(), NativeBridge(), GuideFeature(), ActFeature(), ProactiveFeature()]
    }
}

