import AVFoundation
import SwiftUI

/// The Companion page: the on switch with the first-run consent, what macOS must allow, the
/// hotkeys, the brain, the deny list and "Delete my companion data". The settings live in
/// `CompanionSettings` (the backend keeps them); this page only shows and changes them.
struct CompanionView: View {
    @Environment(AppState.self) private var app
    @State private var screenRecording = Permissions.screenRecording
    @State private var accessibility = Permissions.accessibility
    @State private var inputMonitoring = Permissions.inputMonitoring
    @State private var microphone = Permissions.microphone == .authorized
    @State private var newDeny = ""
    @State private var confirmDelete = false

    private var settings: CompanionSettings { app.companion.settings }

    var body: some View {
        PollyPage(item: .companion) {
            switchCard

            if settings.consentShown && settings.wire.needsConsent {
                consentCard
            }

            SectionLabel(text: "Permissions").padding(.top, 6)
            Text("Polly asks for each one only when it needs it. It works with what you allow.")
                .font(UI.body)
                .foregroundStyle(Brand.muted)
            HStack(alignment: .top, spacing: UI.gap) {
                PermissionCard(
                    title: "Microphone",
                    detail: "Lets Polly hear you while you hold the keys.",
                    systemImage: "mic.fill",
                    color: Brand.good,
                    granted: microphone,
                    request: { Task { microphone = await Permissions.requestMicrophone() } }
                )
                PermissionCard(
                    title: "Input Monitoring",
                    detail: "Lets Polly see the hotkey, and only the hotkey.",
                    systemImage: "keyboard",
                    color: Brand.yellow,
                    granted: inputMonitoring,
                    request: Permissions.requestInputMonitoring
                )
            }
            HStack(alignment: .top, spacing: UI.gap) {
                PermissionCard(
                    title: "Screen Recording",
                    detail: "Lets the companion see what's on screen so it can help with it. Without it, Polly reads window text only.",
                    systemImage: "rectangle.dashed.badge.record",
                    color: Brand.blue,
                    granted: screenRecording,
                    request: Permissions.requestScreenRecording
                )
                PermissionCard(
                    title: "Accessibility",
                    detail: "Lets the companion read window contents and act on your behalf. Without it, Polly cannot guide or act.",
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

            SectionLabel(text: "Hotkeys").padding(.top, 6)
            hotkeyCard

            SectionLabel(text: "Brain").padding(.top, 6)
            brainCard

            SectionLabel(text: "Never read these apps").padding(.top, 6)
            denyCard

            SectionLabel(text: "Your data").padding(.top, 6)
            dataCard

            #if DEBUG
            debugCard
            #endif
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            recheck()
        }
        .task { await settings.refresh() }
    }

    // MARK: - Cards

    private var switchCard: some View {
        PollyCard(padding: 22, radius: 32) {
            HStack(spacing: 16) {
                IconTile(systemImage: "sparkles", color: Brand.purple, size: 50)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Polly in the notch").font(UI.heading)
                    Text("Hold Control + Fn to talk. Off means nothing is read, heard or sent, and the backend refuses every companion request.")
                        .font(UI.body)
                        .foregroundStyle(Brand.muted)
                        .fixedSize(horizontal: false, vertical: true)
                    if let message = settings.message {
                        Text(message).font(UI.body).foregroundStyle(Brand.bad)
                    }
                }
                Spacer(minLength: 12)
                Toggle("Companion on", isOn: Binding(
                    get: { settings.enabled },
                    set: { on in Task { await settings.setEnabled(on) } }
                ))
                .toggleStyle(.switch)
                .labelsHidden()
                .tint(Brand.purple)
                .disabled(!settings.loaded)
            }
        }
    }

    private var consentCard: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 10) {
                Text(ConsentCopy.title).font(UI.heading)
                Text(ConsentCopy.reads)
                Text(ConsentCopy.when)
                Text(ConsentCopy.leaves)
                ForEach(Array(ConsentCopy.calls.enumerated()), id: \.offset) { index, line in
                    Text("\(index + 1). \(line)").padding(.leading, 12)
                }
                Text(ConsentCopy.terms)
                Text(ConsentCopy.never)
                Text(ConsentCopy.off)
                HStack {
                    Button(ConsentCopy.accept) { Task { await settings.acceptConsent() } }
                        .buttonStyle(PrimaryButtonStyle())
                    Button(ConsentCopy.decline) { settings.consentShown = false }
                        .buttonStyle(SoftButtonStyle())
                }
                .padding(.top, 4)
            }
            .font(UI.body)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var hotkeyCard: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 12) {
                row("Hold to talk", "Control + Fn. If that key opens the emoji picker or dictation, set \"Press fn key to\" to \"Do Nothing\" in Keyboard settings. On newer Macs it is the Globe key.") {
                    Text(app.companion.isOverlayVisible ? "Listening for it" : "Off").foregroundStyle(Brand.muted)
                }
                row("Second hotkey", "For keyboards with no Fn key.") {
                    Picker("Second hotkey", selection: Binding(
                        get: { settings.wire.hotkey2 },
                        set: { value in Task { await settings.patch(["hotkey2": value]) } }
                    )) {
                        Text("None").tag("")
                        Text("Control + Option + Space").tag("control+option+space")
                        Text("Control + Option + J").tag("control+option+j")
                        Text("Control + Shift + Space").tag("control+shift+space")
                        Text("Command + Option + Space").tag("command+option+space")
                    }
                    .labelsHidden()
                    .frame(width: 220)
                }
                switchRow("Hands-free", "Press the hotkey once to start and again to stop, instead of holding.", settings.wire.handsFree, "handsFree")
            }
        }
    }

    private var brainCard: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 12) {
                row("Harness for the brain", "Polly hands bigger jobs to this coding agent.") {
                    Picker("Harness", selection: Binding(
                        get: { settings.wire.harness },
                        set: { value in Task { await settings.patch(["harness": value]) } }
                    )) {
                        Text("The office's harness").tag("")
                        ForEach(settings.harnesses) { Text($0.name).tag($0.id) }
                    }
                    .labelsHidden()
                    .frame(width: 220)
                }
                switchRow("Keep the brain ready", "Starts the brain ahead of your first ask. Faster, and it uses your harness's quota sooner.", settings.wire.warmBrain, "warmBrain")
                switchRow("Let Polly use my Mac", "Lets Polly open apps, click, type and press keys for you, in the app you are using. It asks before it sends, posts, buys, deletes or signs in, and never types into password fields. Esc stops it.", settings.wire.computerUse, "computerUse")
                switchRow("Read browser windows", "Also read browsers other than Safari, Chrome, Edge and Brave. Private windows are not detected in them.", settings.wire.browsers, "browsers")
            }
        }
    }

    private var denyCard: some View {
        PollyCard {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(settings.wire.denyApps, id: \.self) { name in
                    HStack {
                        Text(name).font(UI.body)
                        Spacer()
                        Button("Remove") { Task { await settings.removeDeny(name) } }
                            .buttonStyle(SoftButtonStyle())
                            .accessibilityLabel("Remove \(name)")
                    }
                }
                HStack {
                    TextField("Bundle id, like com.apple.Notes", text: $newDeny)
                        .textFieldStyle(.plain)
                        .puffyField()
                        .onSubmit(addDeny)
                    Button("Add", action: addDeny)
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(newDeny.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }

    private var dataCard: some View {
        PollyCard {
            HStack {
                Text("Deletes the companion's settings, conversations and brain. Polly turns off and asks again before it turns on.")
                    .font(UI.body)
                    .foregroundStyle(Brand.muted)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 12)
                Button("Delete my companion data") { confirmDelete = true }
                    .buttonStyle(SoftButtonStyle())
                    .confirmationDialog("Delete all companion data?", isPresented: $confirmDelete) {
                        Button("Delete", role: .destructive) { Task { await settings.deleteData() } }
                    } message: {
                        Text("This turns Polly off and removes its folder. It cannot be undone.")
                    }
            }
        }
    }

    #if DEBUG
    /// The dev "Send a test card" button (Debug builds only).
    private var debugCard: some View {
        PollyCard {
            HStack {
                Text("Debug: push a card into the overlay").font(UI.body).foregroundStyle(Brand.muted)
                Spacer()
                Button("Send a test card") {
                    app.companion.showCard(title: "Hello from Polly",
                                           body: "This card was pushed from Swift into the overlay web view.")
                }
                .buttonStyle(SoftButtonStyle())
                .disabled(!app.companion.isOverlayVisible)
            }
        }
    }
    #endif

    // MARK: - Pieces

    private func row<Trailing: View>(_ title: String, _ detail: String, @ViewBuilder trailing: () -> Trailing) -> some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(UI.heading)
                Text(detail).font(UI.body).foregroundStyle(Brand.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 12)
            trailing()
        }
    }

    private func switchRow(_ title: String, _ detail: String, _ value: Bool, _ key: String) -> some View {
        row(title, detail) {
            Toggle(title, isOn: Binding(get: { value }, set: { on in
                Task {
                    // On for computer use never goes over HTTP: the alert, then the app's own socket.
                    if key == "computerUse" && on { _ = await app.companion.enableComputerUse() }
                    else { await settings.patch([key: on]) }
                }
            }))
                .toggleStyle(.switch)
                .labelsHidden()
                .tint(Brand.purple)
        }
    }

    private func addDeny() {
        let text = newDeny
        newDeny = ""
        Task { await settings.addDeny(text) }
    }

    private func recheck() {
        screenRecording = Permissions.screenRecording
        accessibility = Permissions.accessibility
        inputMonitoring = Permissions.inputMonitoring
        microphone = Permissions.microphone == .authorized
    }
}

