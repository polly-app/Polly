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

    /// An agent share link the user opened (`polly://agent/<id>`), waiting for the office page to
    /// take it: the page opens "Add from link" with it.
    var pendingShareLink: String?

    /// Takes a `polly://agent/<id>` link from outside the app: shows the office and hands it the
    /// link. Anything else is ignored.
    func openShareLink(_ url: URL) {
        guard Self.isShareLink(url) else { return }
        pendingShareLink = url.absoluteString
        select(.office)
        NSApp.activate()
    }

    /// `polly://agent/<22 URL-safe characters>`, nothing more.
    nonisolated static func isShareLink(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "polly", url.host()?.lowercased() == "agent" else { return false }
        let parts = url.path().split(separator: "/")
        guard parts.count == 1, url.query() == nil, url.fragment() == nil else { return false }
        let id = parts[0]
        return id.count == 22 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }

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
