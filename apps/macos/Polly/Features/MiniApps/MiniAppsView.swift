import SwiftUI

struct MiniAppsView: View {
    @Environment(AppState.self) private var app

    var body: some View {
        Form {
            Section {
                ForEach(app.miniApps.apps, id: \.id) { mini in
                    Toggle(isOn: Binding(get: { mini.isRunning },
                                         set: { $0 ? mini.start() : mini.stop() })) {
                        Label {
                            Text(mini.name)
                            Text(mini.summary)
                        } icon: {
                            Image(systemName: mini.systemImage)
                        }
                    }
                }
            } footer: {
                Text("Built-in mini apps. A marketplace for community mini apps is planned.")
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Mini Apps")
    }
}
