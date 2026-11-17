import SwiftUI

struct CompanionView: View {
    @Environment(AppState.self) private var app
    @State private var screenRecording = Permissions.screenRecording
    @State private var accessibility = Permissions.accessibility

    var body: some View {
        PollyPage(item: .companion) {
            overlayCard

            SectionLabel(text: "Permissions").padding(.top, 6)
            HStack(alignment: .top, spacing: UI.gap) {
                PermissionCard(
                    title: "Screen Recording",
                    detail: "Lets the companion see what's on screen so it can help with it.",
                    systemImage: "rectangle.dashed.badge.record",
                    color: Brand.blue,
                    granted: screenRecording,
                    request: Permissions.requestScreenRecording
                )
                PermissionCard(
                    title: "Accessibility",
                    detail: "Lets the companion read window contents and act on your behalf.",
                    systemImage: "hand.point.up.left.fill",
                    color: Brand.purple,
                    granted: accessibility,
                    request: Permissions.requestAccessibility
                )
            }
            HStack {
                Spacer()
                Button {
                    recheck()
                } label: {
                    Label("Check again", systemImage: "arrow.clockwise")
                }
                .buttonStyle(SoftButtonStyle())
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            recheck()
        }
    }

    private var overlayCard: some View {
        let on = app.companion.isOverlayVisible
        return PollyCard(padding: 20) {
            HStack(spacing: 16) {
                IconTile(systemImage: "sparkles", color: Brand.lime, size: 46)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text("Companion overlay").font(UI.heading)
                        if on { Pill(text: "On", color: .green) }
                    }
                    Text("A floating layer above your other apps, where Polly can drop cards and tips.")
                        .font(UI.body)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 12)
                Button("Send a test card") {
                    app.companion.showCard(title: "Hello from Polly",
                                           body: "This card was pushed from Swift into the overlay web view.")
                }
                .buttonStyle(SoftButtonStyle())
                .disabled(!on)
                .opacity(on ? 1 : 0.5)
                Toggle("Show companion overlay", isOn: Binding(
                    get: { on },
                    set: { $0 ? app.companion.showOverlay() : app.companion.hideOverlay() }
                ))
                .toggleStyle(.switch)
                .labelsHidden()
                .tint(Brand.purple)
            }
        }
    }

    private func recheck() {
        screenRecording = Permissions.screenRecording
        accessibility = Permissions.accessibility
    }
}

private struct PermissionCard: View {
    let title: String
    let detail: String
    let systemImage: String
    let color: Color
    let granted: Bool
    let request: () -> Void

    var body: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    IconTile(systemImage: systemImage, color: color, size: 38)
                    Spacer()
                    if granted {
                        Pill(text: "Granted", color: .green, systemImage: "checkmark")
                    } else {
                        Pill(text: "Not granted", color: .orange)
                    }
                }
                Text(title).font(UI.heading)
                Text(detail)
                    .font(UI.body)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                if !granted {
                    Button("Grant access…", action: request)
                        .buttonStyle(PrimaryButtonStyle())
                }
            }
        }
    }
}
