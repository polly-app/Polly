import Foundation

/// The native side of the guide (M9). The overlay page draws the shapes; this feature feeds it
/// what only the app can see: the current frames of the elements a guide points at, the window's
/// frame, the front app, the user's clicks (walk mode) and Esc. Nothing runs while no guide shows.
///
/// Page to app: `companion.guide.watch {els: [String], walk: Bool}` when a guide starts,
/// `companion.guide.unwatch` when it is cleared.
/// App to page: `companion.anchors`, `companion.guide.click`, `companion.guide.focus`,
/// `companion.guide.esc`, `companion.guide.appChanged` (see `Guide/GuideAnchors.swift`).
@MainActor
final class GuideFeature: CompanionFeature {
    let id = "guide"
    private let anchors = GuideAnchors()

    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        switch message.type {
        case "companion.guide.watch":
            let ids = (message.body["els"] as? [String]) ?? []
            anchors.start(elementIds: ids, walk: message.body["walk"] as? Bool ?? false, send: context.send)
            return true
        case "companion.guide.unwatch":
            anchors.stop()
            return true
        default:
            return false
        }
    }

    func stop() { anchors.stop() }
}
