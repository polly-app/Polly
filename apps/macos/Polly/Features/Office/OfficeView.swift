import SwiftUI

/// 3D office (Three.js / React Three Fiber in `web/src/office`).
struct OfficeView: View {
    @State private var selectedAgent: String?

    var body: some View {
        WebSurfaceView(page: "office") { message in
            if message.type == "office.agentSelected" {
                selectedAgent = message.body["agentId"] as? String
            }
        }
        .navigationTitle("Office")
        .navigationSubtitle(selectedAgent.map { "Selected: \($0)" } ?? "")
    }
}
