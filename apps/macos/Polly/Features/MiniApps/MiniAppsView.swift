import SwiftUI

struct MiniAppsView: View {
    @Environment(AppState.self) private var app

    var body: some View {
        PollyPage(item: .miniApps) {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 260), spacing: UI.gap)], spacing: UI.gap) {
                ForEach(Array(app.miniApps.apps.enumerated()), id: \.element.id) { index, mini in
                    MiniAppCard(mini: mini, color: palette[index % palette.count])
                }
                ComingSoonCard()
            }
        }
    }

    private var palette: [Color] { [Brand.blue, Brand.pink, Brand.purple, Brand.yellow] }
}

private struct MiniAppCard: View {
    let mini: any MiniApp
    let color: Color
    @State private var hovering = false

    var body: some View {
        let running = mini.isRunning
        PollyCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    IconTile(systemImage: mini.systemImage, color: color, size: 44)
                    Spacer()
                    Toggle(mini.name, isOn: Binding(get: { running }, set: { $0 ? mini.start() : mini.stop() }))
                        .toggleStyle(.switch)
                        .labelsHidden()
                        .tint(Brand.purple)
                }
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(mini.name).font(UI.heading)
                        if running { Pill(text: "Running", color: .green) }
                    }
                    Text(mini.summary)
                        .font(UI.body)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .overlay(
            RoundedRectangle(cornerRadius: UI.cardRadius, style: .continuous)
                .strokeBorder(Brand.purple.opacity(running ? 0.55 : 0), lineWidth: 1.5)
        )
        .scaleEffect(hovering ? 1.01 : 1)
        .animation(.spring(duration: 0.25), value: hovering)
        .animation(.easeOut(duration: 0.2), value: running)
        .onHover { hovering = $0 }
    }
}

private struct ComingSoonCard: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Image(systemName: "plus")
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(.secondary)
                .frame(width: 44, height: 44)
                .background(RoundedRectangle(cornerRadius: 13, style: .continuous).strokeBorder(.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
            Text("More on the way").font(UI.heading)
            Text("A marketplace for community mini apps is planned.")
                .font(UI.body)
                .foregroundStyle(.secondary)
        }
        .padding(18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(
            RoundedRectangle(cornerRadius: UI.cardRadius, style: .continuous)
                .strokeBorder(.primary.opacity(0.12), style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
        )
    }
}
