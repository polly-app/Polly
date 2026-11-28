import AppKit

/// The user's ink: while Control + Fn is held, a press-and-drag (a click held on the trackpad, or
/// the mouse button) draws on the screen. The overlay takes every click on its display for the hold,
/// so the press never reaches the app below (with Control down it would open a context menu), and
/// the page draws the stroke. A hold with no drag leaves no marks and the turn's picture is the
/// plain screen. The marks are kept here so a picture taken for that turn shows them too: Polly sees
/// exactly what "this" or "here" meant. Points are global, top-left (Core Graphics) points.
///
/// The page gets `companion.ink` messages: `start`, `points` (page coordinates, in batches of one
/// frame), `end` and `clear`. The overlay's own windows are left out of every capture, so the marks
/// reach the picture only through `draw(on:frame:)`.
@MainActor
final class InkTrail {
    static let shared = InkTrail()

    /// The strokes of the last hold, one per press.
    private(set) var strokes: [[CGPoint]] = []
    /// The button is down: moves draw.
    private var penDown = false
    private var catchMouse: (Bool) -> Void = { _ in }
    /// The overlay gives the clicks back after this long whatever happens (a lost key-up must not
    /// leave the display unclickable).
    private var cap: Timer?
    private static let capSeconds: TimeInterval = 90
    private var endedAt: Date?
    private var live = false
    private var monitors: [Any] = []
    private var pending: [[String: Double]] = []
    private var flush: Timer?
    private var send: (([String: Any]) -> Void)?
    private var display: (() -> CGRect?) = { nil }

    /// How long after the keys are let go a picture still gets the marks (the model may `look`
    /// a little later in the same reply).
    static let keepSeconds: TimeInterval = 180
    private static let maxPoints = 2400
    /// Less movement than this, in points, is a still hand, not a mark.
    static let minLength: CGFloat = 24

    /// The keys went down: start a new trail. The overlay takes the clicks for the hold; a press
    /// starts a stroke, a drag draws it, a release ends it. `pen` (the debug hook's drawn paths)
    /// starts with the pen down and takes no clicks.
    func begin(send: @escaping ([String: Any]) -> Void, display: @escaping () -> CGRect?,
               catchMouse: @escaping (Bool) -> Void = { _ in }, pen: Bool = false) {
        stopWatching()
        self.send = send
        self.display = display
        self.catchMouse = catchMouse
        strokes = []
        endedAt = nil
        live = true
        penDown = pen
        if pen { strokes.append([]) }
        send(["type": "companion.ink", "action": "start"])
        guard !pen else { return }
        catchMouse(true)
        let mask: NSEvent.EventTypeMask = [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .rightMouseDown, .rightMouseDragged, .rightMouseUp]
        // The panel takes the clicks, so they arrive in this app: draw, and keep them from the page.
        if let local = NSEvent.addLocalMonitorForEvents(matching: mask, handler: { [weak self] event in
            MainActor.assumeIsolated { self?.mouse(event) }
            return nil
        }) { monitors.append(local) }
        let timer = Timer(timeInterval: Self.capSeconds, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated { self?.release() }
        }
        RunLoop.main.add(timer, forMode: .common)
        cap = timer
    }

