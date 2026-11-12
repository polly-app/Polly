import Foundation
import UniformTypeIdentifiers
import WebKit

/// Serves the bundled web build (`Contents/Resources/web`) at `polly://app/...`.
/// A custom scheme (instead of file://) keeps ES modules and relative asset URLs working.
final class PollySchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "polly"

    private let root: URL? = Bundle.main.resourceURL?.appendingPathComponent("web").standardizedFileURL

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let root,
              let file = Self.resolve(url: url, root: root),
              let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": mime,
                                                      "Content-Length": String(data.count)])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}

    /// Maps a request path to a file inside `root`, rejecting anything that escapes it.
    static func resolve(url: URL, root: URL) -> URL? {
        let path = url.path.isEmpty || url.path == "/" ? "/office.html" : url.path
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { return nil }
        return file
    }
}
