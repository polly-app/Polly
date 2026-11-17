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
