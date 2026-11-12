import AppKit
import Observation
import SwiftUI

/// Snow falling across every screen, drawn in click-through overlay panels.
/// Next step: use the Accessibility API to let snow settle on top of app windows.
@MainActor
@Observable
final class SnowfallMiniApp: MiniApp {
    let id = "snowfall"
    let name = "Snowfall"
    let summary = "Snow drifts down over your desktop."
    let systemImage = "snowflake"
    private(set) var isRunning = false

    @ObservationIgnored private var panels: [OverlayPanel] = []

    func start() {
        guard !isRunning else { return }
        panels = NSScreen.screens.map { screen in
            let panel = OverlayPanel(screen: screen)
            let host = NSHostingView(rootView: SnowfallView())
            host.frame = CGRect(origin: .zero, size: screen.frame.size)
            host.autoresizingMask = [.width, .height]
            panel.contentView = host
            panel.orderFrontRegardless()
            return panel
        }
        isRunning = true
    }

    func stop() {
        panels.forEach { $0.close() }
        panels = []
        isRunning = false
    }
}

private struct Flake {
    var x: Double      // 0...1 of width
    var phase: Double  // horizontal sway offset
    var speed: Double  // fraction of height per second
    var size: Double
    var start: Double  // vertical offset 0...1
}

struct SnowfallView: View {
    private let flakes: [Flake] = (0..<160).map { _ in
        Flake(x: .random(in: 0...1), phase: .random(in: 0...(2 * .pi)),
              speed: .random(in: 0.04...0.12), size: .random(in: 2...5), start: .random(in: 0...1))
    }

    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, size in
                let t = timeline.date.timeIntervalSinceReferenceDate
                for f in flakes {
                    let y = (f.start + t * f.speed).truncatingRemainder(dividingBy: 1) * size.height
                    let x = f.x * size.width + sin(t * 0.8 + f.phase) * 18
                    let rect = CGRect(x: x, y: y, width: f.size, height: f.size)
                    context.fill(Path(ellipseIn: rect), with: .color(.white.opacity(0.85)))
                }
            }
        }
        .allowsHitTesting(false)
    }
}
