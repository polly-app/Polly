# Answers to review.md

One line per finding. D = decision in `design.md`. R = requirement. M = milestone in `tasks.md`. Result: 39 fixed, 0 declined. Two parts of fixes were declined and are named in 5 and 26.

1. Fixed. D2: keep `ignoresMouseEvents = true`, flip it only while the pointer is in a reported rect, accept first mouse; M0 steps 1 to 3 prove it on a Mac before M2; R1.5.
2. Fixed. D2, R1.10: `OverlayPanel` is extended (hit-rect mode, default off), never deleted; Snowfall, `overlay.showCard` and the dev button stay (M2).
3. Fixed. D18, R5.5: an `ask`-class op needs a grant minted by Swift from an Allow press through `messageHandlers.polly`; the token and HTTP cannot mint one; M7, M10 tests.
4. Fixed. D20, R4.2, R4.3: a `locate` vision call, one tested y-first to `{x, y}` converter, image frame carried, 10-screenshot fixture, 8 of 10 bar (M0 step 8, M9).
5. Fixed (option b). D15, R10.4, tasks Overview: thin Swift, pure logic in `PollyCompanionCore` with XCTest, a Mac check per milestone. Declined part: macOS CI, listed under "Not in this plan" as an owner choice.
6. Fixed. D17, R2.4, M6: a `kind: "companion"` field in `agents/contract.py`, `store.py`, `manager.py` with the filter and tests; the files are named.
7. Fixed. D16, R2.1, M5: connect on first key-down, linger 20 s, manual activity, non-blocking tools, `LiveInterpreter` lifted from `chief/voice.py` first with Chief tests unchanged, a real scripted `fake.py`.
8. Fixed. Shared-files table in tasks.md: one owner per file; `registry.py` (M1), `features.ts` glob (M2), Swift list with stubs (M2), `StepRows.tsx` moved to M2.
9. Fixed. D11: the risk fixture lives in `apps/macos/PollyTests/Fixtures/`; M2 sets the `resources` path once in `project.yml`; pytest reads it from there.
10. Fixed. D18: the tool call blocks inside the backend like the Composio gate (`apps/gate.py`, `asks.py`); no ACP permission claim; the fake-agent test is in M7 and M10.
11. Fixed. D19, R2.6, R5.10: fixed empty folder, strictest permission mode per harness (a tested table), read-only built-ins, screen text wrapped as untrusted, an injection test (M6).
12. Fixed. D5, R2.2: native `AVAudioEngine` from the first flag change, drop under 250 ms, indicator only during use; M0 step 5 measures it, with the web path and a 300 ms pre-roll as the fallback.
13. Fixed. R2.8, R9.1, R9.4, R5.3, Privacy table: transcript has no AX dump, brain agents and transcripts are deleted with the data, consent names the three model calls and the Google terms, the action log keeps only a hash of typed text.
14. Fixed. R7.7, design Proactive: "sharing or recording" becomes best-effort proxies (conferencing and recording apps, input device in use elsewhere).
15. Fixed. R3.6, R1.8: known browsers get a title-marker check, others need "Read browser windows"; stated as best effort.
16. Fixed. R3.1, R3.2, design Context: `AXManualAccessibility` set on key-down and reset 10 s after idle, 400 ms build cap, Gmail reads title and selection only (M8 step 6).
17. Fixed. Design Computer use "Latency", R2.5, R5.8: "Keep the brain ready" setting, target first line under 3 s, per-step time recorded in M10, the user typing now stops and asks.
18. Fixed. D4, R1.2, R1.9: a second hotkey (Control + Option + Space), Secure Input detected and said once (M3).
19. Fixed. D4: one listen-only `CGEventTap` on `flagsChanged`, re-enabled when macOS disables it; the `NSEvent` monitor is dropped.
20. Fixed. R6.5, design Explainer: an `anim` line kind with `spin`, `move-along`, `pulse`, `flow`, limit 20 (M11).
21. Fixed. R6.6: the 2D kind gains `chart`, `icon`, `table`, `timeline`, `flow` (M11).
22. Fixed. D2 bridge notes and M2: `CompanionController` answers `office.backendRequest`; `AXWatch.swift` (M8) serves walk mode (M9) and proactive (M12); R4.9.
23. Fixed. R9.2, `deps.py`: one `require_companion_on` (HTTP 403, WS handshake 403, open socket 1008) created in M1; each later milestone tests its own route.
24. Fixed. M1 to M14 re-cut: the old M1 is M1 to M4, M2 is M5 to M8, M6 is M12 and M13, docs are M14; each lists "Needs" and what runs here with no key.
25. Fixed. R8.1, R8.6, D14 Look: one new `notch` token in the three brand files (M2), flat Ink panels, no gradient.
26. Fixed. R8.2, Look "Parrot asset": a build script dithers `web/public/brand/app-icon.png` to `web/public/companion/parrot.png` (M2). Declined part: hand-drawn frames per state, listed as an owner choice.
27. Fixed. D14, R8.7: the exception is written into steering `design.md` by M2 with the owner's confirmation; the ring is drawn on once, with no pulse.
28. Fixed. Requirements Introduction: the research path is `.kiro/specs/notch-companion/research/`.
29. Fixed. Design Testing, tasks Overview: checks use `pnpm exec vite build`; no `make` and no asset step on this host.
30. Fixed. D12: the folder is `companion/adapters/`, not `apps/`.
31. Fixed. R7.2, design Proactive: the Swift reader is generic and takes roles from the config; the "no code" claim is dropped for apps that need a named reader.
32. Fixed. R5.9 and M10 (Undo), R1.8 and M4 (deny list editor), D16 (image first, then result).
33. Fixed. R3.2: 300 elements, depth 12, 200 chars, 20 KB, 400 ms; shared JSON cases test python and Swift (M8).
34. Fixed. R1.7, R3.3, D6: Screen Recording is checked on every use, Polly's window id is excluded from capture; M8 steps 5 and 7.
35. Fixed. D2, R1.1: the panel is notch-sized idle and grows only while something shows; M2 step 6 measures idle CPU.
36. Fixed. R7.4, R7.5: the suggestion model call has no tools, the card shows the full text before Apply, Apply never sends.
37. Fixed. R7.2: the adapter config takes a website (host and title pattern); the seven apps stay the first list.
38. Fixed. R2.4, R11.3, D17: the brain's record and session id are saved and re-parentable (M6).
39. Fixed. Design Testing, R10.6, R10.7, M11: the draw-call check is relative on this host and absolute on the Mac; a conftest guard blocks sockets and `GEMINI_API_KEY`; Swift commits say "not compiled on the host".
