import SwiftUI
import WebKit

/// Holds the Office web view so toolbar actions can reach it.
@MainActor
@Observable
final class OfficeModel {
    weak var webView: WKWebView?
    var loadState: WebLoadState?
    /// The page said `office.ready`: it is listening for messages.
    var ready = false
    var reloadToken = UUID()

    func sendMode(_ mode: OfficeMode) {
        guard let webView else { return }
        WebSurfaces.send(["type": "office.setMode", "mode": mode.rawValue], to: webView)
    }

    func sendVisible(_ visible: Bool) {
        guard let webView else { return }
        WebSurfaces.send(["type": "office.setVisible", "visible": visible], to: webView)
        // The scene animates while shown: let it run at the screen's full rate (120 Hz on ProMotion).
        (webView as? SurfaceWebView)?.wantsHighFrameRate = visible
    }

    /// Hands the page an agent share link to open in "Add from link", once it is listening.
    /// Returns whether it was sent.
    func sendShareLink(_ link: String) -> Bool {
        guard ready, let webView else { return false }
        WebSurfaces.send(["type": "share.open", "link": link], to: webView)
        return true
    }

    /// Has the page open a chat (`office.openChat`), once it is listening. Returns whether it was sent.
    func sendOpenChat(_ chat: [String: Any]) -> Bool {
        guard ready, let webView else { return false }
        var message = chat
        message["type"] = "office.openChat"
        WebSurfaces.send(message, to: webView)
        return true
    }

    /// Tells the page where the backend is, so its agent screens can call it (`backend.info`).
    /// Sends nothing until the backend is running; the page asks again with `backend.get`.
    func sendBackend(_ backend: BackendProcess) {
        guard let webView, let url = backend.baseURL else { return }
        WebSurfaces.send(["type": "backend.info", "url": url.absoluteString, "token": backend.token], to: webView)
    }

    /// Tells the page how much room the toolbar takes at the top: the see-through toolbar in a
    /// window, almost none in full screen (the toolbar then only slides in on hover).
    func sendChrome() {
        guard let webView else { return }
        let fullScreen = webView.window?.styleMask.contains(.fullScreen) ?? false
        WebSurfaces.send(["type": "office.chrome", "top": fullScreen ? 14 : 62], to: webView)
    }

    /// Asks the user for a folder (where an agent works) with the system's folder picker, as a
    /// sheet on the office window, and answers the page with `folder.picked`: the folder's path,
    /// or no path when the user cancelled.
    func pickFolder(requestId: String, start: String?, prompt: String?) {
        guard let webView else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Choose"
        panel.message = prompt ?? "Choose the folder to work in."
        if let start, !start.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: (start as NSString).expandingTildeInPath, isDirectory: true)
        }
        let answer: @MainActor (NSApplication.ModalResponse) -> Void = { response in
            var reply: [String: Any] = ["type": "folder.picked", "requestId": requestId]
            if response == .OK, let url = panel.url { reply["path"] = url.path }
            WebSurfaces.send(reply, to: webView)
            self.focusWebView()
        }
        if let window = webView.window {
            panel.beginSheetModal(for: window) { response in MainActor.assumeIsolated { answer(response) } }
        } else {
            answer(panel.runModal())
        }
    }

    /// Opens a folder in the Finder (an agent's work folder, from its chat).
    func revealFolder(_ path: String) {
        let url = URL(fileURLWithPath: path, isDirectory: true)
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        NSWorkspace.shared.open(url)
    }

    /// Hands keyboard focus back to the 3D view so WASD keeps working after a toolbar click.
    func focusWebView() {
        guard let webView else { return }
        webView.window?.makeFirstResponder(webView)
    }
}

/// 3D office (Three.js / React Three Fiber in `web/src/office`), edge to edge under the toolbar.
/// The camera mode switch and the controls live in the scene's own HUD.
struct OfficeView: View {
    /// False while another page covers the office: the scene stops rendering.
    var visible = true
    @Environment(AppState.self) private var app
    @State private var model = OfficeModel()

