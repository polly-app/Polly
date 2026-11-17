import SwiftUI

/// The app's navigation: one white puffy capsule in the middle of the toolbar, a tab per section.
/// The selected tab is a glossy purple pill.
struct TabPill: View {
    @Environment(AppState.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var selection
    @State private var hovered: NavItem?

    var body: some View {
        HStack(spacing: 2) {
            ForEach(NavItem.allCases) { item in
                tab(item)
            }
        }
        .padding(4)
        .background(PuffySurface(shape: Capsule(), lift: 0.6))
        .environment(\.colorScheme, .light)
    }

    private func tab(_ item: NavItem) -> some View {
        let selected = app.section == item
        return Button {
            app.select(item)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: item.systemImage)
                    .font(.system(size: 12, weight: .bold))
                    .symbolRenderingMode(.hierarchical)
                Text(item.title)
                    .font(.urbanist(13.5, selected ? 800 : 650))
                    .lineLimit(1)
                    .fixedSize()
            }
            .foregroundStyle(selected ? Color.white : Brand.ink.opacity(hovered == item ? 0.95 : 0.7))
            .padding(.horizontal, 14)
            .padding(.vertical, 7)
            .background {
                if selected {
                    Capsule()
                        .fill(
                            LinearGradient(colors: [Brand.purpleLight, Brand.purple], startPoint: .top, endPoint: .bottom)
                                .shadow(.inner(color: .white.opacity(0.45), radius: 0, y: 2))
                                .shadow(.inner(color: .black.opacity(0.18), radius: 0, y: -3))
                        )
                        .shadow(color: Brand.purple.opacity(0.45), radius: 6, y: 3)
                        .matchedGeometryEffect(id: "selected", in: selection)
                } else if hovered == item {
                    Capsule().fill(Brand.card2)
                }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .onHover { inside in
            if inside { hovered = item } else if hovered == item { hovered = nil }
        }
        .help("\(item.title)  ⌘\(item.shortcutIndex)")
        .accessibilityLabel(item.title)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
        .animation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.25), value: app.section)
    }
}

/// Backend and agent status, top right. Clicking it opens the Agents page.
struct StatusChip: View {
    @Environment(AppState.self) private var app

    var body: some View {
        Button {
            app.select(.agents)
        } label: {
            HStack(spacing: 7) {
                StatusDot(color: color, pulsing: pulsing)
                Text(label)
                    .font(.urbanist(13, 700))
                    .foregroundStyle(Brand.ink)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(PuffySurface(shape: Capsule(), lift: 0.6))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .environment(\.colorScheme, .light)
        .help("Backend status. Click for agents and harnesses.")
    }

    private var label: String {
        switch app.backend.state {
        case .running: "Online"
        case .starting: "Starting…"
        case .stopped: "Offline"
        case .failed: "Needs attention"
        }
    }

    private var color: Color {
        switch app.backend.state {
        case .running: Brand.good
        case .starting: Brand.wait
        case .stopped: Brand.muted
        case .failed: Brand.bad
        }
    }

    private var pulsing: Bool {
        if case .starting = app.backend.state { return true }
        return false
    }
}

/// A small coloured status light, with an optional breathing halo.
struct StatusDot: View {
    let color: Color
    var pulsing = false
    @State private var on = false

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: 8, height: 8)
            .background(
                Circle()
                    .fill(color.opacity(0.35))
                    .scaleEffect(pulsing && on ? 2.4 : 1.7)
                    .opacity(pulsing && on ? 0 : 1)
            )
            .onAppear {
                guard pulsing else { return }
                withAnimation(.easeOut(duration: 1.2).repeatForever(autoreverses: false)) { on = true }
            }
            .onChange(of: pulsing) { _, now in
                on = false
                if now { withAnimation(.easeOut(duration: 1.2).repeatForever(autoreverses: false)) { on = true } }
            }
    }
}
