import AppKit
import SwiftUI

/// The helper beside System Settings: when Polly sends the user to a privacy pane where an app has
/// to be added by hand (Input Monitoring often never lists an app by itself), a small Polly card sits
/// at the bottom of the System Settings window with Polly's icon to drag into the list, a loop that
/// shows the drag, and the second step (turn the switch on). It follows the window, hides while
/// System Settings is not in front, says so and goes when the permission is granted, and gives up
/// after a few minutes. The same idea as PermissionFlow and the guides other Mac apps show.
@MainActor
final class PermissionGuide {
    static let shared = PermissionGuide()

    private var panel: NSPanel?
    private var timer: Timer?
    private let model = Model()
    private var kind = ""
    private var openedAt = Date()
    private var lastSeen = Date()
    private var closing = false
    /// The debug hook's preview: shown even when the permission is already granted.
    private var preview = false

    static let settingsBundle = "com.apple.systempreferences"
    private static let size = CGSize(width: 400, height: 250)
    private static let giveUpAfter: TimeInterval = 300

    final class Model: ObservableObject {
        @Published var pane = ""
        @Published var done = false
    }

    private static let paneNames = ["inputMonitoring": "Input Monitoring", "accessibility": "Accessibility", "screenRecording": "Screen Recording", "fullDiskAccess": "Full Disk Access"]

    /// Shows the helper for `kind` once System Settings is in front ("inputMonitoring",
    /// "accessibility", "screenRecording"); other kinds need no drag.
    func show(kind: String, preview: Bool = false) {
        guard let pane = Self.paneNames[kind] else { return }
        self.preview = preview
        self.kind = kind
        model.pane = pane
        model.done = false
        closing = false
        openedAt = Date()
        lastSeen = Date()
        if panel == nil { panel = makePanel() }
        timer?.invalidate()
        let t = Timer(timeInterval: 0.2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(t, forMode: .common)
        timer = t
        tick()
    }

    func hide() {
        timer?.invalidate()
        timer = nil
        panel?.orderOut(nil)
        closing = false
    }

    // MARK: - Following System Settings

    private func tick() {
        guard let panel, !closing else { return }
        if !preview, Permissions.snapshot()[kind] == "granted" {
            // Granted: say so where the user is looking, then go.
            model.done = true
            closing = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in self?.hide() }
            return
        }
        if Date().timeIntervalSince(openedAt) > Self.giveUpAfter { return hide() }
        let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier
        guard let window = Self.settingsWindow() else {
            panel.orderOut(nil)
            // System Settings was closed (seen once, gone for a while): the helper goes too.
            if Date().timeIntervalSince(lastSeen) > 4 { hide() }
            return
        }
        lastSeen = Date()
        guard front == Self.settingsBundle else { return panel.orderOut(nil) }
        panel.setFrame(Self.place(in: window), display: true)
        if !panel.isVisible { panel.orderFrontRegardless() }
    }

    /// System Settings' main window in Cocoa coordinates, if it is on screen. Bounds need no
    /// Screen Recording permission (window titles would).
    static func settingsWindow() -> CGRect? {
        guard let pid = NSRunningApplication.runningApplications(withBundleIdentifier: settingsBundle).first?.processIdentifier,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
              let primary = NSScreen.screens.first?.frame else { return nil }
        let rects = list.compactMap { info -> CGRect? in
            guard (info[kCGWindowOwnerPID as String] as? pid_t) == pid, (info[kCGWindowLayer as String] as? Int) == 0,
                  let bounds = info[kCGWindowBounds as String] as? NSDictionary,
                  let r = CGRect(dictionaryRepresentation: bounds), r.width > 300, r.height > 200 else { return nil }
            return CGRect(x: r.minX, y: primary.maxY - r.maxY, width: r.width, height: r.height)
        }
        return rects.max { $0.width * $0.height < $1.width * $1.height }
    }

    /// Over the bottom of the pane's list (right of the sidebar), inside the window.
    static func place(in window: CGRect) -> CGRect {
        let sidebar = min(260, window.width * 0.31)
        let content = CGRect(x: window.minX + sidebar, y: window.minY, width: window.width - sidebar, height: window.height)
        let w = min(size.width, content.width - 24)
        return CGRect(x: content.midX - w / 2, y: content.minY + 18, width: w, height: size.height)
    }

    private func makePanel() -> NSPanel {
        let panel = NSPanel(contentRect: CGRect(origin: .zero, size: Self.size),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        // The clear area over the list lets clicks through to System Settings.
        panel.contentView = NSHostingView(rootView: PermissionGuideView(model: model, close: { [weak self] in self?.hide() }))
        return panel
    }
}

// MARK: - The card

/// A light Polly card: the drag tile with Polly's icon on the left, the two steps on the right, and
/// above it (clear, click-through) a ghost of the icon that rises from the tile into the list, on a
/// loop, so the drag is shown, not described.
struct PermissionGuideView: View {
    @ObservedObject var model: PermissionGuide.Model
    let close: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private let icon = NSApp.applicationIconImage ?? NSImage()
    private static let loop: Double = 2.8

