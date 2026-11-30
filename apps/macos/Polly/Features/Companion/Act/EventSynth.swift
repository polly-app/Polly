import AppKit
import CoreGraphics
import PollyCompanionCore

/// Mouse and key events for what the accessibility tree cannot do (design D10: AX first, `CGEvent`
/// second). Every event comes from a private-state source, so they do not count as the user's own
/// typing (`secondsSinceLastEventType` reads the combined state, which a private source leaves alone).
@MainActor
enum EventSynth {
    private static let source = CGEventSource(stateID: .privateState)
    /// Stamped on every event Polly posts (`eventSourceUserData`), so Polly's own monitors (Esc
    /// stops a run, closes a guide or a card) can tell its keys from the user's.
    nonisolated static let marker: Int64 = 0x504F_4C4C_59 // "POLLY"
    /// When Polly last posted a key (the typing checks skip it: the combined state counts it).
    private(set) static var lastKeyAt: Date?

    /// True for an event Polly posted itself.
    nonisolated static func isOurs(_ event: NSEvent) -> Bool {
        event.cgEvent?.getIntegerValueField(.eventSourceUserData) == marker
    }

    /// Seconds since the *user* last pressed a key, leaving out the keys Polly posted. When the last
    /// key in the session was Polly's, the user's own is treated as at least that old.
    static func secondsSinceUserKey() -> Double {
        let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
        guard let last = lastKeyAt else { return idle }
        let ours = Date().timeIntervalSince(last)
        // The last key down is ours (within a little slack): the user has not typed since.
        return abs(ours - idle) < 0.25 ? max(idle, 3600) : idle
    }

    private static func stamp(_ event: CGEvent?) -> CGEvent? {
        event?.setIntegerValueField(.eventSourceUserData, value: marker)
        return event
    }

    /// A key's virtual code (US layout) and whether it needs shift. Letters, digits, and the named
    /// keys a task may press.
    private static let codes: [String: CGKeyCode] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
        "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
        "6": 22, "5": 23, "9": 25, "7": 26, "8": 28, "0": 29, "o": 31, "u": 32, "i": 34, "p": 35,
        "l": 37, "j": 38, "k": 40, "n": 45, "m": 46, "return": 36, "tab": 48, "space": 49,
        "delete": 51, "escape": 53, "esc": 53, "left": 123, "right": 124, "down": 125, "up": 126,
        "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
    ]

    /// `cmd+shift+4`, `return`, `tab`. False when a key is not one it knows (nothing is sent then).
    static func press(_ keys: String) -> Bool {
        var flags: CGEventFlags = []
        var key: CGKeyCode?
        for part in RiskGuard.normalKeys(keys) {
            switch part {
            case "cmd": flags.insert(.maskCommand)
            case "shift": flags.insert(.maskShift)
            case "alt": flags.insert(.maskAlternate)
            case "ctrl": flags.insert(.maskControl)
            default:
                guard key == nil, let code = codes[part] else { return false }
                key = code
            }
        }
        guard let key else { return false }
        post(key: key, flags: flags)
        return true
    }

    private static func post(key: CGKeyCode, flags: CGEventFlags) {
        for down in [true, false] {
            let event = stamp(CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down))
            event?.flags = flags
            event?.post(tap: .cghidEventTap)
            lastKeyAt = Date()
        }
    }

    /// A left click at a point in global display coordinates (top-left origin).
    static func click(at point: CGPoint) {
        stamp(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left))?.post(tap: .cghidEventTap)
        for type in [CGEventType.leftMouseDown, .leftMouseUp] {
            stamp(CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left))?.post(tap: .cghidEventTap)
        }
    }

    /// Scrolls by lines (negative is up) with the pointer over `point`.
    static func scroll(at point: CGPoint, lines: Int) {
        stamp(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left))?.post(tap: .cghidEventTap)
        stamp(CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1, wheel1: Int32(-lines), wheel2: 0, wheel3: 0))?.post(tap: .cghidEventTap)
    }

    /// The paste fallback for a field that does not take its text through accessibility: the
    /// pasteboard is filled, Cmd + V is pressed, and the old contents come back.
    /// Types text one character at a time, as the keyboard would (no Return is ever sent: a line
    /// break is dropped). For a spreadsheet cell, where a paste lands as a text box on the canvas
    /// and typing "=" opens the cell's formula editor.
    static func type(_ text: String) async {
        for ch in text where !ch.isNewline {
            let units = Array(String(ch).utf16)
            for down in [true, false] {
                let event = stamp(CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down))
                event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
                event?.post(tap: .cghidEventTap)
            }
            lastKeyAt = Date()
            try? await Task.sleep(for: .milliseconds(12))
        }
    }

    static func paste(_ text: String) async {
        let board = NSPasteboard.general
        let saved = board.pasteboardItems?.map { item -> NSPasteboardItem in
            let copy = NSPasteboardItem()
            for type in item.types {
                if let data = item.data(forType: type) { copy.setData(data, forType: type) }
            }
            return copy
        }
        board.clearContents()
        board.setString(text, forType: .string)
        post(key: 9, flags: .maskCommand)
        try? await Task.sleep(for: .milliseconds(300))
        board.clearContents()
        if let saved { board.writeObjects(saved) }
    }
}
