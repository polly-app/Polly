import Foundation

/// Which camera the Office scene uses. Raw values match the web side (`office.mode` messages).
enum OfficeMode: String, CaseIterable, Identifiable {
    case explore, world

    var id: String { rawValue }

    var title: String {
        switch self {
        case .explore: "Explore"
        case .world: "World"
        }
    }

    var systemImage: String {
        switch self {
        case .explore: "figure.walk"
        case .world: "globe.europe.africa.fill"
        }
    }
}
