import SwiftUI
import WebKit
import QuartzCore

/// A message posted from a web surface via `window.webkit.messageHandlers.polly`.
struct BridgeMessage {
    let type: String
    let body: [String: Any]
}

/// How a web surface's first load went.
enum WebLoadState {
    case loaded, failed
}

/// Creates WKWebViews for the TypeScript surfaces in `web/` and wires up the JS bridge.
///
/// Debug: loads from the Vite dev server (POLLY_WEB_DEV_URL) and falls back to the bundle if
/// the dev server isn't running. Release: always loads the bundle via `polly://app/`.
@MainActor
enum WebSurfaces {
    static func makeWebView(page: String, transparent: Bool = false,
                            onLoadState: @escaping @MainActor (WebLoadState) -> Void = { _ in },
                            onMessage: @escaping @MainActor (BridgeMessage) -> Void) -> WKWebView {
        let config = WKWebViewConfiguration()
        // The office draws its own text fields: no system Writing Tools affordance or inline
        // predictions over them (they float over the chat composer and the search fields).
        config.writingToolsBehavior = .none
        config.allowsInlinePredictions = false
        if transparent {
            // The companion overlay speaks (Polly's voice) without any click in its page: it is a
            // non-activating panel that never gets a user gesture, so playback must not wait for one.
            config.mediaTypesRequiringUserActionForPlayback = []
            // Idle, the companion's panel sits behind the hardware notch, which macOS counts as
            // hidden: WebKit would then stop its timers and frames and the page could not wake up
            // when a key is pressed. An overlay always runs as if in front.
            config.preferences.inactiveSchedulingPolicy = .none
        }
        config.setURLSchemeHandler(PollySchemeHandler(), forURLScheme: PollySchemeHandler.scheme)
        let coordinator = Coordinator(page: page, onMessage: onMessage, onLoadState: onLoadState)
        config.userContentController.add(coordinator, name: "polly")

        let webView = SurfaceWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = coordinator
        webView.uiDelegate = coordinator
        #if DEBUG
        webView.isInspectable = true
        #endif
        if transparent {
            // No public API for a fully transparent WKWebView on macOS.
            webView.setValue(false, forKey: "drawsBackground")
            // An overlay panel is never key, so every click on it is a "first mouse": take it, or
            // its buttons (Allow, Stop, Next, a suggestion's Apply) would swallow the click.
            webView.takesFirstMouse = true
        }
        // Keep the coordinator alive as long as the web view.
        objc_setAssociatedObject(webView, &Coordinator.key, coordinator, .OBJC_ASSOCIATION_RETAIN)

        webView.load(URLRequest(url: devURL(page) ?? bundledURL(page)))
        return webView
    }

    /// Sends a message into the page (`window.polly.receive`).
    static func send(_ message: [String: Any], to webView: WKWebView) {
        guard let data = try? JSONSerialization.data(withJSONObject: message),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.polly && window.polly.receive(\(json))")
    }

    static func bundledURL(_ page: String) -> URL {
        URL(string: "\(PollySchemeHandler.scheme)://app/\(page).html")!
    }

    static func devURL(_ page: String) -> URL? {
        #if DEBUG
        guard let base = ProcessInfo.processInfo.environment["POLLY_WEB_DEV_URL"], !base.isEmpty else { return nil }
        return URL(string: "\(base)/\(page).html")
        #else
        return nil
        #endif
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        nonisolated(unsafe) static var key: UInt8 = 0

        let page: String
        let onMessage: @MainActor (BridgeMessage) -> Void
        let onLoadState: @MainActor (WebLoadState) -> Void
        private var fellBack = false

        init(page: String, onMessage: @escaping @MainActor (BridgeMessage) -> Void,
             onLoadState: @escaping @MainActor (WebLoadState) -> Void) {
            self.page = page
            self.onMessage = onMessage
            self.onLoadState = onLoadState
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            onLoadState(.loaded)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
            onLoadState(.failed)
        }

        /// The voice layers record the microphone in the page (agent voice, office voice) and the
        /// office shows your camera when you turn it on. Only Polly's own pages may: the bundle
        /// (`polly://`) and the local dev server. macOS still asks the user once per device.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
            let ours = origin.protocol == PollySchemeHandler.scheme || origin.host == "localhost" || origin.host == "127.0.0.1"
            let known: Set<WKMediaCaptureType> = [.microphone, .camera, .cameraAndMicrophone]
            decisionHandler(ours && known.contains(type) ? .grant : .deny)
        }

