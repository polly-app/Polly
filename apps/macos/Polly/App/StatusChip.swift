import SwiftUI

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
