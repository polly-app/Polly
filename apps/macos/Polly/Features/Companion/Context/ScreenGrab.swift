import AppKit
import ScreenCaptureKit

/// One still of the focused window or display, for `look`, `locate` and a thin tree. Held in memory
/// and returned as bytes: it is never written to disk (requirement 3.4). Polly's own windows are
/// left out by process id: a window capture shows only the chosen window, and a display capture
/// excludes every window Polly owns.
enum ScreenGrab {
    struct Shot {
        let jpeg: Data
        /// x, y, w, h in global points.
        let frame: CGRect
        /// The picture's size in pixels (positions on it are given in these).
        let size: CGSize
    }

    enum Failure: Error { case noWindow, noDisplay, encode }

    static let longSide: CGFloat = 1568

    /// `scope`: "window" (the app's focused window) or "screen" (the display it is on).
    /// `rules` is the snapshot op's own args (`deny`, `knownBrowsers`): a screen capture leaves out every
    /// window of a deny-listed app and every private browser window on the display, not only the
    /// front app's (review-2, finding 4).
    /// On the main actor: `rules` is the reader's own dictionary, not Sendable.
    @MainActor
    /// `ink`: the user's marks (global points), drawn onto the picture (Polly's own windows,
    /// where the page draws them, are never in it).
    /// `region` (global points): a close-up of that part of its display, enlarged up to 3 times, so a
    /// small control can be pointed at precisely.
    static func capture(pid: pid_t, windowTitle: String, scope: String, rules: [String: Any] = [:], ink: [[CGPoint]] = [], region: CGRect? = nil) async throws -> Shot {
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let own = ProcessInfo.processInfo.processIdentifier
        var filter: SCContentFilter
        var frame: CGRect
        var source: CGRect?
        let windows = content.windows.filter { $0.owningApplication?.processID == pid && $0.windowLayer == 0 }
        let window = windows.first { !windowTitle.isEmpty && $0.title == windowTitle }
            ?? windows.max { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }
        let hidden = content.windows.filter { w in
            if w.owningApplication?.processID == own { return true }
            let why = ContextReader.blockedReason(
                args: rules, name: w.owningApplication?.applicationName ?? "",
                bundle: w.owningApplication?.bundleIdentifier ?? "", title: w.title ?? "")
            return why == "deny" || why == "private"
        }
        if let region, let display = content.displays.first(where: { $0.frame.intersects(region) }) {
            let clip = region.intersection(display.frame)
            filter = SCContentFilter(display: display, excludingWindows: hidden)
            frame = clip
            source = CGRect(x: clip.minX - display.frame.minX, y: clip.minY - display.frame.minY, width: clip.width, height: clip.height)
        } else if scope == "window", let window {
            filter = SCContentFilter(desktopIndependentWindow: window)
            frame = window.frame
        } else {
            let center = window.map { CGPoint(x: $0.frame.midX, y: $0.frame.midY) }
            guard let display = content.displays.first(where: { center.map($0.frame.contains) ?? false })
                ?? content.displays.first else { throw Failure.noDisplay }
            filter = SCContentFilter(display: display, excludingWindows: hidden)
            frame = display.frame
        }
        // A close-up is enlarged (up to 3 times its points); a window or a display is shrunk to fit.
        let scale = source != nil ? min(3, longSide / max(frame.width, frame.height, 1)) : min(1, longSide / max(frame.width, frame.height, 1))
        let config = SCStreamConfiguration()
        if let source { config.sourceRect = source }
        config.width = max(1, Int(frame.width * scale))
        config.height = max(1, Int(frame.height * scale))
        config.showsCursor = false
        let shot = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        let image = InkTrail.draw(ink, on: shot, frame: frame)
        let rep = NSBitmapImageRep(cgImage: image)
        guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.7]) else { throw Failure.encode }
        return Shot(jpeg: jpeg, frame: frame, size: CGSize(width: image.width, height: image.height))
    }
}
