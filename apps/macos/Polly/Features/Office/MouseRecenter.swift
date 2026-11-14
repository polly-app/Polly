import AppKit
import WebKit

/// Keeps game-style mouse look going past the window edge. The scene reads mouse movement from
/// its own pointer events and hides the cursor over the world with CSS; when the (invisible)
/// cursor drifts toward an edge it asks for `office.recenterMouse`, and the cursor is moved back
/// to the middle of the view.
///
/// Nothing here detaches or freezes the cursor, so it can never get stuck: if anything goes
/// wrong, the cursor simply shows again when it leaves the 3D view.
@MainActor
enum MouseRecenter {
    /// `x`, `y`: the point to move to, in the web view's CSS pixels (top-left origin).
    static func warp(_ webView: WKWebView, toX x: Double, y: Double) {
        guard let window = webView.window, window.isKeyWindow, NSApp.isActive else { return }
        // CSS pixels match AppKit points at page zoom 1. WKWebView is flipped (top-left origin).
        let local = NSPoint(x: x, y: webView.isFlipped ? y : webView.bounds.height - y)
        guard webView.bounds.contains(local) else { return }
        let inWindow = webView.convert(local, to: nil)
        let onScreen = window.convertPoint(toScreen: inWindow)
        // Quartz display coordinates have their origin at the top-left of the main display.
        guard let primary = NSScreen.screens.first else { return }
        let target = CGPoint(x: onScreen.x, y: primary.frame.maxY - onScreen.y)
        CGWarpMouseCursorPosition(target)
        // A warp normally mutes the mouse for a quarter second; re-associating cancels that.
        CGAssociateMouseAndMouseCursorPosition(1)
    }
}
