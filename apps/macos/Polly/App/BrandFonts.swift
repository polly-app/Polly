import AppKit
import CoreText
import SwiftUI

/// The bundled brand fonts: Anton (headlines, big numbers) and Urbanist (all other text).
///
/// The files ship in `Contents/Resources/web/fonts/` (copied from `web/public/fonts/` by the
/// build) and Info.plist's `ATSApplicationFontsPath` makes macOS load them at launch.
/// `register()` is a fallback for a bundle where that did not happen.
enum BrandFonts {
    static let antonName = "Anton-Regular"
    static let urbanistName = "Urbanist-Regular"

    /// Registers the fonts for this process if the system has not already.
    @MainActor
    static func register() {
        guard NSFont(name: antonName, size: 12) == nil || NSFont(name: urbanistName, size: 12) == nil,
              let dir = Bundle.main.resourceURL?.appendingPathComponent("web/fonts", isDirectory: true)
        else { return }
        for file in ["Anton-Regular.ttf", "Urbanist.ttf"] {
            let url = dir.appendingPathComponent(file)
            guard FileManager.default.fileExists(atPath: url.path) else { continue }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
        }
    }

    /// Urbanist is a variable font with one `wght` axis (100...900).
    static func urbanist(_ size: CGFloat, weight: CGFloat) -> CTFont {
        let wght = 0x7767_6874 // 'wght'
        let descriptor = CTFontDescriptorCreateWithAttributes([
            kCTFontNameAttribute: urbanistName,
            kCTFontVariationAttribute: [wght: weight],
        ] as CFDictionary)
        return CTFontCreateWithFontDescriptor(descriptor, size, nil)
    }
}

extension Font {
    /// Urbanist at a numeric weight: 500 medium, 600 semibold, 700 bold, 800 extra bold.
    static func urbanist(_ size: CGFloat, _ weight: CGFloat = 600) -> Font {
        Font(BrandFonts.urbanist(size, weight: weight))
    }

    /// Anton, the condensed display face for headlines and big numbers.
    static func anton(_ size: CGFloat) -> Font {
        .custom(BrandFonts.antonName, fixedSize: size)
    }
}
