import SwiftUI

/// Polly brand palette. Keep in sync with `web/src/shared/brand.ts` and the
/// `--polly-*` variables in `web/src/shared/base.css`.
/// The app accent (AccentColor in Assets.xcassets) is `purple`.
/// Sticker + Puffy palette (design-lab/DIRECTION.md): lilac, sky blue, lime, sunny yellow. No pink.
enum Brand {
    static let purple = Color(hex: 0x5B4BFF)
    static let lilac = Color(hex: 0xCFC6FF)
    static let blue = Color(hex: 0x5AA2FF)
    static let lime = Color(hex: 0xD8FF3A)
    static let yellow = Color(hex: 0xFFD23F)
    static let white = Color(hex: 0xFFFFFF)
    /// Text color on light screens.
    static let ink = Color(hex: 0x1A1446)
    /// The companion's notch shape: flat black so it meets the hardware notch.
    static let notch = Color(hex: 0x000000)

    /// Brand gradient, top to bottom: purple, blue, white, yellow, lime.
    static let gradient = LinearGradient(
        colors: [purple, blue, white, yellow, lime],
        startPoint: .top,
        endPoint: .bottom
    )
}

extension Color {
    /// sRGB color from a 0xRRGGBB literal.
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

// MARK: - Sticker + Puffy tokens (UI overhaul). Mirrors `--pf-*` in web/src/office/ui/puffy.css.
extension Brand {
    /// Deeper lilac: top of the lilac page gradient.
    static let lilacDeep = Color(hex: 0x9E8CFF)
    /// Lighter purple: top of the glossy primary pill.
    static let purpleLight = Color(hex: 0x8475FF)
    /// Secondary text on light screens.
    static let muted = Color(hex: 0x6F69A0)
    /// Faint lilac fill for wells and secondary surfaces inside cards.
    static let card2 = Color(hex: 0xF2F0FF)
    /// Bottom of a puffy card (the faint inner shade).
    static let cardBottom = Color(hex: 0xF7F6FF)
    /// Lilac-tinted drop shadow for cards and buttons.
    static let shadow = Color(hex: 0x4637BE)
    /// Status: good / wait / bad.
    static let good = Color(hex: 0x2FBF71)
    static let wait = Color(hex: 0xF5B400)
    static let bad = Color(hex: 0xE5484D)

    /// Page backgrounds: soft vertical gradients, strong at the top, near white at the bottom.
    static let skyGradient = LinearGradient(
        stops: [.init(color: Color(hex: 0x5AA2FF), location: 0),
                .init(color: Color(hex: 0xA9D0FF), location: 0.42),
                .init(color: Color(hex: 0xF4F9FF), location: 1)],
        startPoint: .top, endPoint: .bottom
    )
    static let lilacGradient = LinearGradient(
        stops: [.init(color: Color(hex: 0x9E8CFF), location: 0),
                .init(color: Color(hex: 0xCFC6FF), location: 0.42),
                .init(color: Color(hex: 0xF6F4FF), location: 1)],
        startPoint: .top, endPoint: .bottom
    )
    static let limeGradient = LinearGradient(
        stops: [.init(color: Color(hex: 0xD8FF3A), location: 0),
                .init(color: Color(hex: 0xF2FFA6), location: 0.42),
                .init(color: Color(hex: 0xFDFFF2), location: 1)],
        startPoint: .top, endPoint: .bottom
    )
}