    var body: some View {
        ZStack(alignment: .bottom) {
            card
            if !model.done && !reduceMotion { ghost }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }

    private var card: some View {
        HStack(alignment: .center, spacing: 16) {
            tile
            VStack(alignment: .leading, spacing: 6) {
                Text(model.done ? "Polly is allowed" : "Drag Polly into the list")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Brand.ink)
                Text(model.done
                     ? "\(model.pane) is on. You can close System Settings."
                     : "Then turn on the switch next to Polly. Already in the list? Just switch it on.")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Brand.muted)
                    .fixedSize(horizontal: false, vertical: true)
                if !model.done {
                    HStack(spacing: 6) {
                        step(1, "Drag Polly up")
                        step(2, "Switch it on")
                    }
                    .padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .frame(height: 128)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(.white)
                .shadow(color: Brand.shadow.opacity(0.22), radius: 18, y: 8)
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Brand.ink.opacity(0.08)))
        )
        .overlay(alignment: .topTrailing) {
            Button(action: close) {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(Brand.muted)
                    .frame(width: 22, height: 22)
                    .background(Circle().fill(Brand.card2))
            }
            .buttonStyle(.plain)
            .padding(10)
            .accessibilityLabel("Close")
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 8)
        .animation(.spring(duration: 0.35), value: model.done)
    }

    /// Polly's icon on a dashed well: drag it out (a file URL of this app, as Finder would).
    private var tile: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(model.done ? Brand.good.opacity(0.12) : Brand.card2)
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(model.done ? Brand.good.opacity(0.5) : Brand.purple.opacity(0.45), style: StrokeStyle(lineWidth: 1.5, dash: model.done ? [] : [5, 4]))
            if model.done {
                Image(systemName: "checkmark")
                    .font(.system(size: 28, weight: .bold))
                    .foregroundStyle(Brand.good)
                    .transition(.scale.combined(with: .opacity))
            } else {
                Image(nsImage: icon)
                    .resizable()
                    .frame(width: 58, height: 58)
                    .onDrag { NSItemProvider(object: Bundle.main.bundleURL as NSURL) } preview: {
                        Image(nsImage: icon).resizable().frame(width: 64, height: 64)
                    }
                    .help("Drag Polly into the list in System Settings")
            }
        }
        .frame(width: 88, height: 88)
        .accessibilityLabel(model.done ? "Allowed" : "Polly. Drag into the list in System Settings")
    }

    private func step(_ n: Int, _ text: String) -> some View {
        HStack(spacing: 5) {
            Text("\(n)")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 16, height: 16)
                .background(Circle().fill(Brand.purple))
            Text(text)
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(Brand.ink)
        }
        .padding(.leading, 3)
        .padding(.trailing, 8)
        .padding(.vertical, 3)
        .background(Capsule().fill(Brand.card2))
    }

    /// The loop: a pointer presses the tile, lifts a see-through copy of the icon and carries it up
    /// along a curve past the card's top edge, into the list, where it fades. Drawn in the whole
    /// view's space: the clear area above the card is where the list is.
    private var ghost: some View {
        GeometryReader { geo in
            TimelineView(.animation) { timeline in
                let t = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: Self.loop) / Self.loop
                let press = min(1, t / 0.14)
                let carry = max(0, min(1, (t - 0.14) / 0.62))
                let eased = carry < 0.5 ? 2 * carry * carry : 1 - pow(-2 * carry + 2, 2) / 2
                // The tile's centre: 8 + 16 + 44 from the left; the card (128 tall) sits 8 above the bottom.
                let start = CGPoint(x: 68, y: geo.size.height - 8 - 64)
                let at = CGPoint(x: start.x + 80 * eased, y: start.y - 150 * eased - sin(eased * .pi) * 16)
                let fade = t > 0.8 ? max(0, 1 - (t - 0.8) / 0.12) : 1
                ZStack(alignment: .topLeading) {
                    if carry > 0 {
                        Image(nsImage: icon)
                            .resizable()
                            .frame(width: 46, height: 46)
                            .opacity(0.8 * fade)
                            .shadow(color: Brand.shadow.opacity(0.25), radius: 8, y: 4)
                    }
                    ZStack {
                        Image(systemName: "cursorarrow").font(.system(size: 19, weight: .black)).foregroundStyle(.white)
                        Image(systemName: "cursorarrow").font(.system(size: 17)).foregroundStyle(.black)
                    }
                    .offset(x: 20, y: 22)
                    .scaleEffect(carry == 0 ? 1 - 0.14 * sin(press * .pi) : 1)
                    .opacity(fade)
                }
                .frame(width: 60, height: 60)
                .position(at)
            }
        }
        .allowsHitTesting(false)
    }
}
