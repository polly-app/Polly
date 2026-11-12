import Observation

/// A small built-in utility or visual toy that runs alongside Polly.
///
/// Mini apps are hardcoded in `MiniAppRegistry` for now. A marketplace for third-party
/// mini apps can later add a manifest-based loader that produces values of this type.
@MainActor
protocol MiniApp: AnyObject, Observable {
    var id: String { get }
    var name: String { get }
    var summary: String { get }
    var systemImage: String { get }
    var isRunning: Bool { get }
    func start()
    func stop()
}

@MainActor
@Observable
final class MiniAppRegistry {
    let apps: [any MiniApp] = [
        SnowfallMiniApp(),
        DiskSpaceMiniApp(),
    ]

    func stopAll() {
        apps.filter(\.isRunning).forEach { $0.stop() }
    }
}
