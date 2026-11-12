import Observation

/// App-wide services, created once by the app delegate and shared through the SwiftUI environment.
@MainActor
@Observable
final class AppState {
    let backend = BackendProcess()
    let companion = CompanionController()
    let miniApps = MiniAppRegistry()
}
