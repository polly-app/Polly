import SwiftUI
import WebKit

/// Holds the Office web view so toolbar actions can reach it.
@MainActor
@Observable
final class OfficeModel {
    weak var webView: WKWebView?
    var loadState: WebLoadState?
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

    /// Tells the page where the backend is, so its agent screens can call it (`backend.info`).
    /// Sends nothing until the backend is running; the page asks again with `backend.get`.
    func sendBackend(_ backend: BackendProcess) {
        guard let webView, let url = backend.baseURL else { return }
        WebSurfaces.send(["type": "backend.info", "url": url.absoluteString, "token": backend.token], to: webView)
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
        }
        .onChange(of: app.backend.state) { _, _ in
            // The backend came up (or came back on another port) after the page asked.
            model.sendBackend(app.backend)
        }
        .onChange(of: visible) { _, now in
            model.sendVisible(now)
            if now { model.focusWebView() }
        }
    }

    private func handle(_ message: BridgeMessage) {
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
        case "office.ready":
            // The page is listening: give it the mode the app last knew, and the keyboard.
            model.sendMode(app.officeMode)
            model.sendVisible(visible)
            if visible { model.focusWebView() }
        default:
            break
        }
    }
}

private struct OfficeLoadingOverlay: View {
    let failed: Bool
    let retry: () -> Void
    @State private var bob = false

    var body: some View {
        ZStack {
            PollyBackdrop(sky: .sky)
            VStack(spacing: 18) {
                Image("Wordmark")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 170)
                    .offset(y: bob ? -4 : 4)
                    .accessibilityLabel("Polly")
                if failed {
                    VStack(spacing: 12) {
                        Text("The office couldn't load")
                            .font(.anton(34))
                        Text("Check that the web bundle is built (make web-build) or the dev server is running.")
                            .font(UI.body)
                            .foregroundStyle(Brand.muted)
                        Button("Try again", action: retry)
                            .buttonStyle(PrimaryButtonStyle())
                            .padding(.top, 4)
                    }
                    .padding(.horizontal, 32)
                    .padding(.vertical, 26)
                    .frame(maxWidth: 440)
                    .background(PuffySurface(shape: RoundedRectangle(cornerRadius: 32, style: .continuous)))
                } else {
                    HStack(spacing: 10) {
                        ProgressView().controlSize(.small).tint(Brand.purple)
                        Text("Opening the office…")
                            .font(.urbanist(14, 700))
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 11)
                    .background(PuffySurface(shape: Capsule(), lift: 0.6))
                }
            }
            .foregroundStyle(Brand.ink)
            .multilineTextAlignment(.center)
            .padding(32)
        }
        .environment(\.colorScheme, .light)
        .onAppear {
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { bob = true }
        }
    }
}
