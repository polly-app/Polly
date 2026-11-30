import AppKit

/// The app the user is working in: the frontmost one, or, while Polly itself is in front (just
/// launched, its office window clicked, a lesson window dragged), the app whose window is on top
/// of every other app's. Reading the screen, pointing and watching a guide all go by it, so Polly
/// being in front never leaves the brain blind.
@MainActor
enum WorkApp {
    /// The user's app, never Polly; nil when no other app has a window on screen.
    nonisolated static var current: NSRunningApplication? {
        let own = Bundle.main.bundleIdentifier
        if let front = NSWorkspace.shared.frontmostApplication, front.bundleIdentifier != own {
            return front
        }
        // Else the app on top under Polly on this Space, else the last app the user was in (one in
        // full screen on another Space has no window here).
        return topWindowOwner(excluding: ProcessInfo.processInfo.processIdentifier)
            ?? last.flatMap { NSRunningApplication(processIdentifier: $0) }.flatMap { $0.isTerminated ? nil : $0 }
    }

    /// The last app other than Polly that was in front.
    nonisolated(unsafe) private static var last: pid_t?
    nonisolated(unsafe) private static var observer: (any NSObjectProtocol)?

    /// Starts remembering the last app in front. Called once, as early as the app starts, so the
    /// app the user was in when Polly opened is known.
    static func track() {
        guard observer == nil else { return }
        let own = Bundle.main.bundleIdentifier
        if let front = NSWorkspace.shared.frontmostApplication, front.bundleIdentifier != own {
            last = front.processIdentifier
        }
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { note in
            guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                  app.bundleIdentifier != own, app.activationPolicy == .regular else { return }
            last = app.processIdentifier
        }
    }

    /// True when Polly is in front, so the work app is the one under its windows.
    nonisolated static var pollyInFront: Bool {
        NSWorkspace.shared.frontmostApplication?.bundleIdentifier == Bundle.main.bundleIdentifier
    }

    /// The owner of the topmost normal window (layer 0) on screen that is not `pid`'s, front to back.
    /// Window names are not needed, so this works without Screen Recording.
    nonisolated static func topWindowOwner(excluding pid: pid_t) -> NSRunningApplication? {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        for info in list {
            guard (info[kCGWindowLayer as String] as? Int) == 0,
                  let owner = info[kCGWindowOwnerPID as String] as? Int32, owner != pid,
                  let bounds = info[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bounds), rect.width > 40, rect.height > 40,
                  let app = NSRunningApplication(processIdentifier: owner),
                  app.activationPolicy == .regular
            else { continue }
            return app
        }
        return nil
    }

    /// The app's window the user would be working in: its focused one, else its main one, else
    /// its first. An app that is not in front still answers these.
    static func window(of app: AXUIElement) -> AXUIElement? {
        AXSnapshot.element(app, kAXFocusedWindowAttribute)
            ?? AXSnapshot.element(app, kAXMainWindowAttribute)
            ?? windows(app).first
    }

    private static func windows(_ app: AXUIElement) -> [AXUIElement] {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &value) == .success else { return [] }
        return value as? [AXUIElement] ?? []
    }
}
