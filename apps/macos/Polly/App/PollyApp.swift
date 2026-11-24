import SwiftUI

@main
struct PollyApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    init() {
        BrandFonts.register()
    }

    var body: some Scene {
        WindowGroup("Polly", id: "main") {
            RootView()
                .environment(appDelegate.state)
                .frame(minWidth: 960, minHeight: 620)
        }
        .defaultSize(width: 1360, height: 860)
        .windowToolbarStyle(.unified)
        .windowResizability(.contentMinSize)
        .commands {
            CommandMenu("Go") {
                ForEach(NavItem.allCases) { item in
                    Button(item.title) { appDelegate.state.select(item) }
                        .keyboardShortcut(KeyEquivalent(Character("\(item.shortcutIndex)")), modifiers: .command)
                }
            }
        }

        // The companion's switch, always in reach (M4).
        MenuBarExtra("Polly", systemImage: "sparkles") {
            CompanionMenuBar().environment(appDelegate.state)
        }
        .menuBarExtraStyle(.menu)
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let state = AppState()

    func applicationDidFinishLaunching(_ notification: Notification) {
        state.backend.start()
        Task { await state.companion.settings.start(backend: state.backend) }
    }

    func applicationWillTerminate(_ notification: Notification) {
        state.miniApps.stopAll()
        state.backend.stop()
    }
}