    private func mouse(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown, .rightMouseDown:
            penDown = true
            strokes.append([])
            add(Self.pointer())
        case .leftMouseDragged, .rightMouseDragged:
            add(Self.pointer())
        default:
            add(Self.pointer())
            penDown = false
        }
    }

    /// Gives the clicks back to the apps below.
    private func release() {
        cap?.invalidate()
        cap = nil
        catchMouse(false)
    }

    /// The keys were let go. True when the trail is long enough to count as a mark.
    @discardableResult
    func end() -> Bool {
        guard live else { return hasMarks }
        live = false
        stopWatching()
        sendPending()
        endedAt = Date()
        if !hasMarks { strokes = [] }
        send?(["type": "companion.ink", "action": "end", "marked": hasMarks])
        return hasMarks
    }

    /// A cancelled hold leaves no marks.
    func clear() {
        live = false
        stopWatching()
        strokes = []
        pending = []
        endedAt = nil
        send?(["type": "companion.ink", "action": "clear"])
    }

    /// The marks a picture taken now should show: the ones being drawn, or the last hold's for a
    /// short while after it.
    var recent: [[CGPoint]] {
        if live { return strokes }
        guard let endedAt, Date().timeIntervalSince(endedAt) < Self.keepSeconds else { return [] }
        return strokes
    }

    var hasMarks: Bool { Self.length(strokes) >= Self.minLength }

    nonisolated static func length(_ strokes: [[CGPoint]]) -> CGFloat {
        strokes.reduce(0) { sum, stroke in
            zip(stroke, stroke.dropFirst()).reduce(sum) { $0 + hypot($1.1.x - $1.0.x, $1.1.y - $1.0.y) }
        }
    }

    // MARK: - Points

    /// The pointer in global, top-left points.
    private static func pointer() -> CGPoint {
        CGEvent(source: nil)?.location ?? .zero
    }

    /// One pointer position while the pen is down (a drag, or the debug hook's drawn path).
    func add(_ p: CGPoint) {
        guard live, penDown, !strokes.isEmpty else { return }
        if let last = strokes[strokes.count - 1].last, hypot(p.x - last.x, p.y - last.y) < 2 { return }
        guard strokes.reduce(0, { $0 + $1.count }) < Self.maxPoints else { return }
        strokes[strokes.count - 1].append(p)
        var q = ["x": Double(p.x), "y": Double(p.y), "s": Double(strokes.count - 1)]
        if let page = pagePoint(p) { q["x"] = page.x; q["y"] = page.y }
        pending.append(q)
        if flush == nil {
            let timer = Timer(timeInterval: 1.0 / 60, repeats: false) { [weak self] _ in
                MainActor.assumeIsolated { self?.sendPending() }
            }
            RunLoop.main.add(timer, forMode: .common)
            flush = timer
        }
    }

    /// A global point in the overlay page's coordinates (its display, top-left).
    private func pagePoint(_ p: CGPoint) -> (x: Double, y: Double)? {
        guard let screen = display(), let primary = NSScreen.screens.first?.frame else { return nil }
        let top = primary.maxY - screen.maxY
        return (Double(p.x - screen.minX), Double(p.y - top))
    }

    private func sendPending() {
        flush?.invalidate()
        flush = nil
        guard !pending.isEmpty else { return }
        send?(["type": "companion.ink", "action": "points", "points": pending])
        pending = []
    }

    private func stopWatching() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        penDown = false
        release()
        flush?.invalidate()
        flush = nil
    }

    // MARK: - Into a picture

    /// Draws `strokes` onto a capture of `frame` (global, top-left points), in the colour and
    /// weight the page draws them, so the model sees what the user saw.
    nonisolated static func draw(_ strokes: [[CGPoint]], on image: CGImage, frame: CGRect) -> CGImage {
        guard !strokes.isEmpty, frame.width > 0,
              let ctx = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue)
        else { return image }
        let w = CGFloat(image.width), h = CGFloat(image.height)
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        let scale = w / frame.width
        func map(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x - frame.minX) * scale, y: h - (p.y - frame.minY) * scale) }
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        for (width, color) in [(CGFloat(13), CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.85)),
                               (CGFloat(8), CGColor(srgbRed: 0.357, green: 0.294, blue: 1, alpha: 0.9))] {
            ctx.setLineWidth(max(3, width * scale))
            ctx.setStrokeColor(color)
            for stroke in strokes where stroke.count > 1 {
                ctx.beginPath()
                ctx.move(to: map(stroke[0]))
                stroke.dropFirst().forEach { ctx.addLine(to: map($0)) }
                ctx.strokePath()
            }
        }
        return ctx.makeImage() ?? image
    }
}
