import SwiftUI

/// Layout and type tokens shared by every page (Sticker + Puffy, see design-lab/DIRECTION.md).
enum UI {
    static let pageWidth: CGFloat = 980
    static let cardRadius: CGFloat = 28
    static let gap: CGFloat = 18

    /// Big Anton headline.
    static func title(_ size: CGFloat = 60) -> Font { .anton(size) }
    static let heading = Font.urbanist(17, 800)
    static let body = Font.urbanist(14, 500)
    static let caption = Font.urbanist(12, 700)
}

/// Which soft gradient a screen sits on.
enum PageSky {
    case sky, lilac, lime

    var gradient: LinearGradient {
        switch self {
        case .sky: Brand.skyGradient
        case .lilac: Brand.lilacGradient
        case .lime: Brand.limeGradient
        }
    }
}

/// The page background: a soft vertical gradient, strong at the top and near white at the bottom.
struct PollyBackdrop: View {
    var sky: PageSky = .sky

    var body: some View {
        sky.gradient.ignoresSafeArea()
    }
}

/// A page: scrolling column on the gradient, with a big Anton headline.
struct PollyPage<Content: View, Accessory: View>: View {
    let item: NavItem
    @ViewBuilder var accessory: Accessory
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .bottom, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(item.title)
                            .font(UI.title())
                            .foregroundStyle(Brand.ink)
                            .accessibilityAddTraits(.isHeader)
                        Text(item.subtitle)
                            .font(.urbanist(16, 500))
                            .foregroundStyle(Brand.ink.opacity(0.72))
                    }
                    Spacer(minLength: 12)
                    accessory
                }
                .padding(.bottom, 4)
                content
            }
            .padding(.horizontal, 36)
            .padding(.top, 26)
            .padding(.bottom, 48)
            .frame(maxWidth: UI.pageWidth)
            .frame(maxWidth: .infinity)
        }
        .scrollContentBackground(.hidden)
        .background(PollyBackdrop(sky: item.sky))
        .foregroundStyle(Brand.ink)
        .environment(\.colorScheme, .light)
    }
}

extension PollyPage where Accessory == EmptyView {
    init(item: NavItem, @ViewBuilder content: () -> Content) {
        self.item = item
        self.accessory = EmptyView()
        self.content = content()
    }
}

/// The "puffed" white finish: white-to-faint-lilac fill, a white highlight along the top edge,
/// a faint inner shade at the bottom and a soft lilac drop shadow.
struct PuffySurface<S: InsettableShape>: View {
    let shape: S
    var lift: CGFloat = 1

    var body: some View {
        shape
            .fill(
                LinearGradient(colors: [Brand.white, Brand.cardBottom], startPoint: .top, endPoint: .bottom)
                    .shadow(.inner(color: Brand.white, radius: 0, y: 3))
                    .shadow(.inner(color: Brand.shadow.opacity(0.10), radius: 9, y: -8))
            )
            .shadow(color: Brand.shadow.opacity(0.22 * lift), radius: 18 * lift, y: 14 * lift)
            .shadow(color: Brand.shadow.opacity(0.06), radius: 2, y: 1)
    }
}

/// A big-radius white puffy card.
struct PollyCard<Content: View>: View {
    var padding: CGFloat = 20
    var radius: CGFloat = UI.cardRadius
    @ViewBuilder var content: Content

    var body: some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(PuffySurface(shape: RoundedRectangle(cornerRadius: radius, style: .continuous)))
    }
}

/// Rounded square with a white glyph on a glossy brand colour.
struct IconTile: View {
    let systemImage: String
    let color: Color
    var size: CGFloat = 40

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.34, style: .continuous)
        shape
            .fill(
                LinearGradient(colors: [color.mix(with: .white, by: 0.25), color], startPoint: .top, endPoint: .bottom)
                    .shadow(.inner(color: .white.opacity(0.5), radius: 0, y: 2))
                    .shadow(.inner(color: .black.opacity(0.12), radius: 0, y: -3))
            )
            .frame(width: size, height: size)
            .overlay(
                Image(systemName: systemImage)
                    .font(.system(size: size * 0.42, weight: .bold))
                    .foregroundStyle(Self.glyph(on: color))
            )
            .shadow(color: color.opacity(0.4), radius: 8, y: 5)
            .accessibilityHidden(true)
    }

    /// Ink on the light brand colours, white on the strong ones.
    static func glyph(on color: Color) -> Color {
        color == Brand.yellow || color == Brand.lime || color == Brand.lilac ? Brand.ink : .white
    }
}

