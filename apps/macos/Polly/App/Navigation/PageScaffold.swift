import SwiftUI

/// Layout tokens shared by every page.
enum UI {
    static let pageWidth: CGFloat = 960
    static let cardRadius: CGFloat = 22
    static let gap: CGFloat = 16

    static func title(_ size: CGFloat = 30) -> Font { .system(size: size, weight: .heavy, design: .rounded) }
    static let heading = Font.system(size: 15, weight: .bold, design: .rounded)
    static let body = Font.system(size: 13, weight: .medium, design: .rounded)
    static let caption = Font.system(size: 11.5, weight: .semibold, design: .rounded)
}

/// Soft brand-coloured blobs behind the pages: playful without getting in the way of the content.
struct PollyBackdrop: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let strength = scheme == .dark ? 0.32 : 0.22
        ZStack {
            Color(nsColor: .windowBackgroundColor)
            GeometryReader { geo in
                let w = geo.size.width
                let h = geo.size.height
                ZStack {
                    blob(Brand.purple, size: w * 0.55, x: w * 0.12, y: -h * 0.05, opacity: strength)
                    blob(Brand.blue, size: w * 0.45, x: w * 0.85, y: h * 0.08, opacity: strength * 0.9)
                    blob(Brand.lime, size: w * 0.4, x: w * 0.92, y: h * 0.95, opacity: strength * 0.6)
                    blob(Brand.yellow, size: w * 0.35, x: w * 0.05, y: h * 0.98, opacity: strength * 0.55)
                }
            }
            .blur(radius: 80)
        }
        .ignoresSafeArea()
    }

    private func blob(_ color: Color, size: CGFloat, x: CGFloat, y: CGFloat, opacity: Double) -> some View {
        Circle()
            .fill(color.opacity(opacity))
            .frame(width: size, height: size)
            .position(x: x, y: y)
    }
}

/// A page: scrolling column on the backdrop, with a big header.
struct PollyPage<Content: View, Accessory: View>: View {
    let item: NavItem
    @ViewBuilder var accessory: Accessory
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .center, spacing: 16) {
                    IconTile(systemImage: item.systemImage, color: item.accent, size: 52)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.title).font(UI.title())
                        Text(item.subtitle)
                            .font(.system(size: 14, weight: .medium, design: .rounded))
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 12)
                    accessory
                }
                content
            }
            .padding(.horizontal, 32)
            .padding(.top, 18)
            .padding(.bottom, 40)
            .frame(maxWidth: UI.pageWidth)
            .frame(maxWidth: .infinity)
        }
        .scrollContentBackground(.hidden)
        .background(PollyBackdrop())
    }
}

extension PollyPage where Accessory == EmptyView {
    init(item: NavItem, @ViewBuilder content: () -> Content) {
        self.item = item
        self.accessory = EmptyView()
        self.content = content()
    }
}

/// A rounded, softly raised surface.
struct PollyCard<Content: View>: View {
    var padding: CGFloat = 18
    @ViewBuilder var content: Content
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: UI.cardRadius, style: .continuous)
                    .fill(scheme == .dark ? Color.white.opacity(0.06) : Color.white.opacity(0.78))
                    .shadow(color: .black.opacity(scheme == .dark ? 0.3 : 0.06), radius: 14, y: 6)
            )
            .overlay(
                RoundedRectangle(cornerRadius: UI.cardRadius, style: .continuous)
                    .strokeBorder(.primary.opacity(scheme == .dark ? 0.1 : 0.06), lineWidth: 1)
            )
    }
}

/// Rounded square with a white glyph on a brand colour.
struct IconTile: View {
    let systemImage: String
    let color: Color
    var size: CGFloat = 40

    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
            .fill(color.gradient)
            .frame(width: size, height: size)
            .overlay(
                Image(systemName: systemImage)
                    .font(.system(size: size * 0.42, weight: .bold))
                    .foregroundStyle(color == Brand.yellow ? Color.black.opacity(0.8) : .white)
            )
            .shadow(color: color.opacity(0.35), radius: 6, y: 3)
            .accessibilityHidden(true)
    }
}

/// Small capsule label: "Ready", "Running", "Not installed".
struct Pill: View {
    let text: String
    let color: Color
    var systemImage: String?

    var body: some View {
        HStack(spacing: 4) {
            if let systemImage { Image(systemName: systemImage).font(.system(size: 10, weight: .bold)) }
            Text(text).font(UI.caption)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .foregroundStyle(color)
        .background(Capsule().fill(color.opacity(0.14)))
    }
}

/// Section label above a group of cards.
struct SectionLabel: View {
    let text: String
    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 11, weight: .heavy, design: .rounded))
            .tracking(0.8)
            .foregroundStyle(.secondary)
            .padding(.leading, 4)
    }
}

/// The primary button style: brand purple capsule.
struct PrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .bold, design: .rounded))
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(Capsule().fill(Brand.purple.gradient))
            .shadow(color: Brand.purple.opacity(0.35), radius: 6, y: 3)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.9 : 1)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}

/// Secondary: tinted capsule.
struct SoftButtonStyle: ButtonStyle {
    var color: Color = Brand.purple
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .bold, design: .rounded))
            .foregroundStyle(color)
            .padding(.horizontal, 14)
            .padding(.vertical, 7)
            .background(Capsule().fill(color.opacity(configuration.isPressed ? 0.22 : 0.13)))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}
