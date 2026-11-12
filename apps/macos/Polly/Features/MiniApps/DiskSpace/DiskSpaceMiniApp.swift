import AppKit
import Observation

/// Menu bar item showing free space on the startup disk.
@MainActor
@Observable
final class DiskSpaceMiniApp: NSObject, MiniApp, NSMenuDelegate {
    let id = "disk-space"
    let name = "Disk Space"
    let summary = "Free storage in your menu bar."
    let systemImage = "internaldrive"
    private(set) var isRunning = false

    @ObservationIgnored private var statusItem: NSStatusItem?

    func start() {
        guard !isRunning else { return }
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: systemImage, accessibilityDescription: name)
        item.button?.imagePosition = .imageLeading
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
        refresh()
        isRunning = true
    }

    func stop() {
        if let statusItem { NSStatusBar.system.removeStatusItem(statusItem) }
        statusItem = nil
        isRunning = false
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        refresh()
    }

    private func refresh() {
        guard let statusItem, let menu = statusItem.menu else { return }
        let (free, total) = Self.capacity()
        let format = ByteCountFormatter()
        format.countStyle = .file
        statusItem.button?.title = " " + format.string(fromByteCount: free)

        menu.removeAllItems()
        menu.addItem(withTitle: "Free: \(format.string(fromByteCount: free))", action: nil, keyEquivalent: "")
        menu.addItem(withTitle: "Total: \(format.string(fromByteCount: total))", action: nil, keyEquivalent: "")
        menu.addItem(.separator())
        let open = NSMenuItem(title: "Open Storage Settings…", action: #selector(openStorageSettings), keyEquivalent: "")
        open.target = self
        menu.addItem(open)
    }

    @objc private func openStorageSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.settings.Storage") {
            NSWorkspace.shared.open(url)
        }
    }

    private static func capacity() -> (free: Int64, total: Int64) {
        let url = URL(fileURLWithPath: "/")
        let values = try? url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey])
        return (values?.volumeAvailableCapacityForImportantUsage ?? 0, Int64(values?.volumeTotalCapacity ?? 0))
    }
}
