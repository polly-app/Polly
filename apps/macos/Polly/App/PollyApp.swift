import SwiftUI

@main
struct PollyApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup("Polly", id: "main") {
            RootView()
                .environment(appDelegate.state)
                .frame(minWidth: 900, minHeight: 600)
        }
        .windowToolbarStyle(.unified)
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let state = AppState()

    func applicationDidFinishLaunching(_ notification: Notification) {
        state.backend.start()
    }

    func applicationWillTerminate(_ notification: Notification) {
        state.miniApps.stopAll()
        state.backend.stop()
    }
}
