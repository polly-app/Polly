import SwiftUI

struct CompanionView: View {
    @Environment(AppState.self) private var app
    @State private var screenRecording = Permissions.screenRecording
    @State private var accessibility = Permissions.accessibility

    var body: some View {
        Form {
            Section("Overlay") {
                Toggle("Show companion overlay", isOn: Binding(
                    get: { app.companion.isOverlayVisible },
                    set: { $0 ? app.companion.showOverlay() : app.companion.hideOverlay() }
                ))
                Button("Send test card") {
                    app.companion.showCard(title: "Hello from Polly",
                                           body: "This card was pushed from Swift into the overlay web view.")
                }
                .disabled(!app.companion.isOverlayVisible)
            }

            Section("Permissions") {
                permissionRow("Screen Recording", granted: screenRecording) {
                    Permissions.requestScreenRecording()
                }
                permissionRow("Accessibility", granted: accessibility) {
                    Permissions.requestAccessibility()
                }
                Button("Re-check") {
                    screenRecording = Permissions.screenRecording
                    accessibility = Permissions.accessibility
                }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Companion")
    }

    private func permissionRow(_ name: String, granted: Bool, request: @escaping () -> Void) -> some View {
        LabeledContent(name) {
            if granted {
                Label("Granted", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            } else {
                Button("Grant…", action: request)
            }
        }
    }
}
