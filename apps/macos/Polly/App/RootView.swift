import SwiftUI

enum SidebarItem: String, CaseIterable, Identifiable {
    case office, companion, canvas, miniApps, agents

    var id: String { rawValue }

    var title: String {
        switch self {
        case .office: "Office"
        case .companion: "Companion"
        case .canvas: "Canvas"
        case .miniApps: "Mini Apps"
        case .agents: "Agents & Harnesses"
        }
    }

    var systemImage: String {
        switch self {
        case .office: "building.2"
        case .companion: "sparkles"
        case .canvas: "film"
        case .miniApps: "square.grid.2x2"
        case .agents: "cpu"
        }
    }
}

struct RootView: View {
    @State private var selection: SidebarItem? = .office

    var body: some View {
        NavigationSplitView {
            List(SidebarItem.allCases, selection: $selection) { item in
                Label(item.title, systemImage: item.systemImage).tag(item)
            }
            .safeAreaInset(edge: .top) {
                Image("Wordmark")
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 140)
                    .padding(.vertical, 8)
                    .accessibilityLabel("Polly")
            }
            .navigationSplitViewColumnWidth(min: 180, ideal: 200)
        } detail: {
            switch selection ?? .office {
            case .office: OfficeView()
            case .companion: CompanionView()
            case .canvas: CanvasView()
            case .miniApps: MiniAppsView()
            case .agents: AgentsView()
            }
        }
        .tint(Brand.purple)
    }
}
