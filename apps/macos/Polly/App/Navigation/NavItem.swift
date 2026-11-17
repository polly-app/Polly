import SwiftUI

/// The top-level sections of the app, in navigation order.
enum NavItem: String, CaseIterable, Identifiable {
    case office, agents, companion, canvas, miniApps

    var id: String { rawValue }

    var title: String {
        switch self {
        case .office: "Office"
        case .companion: "Companion"
        case .canvas: "Canvas"
        case .miniApps: "Mini Apps"
        case .agents: "Agents"
        }
    }

    var systemImage: String {
        switch self {
        case .office: "building.2.fill"
        case .companion: "sparkles"
        case .canvas: "film.fill"
        case .miniApps: "square.grid.2x2.fill"
        case .agents: "cpu.fill"
        }
    }

    /// Accent colour for the section's icon tile.
    var accent: Color {
        switch self {
        case .office: Brand.purple
        case .agents: Brand.blue
        case .companion: Brand.lime
        case .canvas: Brand.yellow
        case .miniApps: Brand.blue
        }
    }

    /// The page's background gradient.
    var sky: PageSky {
        switch self {
        case .agents: .lilac
        case .miniApps: .lime
        case .office, .companion, .canvas: .sky
        }
    }

    /// One line under the page title.
    var subtitle: String {
        switch self {
        case .office: "Your island HQ"
        case .agents: "The coding agents on your team, and the engine room that runs them."
        case .companion: "A screen-aware sidekick, and exactly what it's allowed to see."
        case .canvas: "Video canvas"
        case .miniApps: "Small helpers that live on your desktop. Flip one on to try it."
        }
    }

    /// 1...5, used for the Command-number shortcuts.
    var shortcutIndex: Int { (Self.allCases.firstIndex(of: self) ?? 0) + 1 }
}
