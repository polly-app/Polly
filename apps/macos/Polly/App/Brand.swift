import SwiftUI

/// Polly brand palette. Keep in sync with `web/src/shared/brand.ts` and the
/// `--polly-*` variables in `web/src/shared/base.css`.
/// The app accent (AccentColor in Assets.xcassets) is `purple`.
enum Brand {
    static let pink = Color(hex: 0xF01B79)
    static let yellow = Color(hex: 0xFEEB30)
    static let white = Color(hex: 0xFFFFFF)
    static let blue = Color(hex: 0x4DA7E2)
    static let purple = Color(hex: 0x7717EF)

    /// Wordmark gradient, top to bottom: purple, blue, white, yellow, pink.
    static let gradient = LinearGradient(
        colors: [purple, blue, white, yellow, pink],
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