        /// A link the page marks as a download (the meeting notes' Markdown file, a blob URL) is
        /// saved, not opened; everything else navigates as before.
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
            decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow)
        }

        /// A page's file input (the chat's Attach button): the system's open panel, as a sheet.
        func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                     initiatedByFrame frame: WKFrameInfo,
                     completionHandler: @escaping @MainActor ([URL]?) -> Void) {
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = parameters.allowsDirectories
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            panel.prompt = "Attach"
            let answer: @MainActor (NSApplication.ModalResponse) -> Void = { response in
                completionHandler(response == .OK ? panel.urls : nil)
            }
            if let window = webView.window {
                panel.beginSheetModal(for: window) { response in MainActor.assumeIsolated { answer(response) } }
            } else {
                answer(panel.runModal())
            }
        }

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            download.delegate = self
        }

        /// Into the user's Downloads folder, under the name the page gave, never over a file.
        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                      completionHandler: @escaping @MainActor (URL?) -> Void) {
            let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
                ?? FileManager.default.homeDirectoryForCurrentUser
            let name = (suggestedFilename as NSString).lastPathComponent
            let base = (name as NSString).deletingPathExtension
            let ext = (name as NSString).pathExtension
            var url = folder.appendingPathComponent(name.isEmpty ? "Download" : name)
            var n = 2
            while FileManager.default.fileExists(atPath: url.path) {
                url = folder.appendingPathComponent(ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)")
                n += 1
            }
            completionHandler(url)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            onMessage(BridgeMessage(type: type, body: body))
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
            // Dev server not running: use the bundled build instead.
            guard !fellBack, webView.url?.scheme != PollySchemeHandler.scheme else {
                onLoadState(.failed)
                return
            }
            fellBack = true
            webView.load(URLRequest(url: WebSurfaces.bundledURL(page)))
        }
    }
}

/// The web view of every surface. It can ask the display for its full refresh rate.
///
/// On a ProMotion screen macOS drops the refresh rate to what the window seems to need, and
/// WebKit's own animation timer does not ask for more, so `requestAnimationFrame` can stay at
/// 60 Hz. While `wantsHighFrameRate` is set, the view is in a visible window and its screen can
/// do 120 Hz, a display link from the view (`NSView.displayLink(target:selector:)`, public API)
/// asks for 80 to 120 Hz, preferring 120. It does no work per frame: it only states the rate.
/// No private WebKit preference is used (Requirement 4.3).
final class SurfaceWebView: WKWebView {
    /// Overlay surfaces act on the first click even though their window is never key.
    var takesFirstMouse = false

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        takesFirstMouse || super.acceptsFirstMouse(for: event)
    }

    /// Set by the owner while the surface is shown and animating (the office scene).
    var wantsHighFrameRate = false {
        didSet { updateDisplayLink() }
    }

    private var link: CADisplayLink?

    /// True while the high-rate display link is running (for diagnostics).
    var isRequestingHighFrameRate: Bool { link != nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        let center = NotificationCenter.default
        center.removeObserver(self, name: NSWindow.didChangeScreenNotification, object: nil)
        center.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: nil)
        if let window {
            center.addObserver(self, selector: #selector(windowChanged), name: NSWindow.didChangeScreenNotification, object: window)
            center.addObserver(self, selector: #selector(windowChanged), name: NSWindow.didChangeOcclusionStateNotification, object: window)
        }
        updateDisplayLink()
    }

    @objc private func windowChanged(_ note: Notification) {
        updateDisplayLink()
    }

    private func updateDisplayLink() {
        let fastScreen = (window?.screen?.maximumFramesPerSecond ?? 0) >= 120
        let shown = window?.occlusionState.contains(.visible) ?? false
        if wantsHighFrameRate, fastScreen, shown {
            guard link == nil else { return }
            let link = displayLink(target: self, selector: #selector(frame(_:)))
            link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
            link.add(to: .main, forMode: .common)
            self.link = link
        } else {
            link?.invalidate()
            link = nil
        }
    }

    @objc private func frame(_ link: CADisplayLink) {}
}

/// SwiftUI wrapper for embedding a web surface in a window.
struct WebSurfaceView: NSViewRepresentable {
    let page: String
    var onMessage: @MainActor (BridgeMessage) -> Void = { _ in }
    var onLoadState: @MainActor (WebLoadState) -> Void = { _ in }
    /// Called once with the created web view, so the owner can send messages to it.
    var onCreate: @MainActor (WKWebView) -> Void = { _ in }

    func makeNSView(context: Context) -> WKWebView {
        let webView = WebSurfaces.makeWebView(page: page, onLoadState: onLoadState, onMessage: onMessage)
        onCreate(webView)
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
