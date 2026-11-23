import AppKit
import PollyCompanionCore

extension NotchGeometry {
    /// The notch (or the pill) of one display.
    init(screen: NSScreen) {
        self.init(screenFrame: screen.frame,
                  safeAreaTop: screen.safeAreaInsets.top,
                  auxLeftWidth: screen.auxiliaryTopLeftArea?.width,
                  auxRightWidth: screen.auxiliaryTopRightArea?.width)
    }
}

extension NSScreen {
    /// The display of the focused window (the frontmost app's top window), else the one under the
    /// pointer, else the first. The choice itself is `NotchGeometry.screenIndex`.
    static var focused: NSScreen? {
        let screens = NSScreen.screens
        guard let primary = screens.first else { return nil }
        var window: CGRect?
        if let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier,
           let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
            for info in list where (info[kCGWindowOwnerPID as String] as? Int32) == pid && (info[kCGWindowLayer as String] as? Int) == 0 {
                if let dict = info[kCGWindowBounds as String] as? NSDictionary, let quartz = CGRect(dictionaryRepresentation: dict) {
                    // Quartz bounds have a top-left origin; screens are bottom-left.
                    window = CoordinateMap.flip(quartz, primaryHeight: primary.frame.height)
                    break
                }
            }
        }
        let index = NotchGeometry.screenIndex(screens: screens.map(\.frame), focusedWindow: window, pointer: NSEvent.mouseLocation)
        return index.map { screens[$0] }
    }
}
