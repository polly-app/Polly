import SwiftUI

/// The app's navigation: a compact segmented control of glass in the middle of the toolbar, one
/// segment per section. The selected segment is a white capsule; ⌘1 to ⌘5 switch.
struct TabPill: View {
    @Environment(AppState.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var selection
    @State private var hovered: NavItem?

    var body: some View {
        HStack(spacing: 0) {
            ForEach(NavItem.allCases) { item in
                tab(item)
            }
        }
        .padding(3)
        .glassEffect(.regular, in: Capsule())
        .environment(\.colorScheme, .light)
    }

    private func tab(_ item: NavItem) -> some View {
        let selected = app.section == item
        return Button {
            app.select(item)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: item.systemImage)
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(selected ? Brand.purple : Brand.ink.opacity(0.55))
                Text(item.title)
                    .font(.system(size: 13, weight: selected ? .semibold : .medium))
                    .lineLimit(1)
                    .fixedSize()
            }
            .foregroundStyle(Brand.ink.opacity(selected ? 1 : (hovered == item ? 0.9 : 0.68)))
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background {
                if selected {
                    Capsule()
                        .fill(Color.white)
                        .shadow(color: .black.opacity(0.12), radius: 1.5, y: 1)
                        .overlay(Capsule().strokeBorder(Color.black.opacity(0.06), lineWidth: 0.5))
                        .matchedGeometryEffect(id: "selected", in: selection)
                } else if hovered == item {
                    Capsule().fill(Color.black.opacity(0.05))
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
        .animation(reduceMotion ? nil : .spring(duration: 0.3, bounce: 0.12), value: app.section)
    }
}

/// Backend status, top right — shown only when something is off (starting, stopped, failed).
/// While everything runs there is nothing to say, so nothing shows. Clicking it opens Agents.
struct StatusChip: View {
    @Environment(AppState.self) private var app

    var body: some View {
        if let label {
            Button {
                app.select(.agents)
            } label: {
                HStack(spacing: 7) {
                    if starting {
                        ProgressView().controlSize(.mini)
                    } else {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(tint)
                    }
                    Text(label)
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(Brand.ink)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .glassEffect(.regular, in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .environment(\.colorScheme, .light)
            .help("Backend status. Click for agents and harnesses.")
            .transition(.opacity)
        }
    }

    private var starting: Bool {
        if case .starting = app.backend.state { return true }
        return false
    }

    private var label: String? {
        switch app.backend.state {
        case .running: nil
        case .starting: "Starting…"
        case .stopped: "Backend offline"
        case .failed: "Backend needs attention"
        }
    }

    private var tint: Color {
        switch app.backend.state {
        case .failed: Brand.bad
        default: Brand.wait
        }
    }
}