    var body: some View {
        ZStack {
            WebSurfaceView(
                page: "office",
                onMessage: handle,
                onLoadState: { state in withAnimation(.easeOut(duration: 0.35)) { model.loadState = state } },
                onCreate: { model.webView = $0 }
            )
            .id(model.reloadToken)
            .onChange(of: model.reloadToken) { _, _ in model.ready = false }

            if model.loadState != .loaded {
                OfficeLoadingOverlay(failed: model.loadState == .failed) {
                    model.loadState = nil
                    model.reloadToken = UUID()
                }
                .transition(.opacity)
            }
        }
        .onChange(of: model.loadState) { _, state in
            if state == .loaded { model.focusWebView() }
            if state != .loaded { model.ready = false }
        }
        .onChange(of: app.pendingShareLink) { _, _ in deliverShareLink() }
        .onChange(of: app.pendingChat != nil) { _, _ in deliverChat() }
        .onChange(of: app.backend.state) { _, _ in
            // The backend came up (or came back on another port) after the page asked.
            model.sendBackend(app.backend)
        }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didEnterFullScreenNotification)) { _ in
            model.sendChrome()
        }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didExitFullScreenNotification)) { _ in
            model.sendChrome()
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            // Back from System Settings: the page's permission list shows what changed.
            if model.ready { PermissionsBridge.send(to: model.webView) }
        }
        .onChange(of: visible) { _, now in
            model.sendVisible(now)
            if now { model.focusWebView() }
        }
    }

    private func handle(_ message: BridgeMessage) {
        if PermissionsBridge.handle(message, webView: model.webView) { return }
        switch message.type {
        case "office.mode":
            if let raw = message.body["mode"] as? String, let mode = OfficeMode(rawValue: raw) {
                app.officeMode = mode
            }
        case "office.recenterMouse":
            if visible, let webView = model.webView,
               let x = message.body["x"] as? Double, let y = message.body["y"] as? Double {
                MouseRecenter.warp(webView, toX: x, y: y)
            }
        case "backend.get":
            model.sendBackend(app.backend)
        case "office.backendRequest":
            // The tablet asks where the backend is. No answer while it is still starting: the
            // page asks again.
            if let webView = model.webView, let url = app.backend.baseURL {
                WebSurfaces.send(["type": "office.backend", "url": url.absoluteString, "token": app.backend.token], to: webView)
            }
        case "companion.computerUse.enable":
            // The tablet's switch. Only `messageHandlers.polly` reaches here; the alert is native.
            Task {
                _ = await app.companion.enableComputerUse()
                if let webView = model.webView { WebSurfaces.send(["type": "companion.settings.changed"], to: webView) }
            }
        case "companion.local.changed":
            // Settings › Private Intelligence changed: the overlay reads the mode again.
            app.companion.localChanged()
        case "folder.pick":
            if let id = message.body["requestId"] as? String {
                model.pickFolder(requestId: id, start: message.body["start"] as? String, prompt: message.body["prompt"] as? String)
            }
        case "folder.reveal":
            if let path = message.body["path"] as? String { model.revealFolder(path) }
        case "link.open":
            // A link in an agent's reply: web and mail links open in the user's browser or mail app.
            if let raw = message.body["url"] as? String, let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(), ["http", "https", "mailto"].contains(scheme) {
                NSWorkspace.shared.open(url)
            }
        case "office.ready":
            // The page is listening: give it the mode the app last knew, and the keyboard.
            model.sendMode(app.officeMode)
            model.sendChrome()
            model.sendVisible(visible)
            if visible { model.focusWebView() }
            model.ready = true
            deliverShareLink()
            deliverChat()
        default:
            break
        }
    }

    /// Opens the chat an office card in the notch asked for, once the page is listening.
    private func deliverChat() {
        guard let chat = app.pendingChat, model.sendOpenChat(chat) else { return }
        app.pendingChat = nil
    }

    /// Gives the page the share link the user opened, if any, once it is listening.
    private func deliverShareLink() {
        guard let link = app.pendingShareLink, model.sendShareLink(link) else { return }
        app.pendingShareLink = nil
    }
}

/// Shown until the office page has loaded. Dark, like the first frame of the page's title screen,
/// so one fades into the other.
private struct OfficeLoadingOverlay: View {
    let failed: Bool
    let retry: () -> Void

    var body: some View {
        ZStack {
            Color(hex: 0x07060C)
            if failed {
                VStack(spacing: 10) {
                    Text("The office couldn't load")
                        .font(.system(size: 22, weight: .semibold))
                    Text("Check that the web bundle is built (make web-build) or the dev server is running.")
                        .font(.system(size: 13))
                        .foregroundStyle(.white.opacity(0.7))
                    Button("Try again", action: retry)
                        .buttonStyle(.borderedProminent)
                        .tint(Brand.purple)
                        .padding(.top, 8)
                }
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 420)
                .padding(32)
            } else {
                ProgressView()
                    .controlSize(.small)
                    .tint(.white.opacity(0.7))
                    .accessibilityLabel("Opening the office")
            }
        }
        .environment(\.colorScheme, .dark)
    }
}
