import AppKit

/// The native side of the guide (M9). The overlay page draws the shapes; this feature feeds it
/// what only the app can see: the current frames of the elements a guide points at, the window's
/// frame, the front app, the user's clicks (walk mode) and Esc. Nothing runs while no guide shows.
///
/// Page to app: `companion.guide.watch {els: [String], walk: Bool}` when a guide starts,
/// `companion.guide.unwatch` when it is cleared.
/// App to page: `companion.anchors`, `companion.guide.click`, `companion.guide.focus`,
/// `companion.guide.esc`, `companion.guide.appChanged` (see `Guide/GuideAnchors.swift`).
///
/// An explainer card (M11) closes on Esc too, and the overlay window never takes focus, so the page
/// sends `companion.explain.watch` while a card is open: this feature then watches Esc globally and
/// sends `companion.explain.esc`; `companion.explain.unwatch` ends it (review-2, finding 6).
/// While a lesson is open it also passes on the trackpad's pinches and scrolls over Polly's own
/// windows (`companion.explain.zoom {pinch}` or `{dy}`): a panel that is never key does not always
/// get them into the web view. The lesson's kit ignores this copy when the page had them itself.
@MainActor
final class GuideFeature: CompanionFeature {
    let id = "guide"
    private let anchors = GuideAnchors()
    private var explainEsc: Any?
    private var explainZoom: Any?

    func handle(_ message: BridgeMessage, context: CompanionContext) -> Bool {
        switch message.type {
        case "companion.guide.watch":
            // `targets`: what each element is ({id, role, label, frame}); older pages sent bare ids.
            let targets = (message.body["targets"] as? [[String: Any]])
                ?? ((message.body["els"] as? [String]) ?? []).map { ["id": $0] }
            anchors.display = context.displayFrame
            anchors.start(targets: targets, walk: message.body["walk"] as? Bool ?? false, send: context.send)
            return true
        case "companion.guide.unwatch":
            anchors.stop()
            return true
        case "companion.explain.watch":
            stopExplainEsc()
            explainEsc = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { event in
                guard event.keyCode == 53, !EventSynth.isOurs(event) else { return }
                MainActor.assumeIsolated { context.send(["type": "companion.explain.esc"]) }
            }
            explainZoom = NSEvent.addLocalMonitorForEvents(matching: [.magnify, .scrollWheel]) { event in
                MainActor.assumeIsolated {
                    if event.type == .magnify {
                        context.send(["type": "companion.explain.zoom", "pinch": Double(event.magnification)])
                    } else if event.scrollingDeltaY != 0 {
                        let dy = Double(event.scrollingDeltaY) * (event.hasPreciseScrollingDeltas ? 1 : 12)
                        context.send(["type": "companion.explain.zoom", "dy": dy])
                    }
                }
                return event
            }
            return true
        case "companion.explain.unwatch":
            stopExplainEsc()
            return true
        default:
            return false
        }
    }

    func stop() {
        anchors.stop()
        stopExplainEsc()
    }

    private func stopExplainEsc() {
        if let explainEsc { NSEvent.removeMonitor(explainEsc) }
        explainEsc = nil
        if let explainZoom { NSEvent.removeMonitor(explainZoom) }
        explainZoom = nil
    }
}
