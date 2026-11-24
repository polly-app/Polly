import AppKit
import Observation
import SwiftUI

/// App-wide services, created once by the app delegate and shared through the SwiftUI environment.
@MainActor
@Observable
final class AppState {
    let backend = BackendProcess()
    let companion = CompanionController()
    let miniApps = MiniAppRegistry()

    init() {
        companion.backend = backend
    }

    /// The selected section of the app.
    var section: NavItem = .office
    /// Last known Office camera mode; sent to the Office web view whenever it loads.
    var officeMode: OfficeMode = .explore

    /// Selects a section. Selecting the current one does nothing (and does not replay the animation).
    func select(_ item: NavItem) {
        guard item != section else { return }
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            section = item
        } else {
            withAnimation(.spring(duration: 0.3, bounce: 0.2)) { section = item }
        }
    }
}
