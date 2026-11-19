import SwiftUI

/// The window: the current page edge to edge, under a see-through toolbar holding the wordmark,
/// the section tabs and the status chip. No sidebar: the office gets the whole window.
struct RootView: View {
    @Environment(AppState.self) private var app

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .toolbar {
                ToolbarItem(placement: .navigation) {
                    Image("Wordmark")
                        .resizable()
                        .scaledToFit()
                        .frame(height: 20)
                        .padding(.horizontal, 6)
                        .accessibilityLabel("Polly")
                }
                .sharedBackgroundVisibility(.hidden)

                ToolbarItem(placement: .principal) {
                    TabPill()
                }
                .sharedBackgroundVisibility(.hidden)

                ToolbarItem(placement: .primaryAction) {
                    StatusChip()
                }
                .sharedBackgroundVisibility(.hidden)
            }
            .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
            // Full screen: the office takes the whole screen; the toolbar slides in when the
            // pointer reaches the top (no opaque strip above the world).
            .windowToolbarFullScreenVisibility(.onHover)
            .navigationTitle("")
            .tint(Brand.purple)
    }

    /// The office stays alive under the other pages (so the 3D world never reloads); it pauses
    /// rendering while hidden.
    private var content: some View {
        ZStack {
            OfficeView(visible: app.section == .office)
                .ignoresSafeArea()
                .opacity(app.section == .office ? 1 : 0)
                .allowsHitTesting(app.section == .office)
                .accessibilityHidden(app.section != .office)

            switch app.section {
            case .office: EmptyView()
            case .agents: AgentsView().transition(.pageSwap)
            case .companion: CompanionView().transition(.pageSwap)
            case .canvas: CanvasView().ignoresSafeArea().transition(.pageSwap)
            case .miniApps: MiniAppsView().transition(.pageSwap)
            }
        }
    }
}

extension AnyTransition {
    /// Pages fade in with a small rise.
    static var pageSwap: AnyTransition {
        .asymmetric(insertion: .opacity.combined(with: .offset(y: 10)), removal: .opacity)
    }
}
