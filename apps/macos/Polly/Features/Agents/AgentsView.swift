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
            .buttonStyle(RoundIconButtonStyle(size: 44))
            .disabled(loading)
            .help("Refresh")
        } content: {
            backendCard

            HStack(alignment: .center, spacing: 10) {
                SectionLabel(text: "Harnesses")
                if !harnesses.isEmpty {
                    CountBadge(text: "\(installedCount) of \(harnesses.count) ready")
                }
                Spacer()
            }
            .padding(.top, 6)

            if let error {
                PollyCard {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(UI.body)
                        .foregroundStyle(Brand.bad)
                }
            }

            if harnesses.isEmpty && error == nil {
                PollyCard {
                    HStack(spacing: 10) {
                        if case .running = app.backend.state { ProgressView().controlSize(.small).tint(Brand.purple) }
                        Text(emptyText).font(UI.body).foregroundStyle(Brand.muted)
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
        PollyCard(padding: 22, radius: 32) {
            HStack(spacing: 16) {
                IconTile(systemImage: "bolt.horizontal.fill", color: Brand.purple, size: 50)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text("Backend").font(UI.heading)
                        Pill(text: statusTitle, color: statusColor)
                    }
                    Text(statusDetail)
                        .font(UI.body)
                        .foregroundStyle(Brand.muted)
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
                        Image(systemName: "terminal.fill").foregroundStyle(Brand.purple)
                        Text("Backend log").font(UI.heading)
                        Spacer()
                        Image(systemName: "chevron.down")
                            .font(.system(size: 12, weight: .bold))
                            .rotationEffect(.degrees(showLog ? 180 : 0))
                            .foregroundStyle(Brand.purple)
                    }
                    .padding(20)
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
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Brand.ink))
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
        case .running: Brand.good
        case .starting: Brand.wait
        case .stopped: Brand.muted
        case .failed: Brand.bad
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
                            Pill(text: "Ready", color: Brand.good)
                        } else {
                            Pill(text: "Not installed", color: Brand.muted)
                        }
                    }
                    Spacer(minLength: 0)
                }
                Text(harness.command.joined(separator: " "))
                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .insetWell()
                    .help(harness.command.joined(separator: " "))
                if !harness.installed, let url = URL(string: harness.docs) {
                    Link(destination: url) {
                        Label("How to install", systemImage: "arrow.up.right")
                            .font(.urbanist(13, 700))
                    }
                    .foregroundStyle(Brand.purple)
                }
            }
        }
        .opacity(harness.installed ? 1 : 0.9)
        .offset(y: hovering ? -2 : 0)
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
        case "goose": Brand.lime
        case "hermes": Brand.yellow
        default: .gray
        }
    }
}

private struct Monogram: View {
    let name: String
    let color: Color

    var body: some View {
        // A round sticker: coloured face, thick white edge, soft shadow.
        Circle()
            .fill(
                LinearGradient(colors: [color.mix(with: .white, by: 0.25), color], startPoint: .top, endPoint: .bottom)
                    .shadow(.inner(color: .white.opacity(0.45), radius: 0, y: 2))
            )
            .frame(width: 44, height: 44)
            .overlay(
                Text(String(name.prefix(1)))
                    .font(.anton(22))
                    .foregroundStyle(IconTile.glyph(on: color))
            )
            .overlay(Circle().strokeBorder(.white, lineWidth: 3))
            .shadow(color: Brand.shadow.opacity(0.3), radius: 6, y: 4)
            .accessibilityHidden(true)
    }
}
