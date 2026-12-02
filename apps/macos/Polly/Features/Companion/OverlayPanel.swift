import AppKit

/// Borderless, transparent panel that floats above all apps and Spaces.
/// Used for the companion overlay and for visual mini apps (e.g. snowfall).
///
/// By default it is click-through (`ignoresMouseEvents = true`), as Snowfall needs. The companion
/// turns on **hit-rect mode**: the page reports the rectangles of its visible parts
/// (`overlay.hitRects`) and the panel takes the mouse only while the pointer is inside one, so a
/// click anywhere else reaches the app below. The panel never becomes key, so the app below keeps
/// its keyboard focus.
final class OverlayPanel: NSPanel {
    /// Rectangles in page points (origin top left) where the panel takes the mouse.
    private(set) var hitRects: [CGRect] = []

    /// Off by default. While on, the panel is click-through except inside `hitRects`.
    /// Turn it off before closing the panel, so the event monitors are removed.
    var hitRectMode = false {
        didSet {
            guard hitRectMode != oldValue else { return }
            if hitRectMode { startMonitors() } else { stopMonitors() }
            updateMouseTaking()
            updatePolling()
        }
    }

    /// Takes every click on the panel, whatever the hit rects say (the user is marking the
    /// screen). Turned off at the end of the hold, and by a cap in `InkTrail`.
    var catchAll = false {
        didSet {
            guard catchAll != oldValue else { return }
            updateMouseTaking()
        }
    }

    private var globalMonitor: Any?
    private var localMonitor: Any?
    /// While there are hit rects, the pointer is also checked on a timer: once the panel takes the
    /// mouse, moves over it reach neither monitor reliably (the web view's tracking area works only
    /// in a key window), and a stale "inside" would leave the whole display eating clicks.
    private var pollTimer: Timer?

    init(screen: NSScreen) {
        super.init(contentRect: screen.frame,
                   styleMask: [.borderless, .nonactivatingPanel],
                   backing: .buffered,
                   defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        ignoresMouseEvents = true
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        isReleasedWhenClosed = false
        // A panel hides when its app is not active by default; the overlay lives over other apps.
        hidesOnDeactivate = false
        setFrame(screen.frame, display: false)
    }

    /// Private Intelligence's ask box: the panel may take the keyboard only while the box is open.
    /// It stays non-activating, so the app in front stays the active app.
    var allowsKey = false

    override var canBecomeKey: Bool { allowsKey }
    override var canBecomeMain: Bool { false }

    /// Replaces the hit rectangles (an empty list passes every click through).
    func setHitRects(_ rects: [CGRect]) {
        hitRects = rects
        updateMouseTaking()
        updatePolling()
    }

    private func updatePolling() {
        let want = hitRectMode && !hitRects.isEmpty
        if want, pollTimer == nil {
            let timer = Timer(timeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.updateMouseTaking() }
            }
            RunLoop.main.add(timer, forMode: .common)
            pollTimer = timer
        } else if !want, let timer = pollTimer {
            timer.invalidate()
            pollTimer = nil
        }
    }

    /// Moves and resizes the panel. The companion uses the notch's frame while idle and the whole
    /// display while something shows.
    func place(_ frame: CGRect) {
        guard self.frame != frame else { return }
        setFrame(frame, display: true)
        updateMouseTaking()
    }

    private func startMonitors() {
        let events: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDragged]
        globalMonitor = NSEvent.addGlobalMonitorForEvents(matching: events) { [weak self] _ in
            MainActor.assumeIsolated { self?.updateMouseTaking() }
        }
        localMonitor = NSEvent.addLocalMonitorForEvents(matching: events) { [weak self] event in
            MainActor.assumeIsolated { self?.updateMouseTaking() }
            return event
        }
    }

    private func stopMonitors() {
        if let globalMonitor { NSEvent.removeMonitor(globalMonitor) }
        if let localMonitor { NSEvent.removeMonitor(localMonitor) }
        globalMonitor = nil
        localMonitor = nil
    }

    /// Takes the mouse only while the pointer is inside a hit rect (and always click-through outside
    /// hit-rect mode).
    private func updateMouseTaking() {
        if catchAll {
            if ignoresMouseEvents { ignoresMouseEvents = false }
            return
        }
        guard hitRectMode else {
            ignoresMouseEvents = true
            return
        }
        let p = NSEvent.mouseLocation
        let page = CGPoint(x: p.x - frame.minX, y: frame.maxY - p.y) // screen (y up) to page (y down)
        let inside = hitRects.contains { $0.contains(page) }
        if ignoresMouseEvents == inside { ignoresMouseEvents = !inside }
    }
}
