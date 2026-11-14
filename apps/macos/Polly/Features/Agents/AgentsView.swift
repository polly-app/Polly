import SwiftUI

/// The engine room: backend status, which agent CLIs (ACP harnesses) are installed, and the log.
struct AgentsView: View {
    @Environment(AppState.self) private var app
    @State private var harnesses: [HarnessStatus] = []
    @State private var error: String?
    @State private var loading = false
    @State private var showLog = false

    var body: some View {
        PollyPage(item: .agents) {
            Button {
                Task { await load() }
            } label: {
                Label("Refresh", systemImage: "arrow.clockwise")
            }
            .buttonStyle(SoftButtonStyle())
            .disabled(loading)
        } content: {
            backendCard

            HStack(alignment: .firstTextBaseline) {
                SectionLabel(text: "Harnesses")
                Spacer()
                if !harnesses.isEmpty {
                    Text("\(installedCount) of \(harnesses.count) ready")
                        .font(UI.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.top, 6)

            if let error {
                PollyCard {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(UI.body)
                        .foregroundStyle(Brand.pink)
                }
            }

            if harnesses.isEmpty && error == nil {
                PollyCard {
                    HStack(spacing: 10) {
                        if case .running = app.backend.state { ProgressView().controlSize(.small) }
                        Text(emptyText).font(UI.body).foregroundStyle(.secondary)
                    }
                }
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 270), spacing: UI.gap)], spacing: UI.gap) {
                    ForEach(harnesses) { HarnessCard(harness: $0) }
                }
            }

            logCard
        }
        .task(id: app.backend.state) { await load() }
    }

    private var installedCount: Int { harnesses.filter(\.installed).count }

    private var emptyText: String {
        switch app.backend.state {
        case .running: "Looking for agent CLIs on this Mac…"
        case .starting: "Waiting for the backend to start…"
        case .stopped, .failed: "Start the backend to see which agents are available."
        }
    }

    private var backendCard: some View {
        PollyCard(padding: 20) {
            HStack(spacing: 16) {
                IconTile(systemImage: "bolt.horizontal.fill", color: statusColor, size: 46)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text("Backend").font(UI.heading)
                        Pill(text: statusTitle, color: statusColor)
                    }
                    Text(statusDetail)
                        .font(UI.body)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                        .textSelection(.enabled)
                }
                Spacer(minLength: 12)
                Button {
                    app.backend.restart()
                } label: {
                    Label("Restart", systemImage: "arrow.triangle.2.circlepath")
                }
                .buttonStyle(PrimaryButtonStyle())
            }
        }
    }

    private var logCard: some View {
        PollyCard(padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    withAnimation(.spring(duration: 0.3)) { showLog.toggle() }
                } label: {
                    HStack {
                        Image(systemName: "terminal.fill").foregroundStyle(.secondary)
                        Text("Backend log").font(UI.heading)
                        Spacer()
                        Image(systemName: "chevron.down")
                            .font(.system(size: 12, weight: .bold))
                            .rotationEffect(.degrees(showLog ? 180 : 0))
                            .foregroundStyle(.secondary)
                    }
                    .padding(18)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if showLog {
                    ScrollView {
                        Text(logText)
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.85))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                            .padding(14)
                    }
                    .frame(height: 200)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color(white: 0.08)))
                    .padding([.horizontal, .bottom], 14)
                    .transition(.opacity)
                }
            }
        }
    }

    private var logText: String {
        let lines = app.backend.logTail.suffix(60)
        return lines.isEmpty ? "Nothing logged yet." : lines.joined(separator: "\n")
    }

    private var statusTitle: String {
        switch app.backend.state {
        case .running: "Running"
        case .starting: "Starting"
        case .stopped: "Stopped"
        case .failed: "Failed"
        }
    }

    private var statusDetail: String {
        switch app.backend.state {
        case .running(let port): "Listening on 127.0.0.1:\(port). Agents talk to Polly through it."
        case .starting: "Spinning up the Python sidecar…"
        case .stopped: "Not running. Restart it to bring your agents online."
        case .failed(let reason): reason
        }
    }

    private var statusColor: Color {
        switch app.backend.state {
        case .running: .green
        case .starting: Brand.yellow
        case .stopped: .gray
        case .failed: Brand.pink
        }
    }

    private func load() async {
        guard let client = BackendClient(app.backend) else {
            harnesses = []
            return
        }
        loading = true
        defer { loading = false }
        do {
            let list = try await client.harnesses()
            withAnimation(.spring(duration: 0.35)) {
                harnesses = list
                error = nil
            }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One agent CLI: who it is, whether it's on this Mac, and the command Polly runs.
private struct HarnessCard: View {
    let harness: HarnessStatus
    @State private var hovering = false

    var body: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    Monogram(name: harness.name, color: color)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(harness.name).font(UI.heading)
                        if harness.installed {
                            Pill(text: "Ready", color: .green, systemImage: "checkmark")
                        } else {
                            Pill(text: "Not installed", color: .secondary)
                        }
                    }
                    Spacer(minLength: 0)
                }
                Text(harness.command.joined(separator: " "))
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(.primary.opacity(0.05)))
                    .help(harness.command.joined(separator: " "))
                if !harness.installed, let url = URL(string: harness.docs) {
                    Link(destination: url) {
                        Label("How to install", systemImage: "arrow.up.right")
                            .font(.system(size: 12, weight: .bold, design: .rounded))
                    }
                    .foregroundStyle(Brand.purple)
                }
            }
        }
        .opacity(harness.installed ? 1 : 0.85)
        .scaleEffect(hovering ? 1.01 : 1)
        .animation(.spring(duration: 0.25), value: hovering)
        .onHover { hovering = $0 }
    }

    /// Matches the harness colours used for agents in the 3D office.
    private var color: Color {
        switch harness.id {
        case "kiro": Brand.purple
        case "claude-code": Color(hex: 0xD97757)
        case "codex": Color(hex: 0x10A37F)
        case "gemini": Brand.blue
        case "opencode": Color(hex: 0xF5A524)
        case "goose": Brand.pink
        default: .gray
        }
    }
}

private struct Monogram: View {
    let name: String
    let color: Color

    var body: some View {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
            .fill(color.gradient)
            .frame(width: 40, height: 40)
            .overlay(
                Text(String(name.prefix(1)))
                    .font(.system(size: 18, weight: .heavy, design: .rounded))
                    .foregroundStyle(.white)
            )
            .shadow(color: color.opacity(0.35), radius: 5, y: 2)
            .accessibilityHidden(true)
    }
}
