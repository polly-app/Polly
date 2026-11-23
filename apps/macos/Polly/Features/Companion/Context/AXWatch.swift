import ApplicationServices

/// One accessibility observer for one app: `handler(notification)` runs on the main run loop for
/// each notification asked for (for example `AXMovedNotification`, `AXFocusedWindowChangedNotification`).
/// Walk mode and proactive suggestions (later milestones) use it. Call `stop()` to end it.
@MainActor
final class AXWatch {
    private var observer: AXObserver?
    private let handler: (String) -> Void
    private let element: AXUIElement

    /// nil when the observer cannot be made (no Accessibility permission, the app is gone).
    init?(pid: pid_t, element: AXUIElement? = nil, notifications: [String], handler: @escaping (String) -> Void) {
        self.handler = handler
        let target = element ?? AXUIElementCreateApplication(pid)
        self.element = target
        let callback: AXObserverCallback = { _, _, notification, refcon in
            guard let refcon else { return }
            let watch = Unmanaged<AXWatch>.fromOpaque(refcon).takeUnretainedValue()
            let name = notification as String
            MainActor.assumeIsolated { watch.handler(name) }
        }
        var made: AXObserver?
        guard AXObserverCreate(pid, callback, &made) == .success, let made else { return nil }
        observer = made
        let me = Unmanaged.passUnretained(self).toOpaque()
        for name in notifications {
            AXObserverAddNotification(made, target, name as CFString, me)
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(made), .defaultMode)
    }

    func stop() {
        guard let observer else { return }
        CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .defaultMode)
        self.observer = nil
    }
}
