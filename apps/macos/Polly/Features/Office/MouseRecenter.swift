import AppKit
import WebKit

/// Keeps game-style mouse look going past the window edge. The scene reads mouse movement from
/// its own pointer events and hides the cursor over the world with CSS; when the (invisible)
/// cursor drifts toward an edge it asks for `office.recenterMouse`, and the cursor is moved back
/// to the middle of the view.
///
/// WebKit reports the next pointer event's movement from the cursor position, so that event
/// carries the warp's jump on top of the hand's motion. Each recentre is answered with an
/// `office.recenterMouse` message carrying `warp: {dx, dy}`, the offset the cursor was moved by
/// in CSS pixels (zero when nothing moved), so the page can take exactly that out of the event
/// and keep the rest (see `web/src/office/explore/mouseFilter.ts`).
///
/// Nothing here detaches or freezes the cursor, so it can never get stuck: if anything goes
/// wrong, the cursor simply shows again when it leaves the 3D view.
@MainActor
enum MouseRecenter {
    /// Created once: the session-wide event source whose suppression interval governs warps.
    private static let source: CGEventSource? = {
        let source = CGEventSource(stateID: .combinedSessionState)
        // A warp normally mutes local mouse events for a quarter second, which drops the hand's
        // motion right after every recentre (the stutter). No interval: nothing is muted.
        source?.localEventsSuppressionInterval = 0
        return source
    }()

    /// `x`, `y`: the point to move to, in the web view's CSS pixels (top-left origin). Always
    /// answers the page, so it can send the next request. The answer goes out before the warp,
    /// so it reaches the page ahead of the pointer event that carries the jump.
    static func warp(_ webView: WKWebView, toX x: Double, y: Double) {
        let plan = plan(webView, toX: x, y: y)
        WebSurfaces.send(
            ["type": "office.recenterMouse", "warp": ["dx": plan?.offset.x ?? 0, "dy": plan?.offset.y ?? 0]],
            to: webView
        )
        guard let plan else { return }
        _ = source // the zero suppression interval is set before the first warp
        CGWarpMouseCursorPosition(plan.target)
        // Belt and braces: re-associating also cancels any suppression that still applies.
        CGAssociateMouseAndMouseCursorPosition(1)
    }

    /// Where to warp (Quartz display coordinates) and the offset that is in CSS pixels, or nil
    /// when the cursor should stay where it is.
    private static func plan(_ webView: WKWebView, toX x: Double, y: Double) -> (target: CGPoint, offset: CGPoint)? {
        guard let window = webView.window, window.isKeyWindow, NSApp.isActive else { return nil }
        // CSS pixels match AppKit points at page zoom 1. WKWebView is flipped (top-left origin).
        let local = NSPoint(x: x, y: webView.isFlipped ? y : webView.bounds.height - y)
        guard webView.bounds.contains(local) else { return nil }
        // Where the cursor is now, in the same CSS pixels.
        let now = webView.convert(window.convertPoint(fromScreen: NSEvent.mouseLocation), from: nil)
        let nowY = webView.isFlipped ? Double(now.y) : Double(webView.bounds.height - now.y)
        let offset = CGPoint(x: x - Double(now.x), y: y - nowY)
        if abs(offset.x) < 0.5, abs(offset.y) < 0.5 { return nil }

        let onScreen = window.convertPoint(toScreen: webView.convert(local, to: nil))
        // Quartz display coordinates have their origin at the top-left of the main display.
        guard let primary = NSScreen.screens.first else { return nil }
        return (CGPoint(x: onScreen.x, y: primary.frame.maxY - onScreen.y), offset)
    }
}