/// The Mac menu bar item: the off switch is always one click away.
struct CompanionMenuBar: View {
    @Environment(AppState.self) private var app
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        let settings = app.companion.settings
        Text(settings.enabled ? "Polly is on" : "Polly is off")
        Button(settings.enabled ? "Turn Polly off" : "Turn Polly on…") {
            Task {
                if settings.enabled {
                    await settings.setEnabled(false)
                } else if settings.wire.needsConsent {
                    // The consent screen is on the Companion page: nothing is read before Accept.
                    settings.consentShown = true
                    showPage()
                } else {
                    await settings.setEnabled(true)
                }
            }
        }
        .disabled(!settings.loaded)
        Divider()
        Button("Companion settings…") { showPage() }
    }

    private func showPage() {
        app.select(.companion)
        openWindow(id: "main")
        NSApp.activate(ignoringOtherApps: true)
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
                        Pill(text: "Granted", color: Brand.good)
                    } else {
                        Pill(text: "Not granted", color: Brand.wait)
                    }
                }
                Text(title).font(UI.heading)
                Text(detail)
                    .font(UI.body)
                    .foregroundStyle(Brand.muted)
                    .fixedSize(horizontal: false, vertical: true)
                if !granted {
                    Button("Grant access…", action: request)
                        .buttonStyle(PrimaryButtonStyle())
                }
            }
        }
    }
}
