import AppKit
import EventKit
import Vision

/// Private Intelligence: the two sources the Mac app reads for the backend's build (op `local_read`),
/// only while the mode and that source are on.
///
/// - **Calendar** (EventKit, read only): events from the source's date range to 30 days ahead, read
///   in full each build (dates are not a safe cursor; the backend skips items that did not change).
///   Attendees with their addresses name people.
/// - **Screenshots**: text read on this Mac with Vision from screenshots in the screenshot folder
///   (the one set in the Screenshot app, else the Desktop), newer than the cursor, 40 a call.
@MainActor
enum LocalSources {
    static let eventStore = EKEventStore()
    private static let maxEvents = 2000
    private static let shotsPerCall = 40

    static func read(source: String, since: Double, cursor: String, limit: Int) async -> [String: Any] {
        switch source {
        case "calendar": return await calendar(since: since)
        case "screenshots": return await screenshots(since: since, cursor: cursor, limit: min(limit, shotsPerCall))
        default: return ["ok": false, "error": "unsupported"]
        }
    }

    // MARK: - Calendar

    static func calendar(since: Double) async -> [String: Any] {
        let status = EKEventStore.authorizationStatus(for: .event)
        if status == .notDetermined {
            let granted = (try? await eventStore.requestFullAccessToEvents()) ?? false
            if !granted { return ["ok": false, "error": "no-calendar-access"] }
        } else if status != .fullAccess {
            return ["ok": false, "error": "no-calendar-access"]
        }
        let start = Date(timeIntervalSince1970: since)
        let end = Date().addingTimeInterval(30 * 86400)
        let predicate = eventStore.predicateForEvents(withStart: start, end: end, calendars: nil)
        let events = eventStore.events(matching: predicate)
        guard events.count <= maxEvents else { return ["ok": false, "error": "too-many-events"] }
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        var items: [[String: Any]] = []
        for e in events {
            let title = e.title ?? "(no title)"
            var lines = ["Event: \(title)", "When: \(formatter.string(from: e.startDate))\(e.isAllDay ? " (all day)" : " to \(formatter.string(from: e.endDate))")"]
            if let place = e.location, !place.isEmpty { lines.append("Where: \(place)") }
            var people: [[String: Any]] = []
            for a in e.attendees ?? [] {
                let email = a.url.scheme == "mailto" ? String(a.url.absoluteString.dropFirst("mailto:".count)) : ""
                people.append(["name": a.name ?? "", "emails": email.isEmpty ? [] : [email.lowercased()]])
            }
            if !people.isEmpty {
                lines.append("With: " + people.prefix(12).map { ($0["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? (($0["emails"] as? [String])?.first ?? "") }.joined(separator: ", "))
            }
            if let notes = e.notes, !notes.isEmpty { lines.append("Notes: \(String(notes.prefix(2000)))") }
            let key = "\(e.calendarItemIdentifier)@\(Int(e.startDate.timeIntervalSince1970))"
            items.append(["key": key, "at": e.startDate.timeIntervalSince1970, "title": title, "text": lines.joined(separator: "\n"),
                          "who": e.organizer?.name.map { "Organiser: \($0)" } ?? "", "people": people])
        }
        return ["ok": true, "items": items, "cursor": "", "more": false]
    }

    // MARK: - Screenshots

    static func screenshotFolder() -> URL {
        if let path = UserDefaults(suiteName: "com.apple.screencapture")?.string(forKey: "location"), !path.isEmpty {
            return URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Desktop")
    }

    static func screenshots(since: Double, cursor: String, limit: Int) async -> [String: Any] {
        let folder = screenshotFolder()
        let floor = max(Double(cursor) ?? 0, since)
        let keys: [URLResourceKey] = [.creationDateKey, .isRegularFileKey]
        guard let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) else {
            return ["ok": false, "error": "no-folder-access"]
        }
        let shots = urls.compactMap { url -> (URL, Double)? in
            let ext = url.pathExtension.lowercased()
            guard ext == "png" || ext == "jpg" || ext == "heic" else { return nil }
            let name = url.lastPathComponent.lowercased()
            guard name.hasPrefix("screenshot") || name.hasPrefix("screen shot") || name.hasPrefix("cleanshot") else { return nil }
            guard let values = try? url.resourceValues(forKeys: Set(keys)), values.isRegularFile == true,
                  let created = values.creationDate?.timeIntervalSince1970, created > floor else { return nil }
            return (url, created)
        }.sorted { $0.1 < $1.1 }
        var items: [[String: Any]] = []
        var last = floor
        for (url, created) in shots.prefix(limit) {
            last = max(last, created)
            let text = await recognize(url)
            guard text.count >= 20 else { continue }
            items.append(["key": url.lastPathComponent, "at": created, "title": "Screenshot \(url.deletingPathExtension().lastPathComponent)",
                          "text": String(text.prefix(12_000))])
        }
        return ["ok": true, "items": items, "cursor": String(last), "more": shots.count > limit]
    }

    /// The text in one picture, read with Vision on this Mac.
    nonisolated static func recognize(_ url: URL) async -> String {
        await withCheckedContinuation { done in
            DispatchQueue.global(qos: .utility).async {
                guard let image = NSImage(contentsOf: url)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
                    done.resume(returning: "")
                    return
                }
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = true
                let handler = VNImageRequestHandler(cgImage: image)
                try? handler.perform([request])
                let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
                done.resume(returning: lines.joined(separator: "\n"))
            }
        }
    }
}
