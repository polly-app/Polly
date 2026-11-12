import SwiftUI

/// Video canvas (`web/src/canvas`). Rendering via HyperFrames comes later.
struct CanvasView: View {
    var body: some View {
        WebSurfaceView(page: "canvas")
            .navigationTitle("Canvas")
    }
}