/// Small capsule label: "Ready", "Running", "Not installed". A status dot plus bold text.
struct Pill: View {
    let text: String
    let color: Color
    var systemImage: String?

    var body: some View {
        HStack(spacing: 5) {
            if let systemImage {
                Image(systemName: systemImage).font(.system(size: 9, weight: .heavy))
            } else {
                Circle().fill(color).frame(width: 7, height: 7)
            }
            Text(text).font(UI.caption)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .foregroundStyle(systemImage == nil ? Brand.ink : color)
        .background(Capsule().fill(color.opacity(0.15)))
    }
}

/// Small purple pill for counts: "3 of 6 ready".
struct CountBadge: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.urbanist(12, 800))
            .foregroundStyle(.white)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(
                Capsule().fill(
                    LinearGradient(colors: [Brand.purpleLight, Brand.purple], startPoint: .top, endPoint: .bottom)
                        .shadow(.inner(color: .white.opacity(0.4), radius: 0, y: 1.5))
                )
            )
    }
}

/// Section label above a group of cards.
struct SectionLabel: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.urbanist(22, 800))
            .foregroundStyle(Brand.ink)
            .padding(.leading, 2)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Primary: glossy purple pill (light top edge, darker bottom edge).
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.urbanist(14, 700))
            .foregroundStyle(.white)
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .background(
                Capsule().fill(
                    LinearGradient(colors: [Brand.purpleLight, Brand.purple], startPoint: .top, endPoint: .bottom)
                        .shadow(.inner(color: .white.opacity(0.45), radius: 0, y: 2))
                        .shadow(.inner(color: .black.opacity(0.18), radius: 0, y: -4))
                )
            )
            .shadow(color: Brand.purple.opacity(configuration.isPressed ? 0.3 : 0.5), radius: 8, y: configuration.isPressed ? 3 : 6)
            .contentShape(Capsule())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(enabled ? 1 : 0.5)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}

/// Secondary: white puffy pill with coloured text.
struct SoftButtonStyle: ButtonStyle {
    var color: Color = Brand.purple
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.urbanist(14, 700))
            .foregroundStyle(color)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(PuffySurface(shape: Capsule(), lift: configuration.isPressed ? 0.4 : 0.6))
            .contentShape(Capsule())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(enabled ? 1 : 0.5)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}

/// Round white puffy icon button.
struct RoundIconButtonStyle: ButtonStyle {
    var size: CGFloat = 40
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .labelStyle(.iconOnly)
            .font(.system(size: size * 0.38, weight: .bold))
            .foregroundStyle(Brand.purple)
            .frame(width: size, height: size)
            .background(PuffySurface(shape: Circle(), lift: configuration.isPressed ? 0.4 : 0.6))
            .contentShape(Circle())
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .opacity(enabled ? 1 : 0.5)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}

/// Text input: no border, ring or grey fill. White, lifted by a soft shadow; a soft purple glow on focus.
/// Apply with `.puffyField()` on a `TextField`. (A ViewModifier, so `@FocusState` is tracked.)
struct PuffyField: ViewModifier {
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content
            .textFieldStyle(.plain)
            .font(.urbanist(14, 500))
            .foregroundStyle(Brand.ink)
            .focused($focused)
            .padding(.horizontal, 16)
            .padding(.vertical, 11)
            .background(PuffySurface(shape: Capsule(), lift: 0.5))
            .shadow(color: Brand.purple.opacity(focused ? 0.35 : 0), radius: 10)
            .animation(.easeOut(duration: 0.15), value: focused)
    }
}

/// A well inside a card: faint lilac, slightly sunken. Used for commands and small details.
struct InsetWell: ViewModifier {
    var radius: CGFloat = 12

    func body(content: Content) -> some View {
        content.background(
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .fill(Brand.card2.shadow(.inner(color: Brand.shadow.opacity(0.12), radius: 3, y: 2)))
        )
    }
}

extension View {
    func insetWell(radius: CGFloat = 12) -> some View { modifier(InsetWell(radius: radius)) }
    func puffyField() -> some View { modifier(PuffyField()) }
}
