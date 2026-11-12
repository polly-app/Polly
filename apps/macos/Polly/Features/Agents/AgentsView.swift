import SwiftUI

/// Backend status and which ACP harnesses are installed on this Mac.
struct AgentsView: View {
    @Environment(AppState.self) private var app
    @State private var harnesses: [HarnessStatus] = []
    @State private var error: String?

    var body: some View {
        Form {
            Section("Backend") {
                LabeledContent("Status", value: statusText)
                Button("Restart backend") { app.backend.restart() }
            }

            Section("Harnesses") {
                if let error { Text(error).foregroundStyle(.red) }
                ForEach(harnesses) { h in
                    LabeledContent {
                        if h.installed {
                            Label("Installed", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                        } else if let url = URL(string: h.docs) {
                            Link("Not installed", destination: url)
                        }
                    } label: {
                        Text(h.name)
                        Text(h.command.joined(separator: " ")).font(.caption.monospaced())
                    }
                }
            }

            Section("Backend log") {
                ScrollView {
                    Text(app.backend.logTail.suffix(40).joined(separator: "\n"))
                        .font(.caption.monospaced())
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                }
                .frame(minHeight: 120)
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Agents & Harnesses")
        .task(id: app.backend.state) { await load() }
    }

    private var statusText: String {
        switch app.backend.state {
        case .stopped: "Stopped"
        case .starting: "Starting…"
        case .running(let port): "Running on 127.0.0.1:\(port)"
        case .failed(let reason): "Failed: \(reason)"
        }
    }

    private func load() async {
        guard let client = BackendClient(app.backend) else { return }
        do {
            harnesses = try await client.harnesses()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}
