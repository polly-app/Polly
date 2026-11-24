# Notch companion: the four context videos

Frames are in `research/frames/context1..4/` (git-ignored). Contact sheets `sheet<N>_<k>.jpg` sit beside them: 12 frames each, left to right, top to bottom.

## Limits of this study

- **No audio transcripts.** `faster-whisper` installed, but Windows Application Control blocked its `ctranslate2` DLL. I did not try to bypass it.
- **What I used instead.** Videos 1 and 4 have burned-in captions. I read them from the frames. They are sparse (about one caption per 3 to 5 seconds), so quotes below are partial.
- Video 2 has no readable speech captions (one short on-screen label only). Video 3 has no speech captions (UI plus end title). I do not know if they have voice-over.
- Timestamps are frame times (step: v1 3.6 s, v2 3 s, v3 3 s, v4 4.9 s). Frame `t_NNN.jpg` is at `(NNN-1) * step`.

| # | File | Length | Size | Product |
| --- | --- | --- | --- | --- |
| 1 | `0bd0864a..._context1.mp4` | 1:49 | 480x270 | "HeyClicky" (founder demo, Vikrant) |
| 2 | `3108d9e6..._context2.mp4` | 0:17 | 960x624 | A companion guiding in FL Studio (a clip of the same product) |
| 3 | `e5c9430d..._context3.mp4` | 0:55 | 1920x1080 | Logical (logical.io, trylogical.ai) |
| 4 | `9d83bf96..._context4.mp4` | 2:27 | 1920x1080 | HeyClicky (founder talk, 3D explainers) |

---

## Video 1: HeyClicky demo (Vikrant)

**Summary.** A man films himself with a MacBook. He shows HeyClicky: you talk, and an on-screen cursor and drawn shapes guide you. Four demos: a map route, a sheet-music reading, a maths proof drawn live, and learning Blender.

**Flow.**
- 0:00 to 0:10. Intro. Opens on a question about the music on Spotify. "Hey there, this is Vikrant." He says he will show HeyClicky's drawing capabilities.
- ~0:15. He uses "always on mode", turned on by "pressing control three times". (A hands-free alternative to hold-to-talk.)
- ~0:25 to 0:50. Map app, San Francisco. He asks to change the map style (dark to light). Then: "could you show me a path ... near the Ferry Building ... Embarcadero and into Soma". An orange arrow is drawn on the map with a small yellow label "head south". A tiny arrow cursor sits on the map.
- ~0:50 to 1:05. Sheet music (Interstellar, Hans Zimmer). "Let me take a closer look at the sheet." A dashed orange box with an arrow corner is drawn around the first bars. He asks about the pattern.
- ~1:05 to 1:30. A whiteboard app with `a^2 + b^2 = c^2`. "Now, could you explain me what is this". It draws a right triangle, labels "right triangle", names the hypotenuse, points at "where the two legs meet", then draws squares on each side: "vertical leg is A squared", "horizontal leg is B squared", "the biggest one ... C squared".
- ~1:30 to 1:45. Blender. "software I need to learn." It highlights the properties editor icons with a dashed box and a pointer. Ends "Thank you for watching."

**Style.** Everything the companion draws is amber/orange (outline only, no fill) with small yellow label chips (dark text, rounded). Thin lines, a small arrow marker at the end of the stroke. A normal Mac cursor is visible. Subtitles are white, bottom centre.

**Key frames.** `frames/sheet1_1.jpg` (map route, tiles 6 to 11), `sheet1_2.jpg` (sheet music, proof), `sheet1_3.jpg` (squares, Blender). Single frames: `context1/t_011.jpg` to `t_016.jpg` (map), `t_020.jpg` to `t_027.jpg` (proof).

---

## Video 2: Guiding in FL Studio (16.9 s)

**Summary.** A fast clip of the companion teaching a music app. The screen is shown as a floating window over a desktop wallpaper, with zooms into details.

**Flow.**
- 0:00 to 0:05. FL Studio channel rack. A yellow chip "kick step five" appears next to a dashed pulsing circle on a step button. A cursor moves to the button, which then lights up with a glow.
- 0:05 to 0:10. Zoom out to the whole window. A long orange arrow runs from the sample browser to the playlist. Chip: "Drag to playlist".
- 0:10 to 0:17. Zoom in on the playlist: the arrow lands on Track 1 and the clip drops in as "DL Breaker". Camera zooms between whole window and detail.
- A thin yellow progress bar runs along the bottom of the frame (a step or time indicator).

**Style.** Same amber arrows and yellow chips as video 1. The cursor is a real arrow. Pulsing dashed ring marks "click here". The camera zoom is a video edit, not the product (unclear).

**Key frames.** `frames/sheet2_1.jpg`; `context2/t_001.jpg` to `t_006.jpg`.

---

## Video 3: Logical (55 s)

**Summary.** A product film for Logical, a Mac assistant that lives in a black pill at the top of the screen (over a window's title bar) and reads the app you are in. No speech captions. Ends on a black title card.

**UI.**
- A dark rounded **pill bar** at the top centre: Logical logo, a yellow tag (for example "URGEN..." or "Q4 Pipe...", the current context), a search field ("Search for past convos in natural lan..." or "How can I help?"), a mic button, and small icons.
- Under the pill, **context chips** that change with the app: in Gmail: "Summarize Thread", "Draft Reply", "Refine Reply", "Check Availability". In Excel: "Analyze Selected", "Describe and Improve".
- A **dark panel** drops below the pill for a task: title ("Find Time in Calendar"), your message as a blue bubble, "Completed 5 steps", the answer, then a "Follow-up?" field with a yellow send button.
- **Inline suggestion card**: "Apply suggestion", "Copy", "Ignore", "Don't show email hints". Text is placed into the email reply.
- **To-Do Detected** toast, top right: "URGENT: Missing Items for Apex Solutions Final Diligence, Due 2025-10-28 at 09:00", buttons "Accept" (green) and "Ignore".

**Flow.**
- 0:00 to 0:10. Gmail, an urgent mail from a VP: "can you send me a 1-hour slot that works". The sentence is highlighted in purple. The user clicks "Check Availability".
- 0:10 to 0:20. The panel runs "Find open 1 hour slot on November 5th on my Google Calendar". It answers with two options, each with a "Schedule" button.
- 0:20 to 0:30. Draft Reply. The reply appears in the pill panel with "Apply suggestion"; one click types it into Gmail.
- 0:30 to 0:38. Excel: the pill proposes a formula for cell I4 with "Apply suggestion / Ignore".
- 0:38 to 0:45. **Proactive**: a new mail arrives. A toast says "To-Do Detected". Accept adds it.
- 0:45 to 0:55. In a new Chrome tab, the pill takes a typed query "find the email about the dpa" and lists matching emails. Black cards: "Work smart", "Your apps / work understood", logo, "trylogical.ai".

**Key frames.** `frames/sheet3_1.jpg` (all of the UI), `sheet3_2.jpg` (to-do toast, search, end cards).

---

## Video 4: HeyClicky founder talk (2:27)

**Summary.** The founder talks to the camera and shows HeyClicky in use. Core point: it is a "new visual interface for AI". It sees your screen, answers by voice, and draws on the screen: pointers, diagrams, 3D models.

**Flow.**
- 0:00 to 0:15. Intro to a new feature the team has been working on. "Within just a couple of seconds, we can ... directly on your screen using the context." A 3D aircraft diagram with callouts ("Engine", "Lift fan", "Downturned exhaust") floats over a social post.
- ~0:25 to 0:55. Learning example. He is watching a long coding video ("Let's build GPT", nanoGPT) and is "still not understanding how" it works. HeyClicky opens a **light card panel** (cream, rounded) on the right. "Make a question and its answer": boxes `[18]` to `47`, then `[18, 47]` to `56`, "Both can be tensors", Guess / Compare / Adjust. Next: "One small task, enormous practice": a token row "The sky is" and "blue", learned weights, assistant tuning. "Again, I get this full kind of visual".
- ~1:10 to 1:25. Another case: he is not really learning but just scrolling. He notes a social post about an F-35 hovering. "You can just say 'HeyClicky, is this real?'" A card appears: "Push air down, lift up", with a side view, arrows for the lift fan, engine and swivel nozzle, and "Steady hovering means ...".
- ~1:25 to 1:50. "Can you draw the full jet for me in 3D." A **3D cutaway model** of the F-35 rotates over the post. Labels: Lift fan, Compressor, Burn fan, Turbine, Swivel nozzle. "The F-35B has one just ... rendering engine that we built in-house."
- ~1:55 to 2:15. Hardware: a Raspberry Pi 5 page. "Pi? Can you show me exactly how?" A 3D board with a "Camera" label, "22-pin end", "RP1", "lift the latch, insert the ..." (a step-by-step tour on a 3D model).
- ~2:15 to 2:27. "Possibilities are endless ... a new visual interface for AI. ... all very new. If you want to try it, I'll drop the link." End card: "hey" (logo).

**Style.** Explainer cards are cream paper with a thin edge, flat illustration with pastel fills, thin dark linework, small amber labels, soft shadow. They sit over the user's page, to the right or over the content. 3D models are real-time, matte grey with coloured labelled parts. The page behind is not changed.

**Key frames.** `frames/sheet4_1.jpg` (learning cards), `sheet4_2.jpg` (F-35, Raspberry Pi), `sheet4_3.jpg` (close).

---

## What to take for Polly

**Voice**
- Hold Control+Fn to talk (the owner's choice). Add a hands-free mode (HeyClicky: Control pressed three times). Use hold-to-talk by default and "always on" as an opt-in setting. (v1)
- Speak short answers while drawing. Narration should match the drawing: "vertical leg is A squared" as the box draws. (v1, v4)
- Voice query examples worth supporting: "show me a path", "explain what this is", "is this real?", "can you draw it in 3D?", "show me exactly how". (v1, v4)

**Notch**
- Logical's pill is a black rounded bar at the top centre, with a context tag, a field, a mic and small icons. For Polly, grow it out of the notch: a collapsed black shape that expands into a dark panel and folds back. (v3)
- Show the *current context* in the pill (a tag like the app or the mail subject), and a row of 2 to 4 context chips that change per app. (v3)
- Panel pattern: your message as a bubble, "Completed N steps" line, the answer, result rows with an action button ("Schedule"), then a "Follow-up?" field. (v3)

**Guide drawing**
- One look for all guides: amber/orange thin strokes, no fill, a small arrowhead, short yellow label chips. Polly should use `#ffd23f` and Lime/Yellow brand tokens, not copied hexes. (v1, v2)
- Shape set to build: arrow (curved or straight, with a label), dashed box, circle, a pulsing dashed ring for "click here", underline or highlight on text, number chips for steps. (v1, v2)
- A real-looking cursor that moves to the target before the ring pulses and the control lights up. The user's own cursor stays free. (v2)
- Move the camera: zoom to a detail, then back to the whole window. For the overlay this means scaling the guide, not the app. (v2)
- Step progress: a thin bar at the screen edge for a multi-step guide. (v2)
- Draw in sequence, one shape per spoken phrase, so the drawing builds as the voice explains. (v1)
- Must work over any app, so the overlay is a click-through transparent panel (Polly already has an overlay surface).

**Computer use**
- Logical's tasks run as visible steps ("Completed 5 steps") and end with a result plus a button to commit ("Schedule", "Apply suggestion"). Polly should ask before the final action. (v3)
- "Apply suggestion" types text straight into the user's field. Use accessibility-based typing. (v3)
- The harness is the brain; Gemini Live only talks. So the live voice should announce what the agent does while it works. (brief)

**Explainers (2D and 3D)**
- A cream card with flat pastel diagrams beside or over the content, in sequence (build up: input, then output, then "both can be tensors"). Steps appear one at a time with the voice. (v4)
- Real-time 3D with labelled parts that you can rotate: a jet, a circuit board with "lift the latch, insert the cable" steps. Polly has Three.js, so the explainer surface can be a web view with `@react-three/fiber`. (v4)
- The agent writes the explainer (HTML or a scene description) and the surface renders it. Polly's Spaces sandbox (iframe, no network) fits this. Keep that sandbox. (v4)
- Draw on the user's context: it reads what is on screen (a video, a post, a page) and builds the card about *that*. (v4)

**Proactive suggestions**
- A To-Do Detected toast: title, due time, Accept and Ignore. (v3)
- A small suggestion card in context (a formula for the selected cell, a reply for the open mail) with Apply, Copy, Ignore, and "Don't show email hints" to turn off one type. Always offer a way to mute a category. (v3)
- Highlight the exact sentence that caused the suggestion (purple highlight on the ask in the mail). (v3)
- Quiet by default: show at most one suggestion at a time, no sound, no dots (Polly design rule: no status dots).

**Look**
- Dark pill and panels, light cream explainer cards, amber guides. Polly's brand has no pink; keep purple `#5b4bff` for the pill's accent and use the brand yellow `#ffd23f` for guides.
- Captions: white, bottom, large. A live caption of what the companion says could help (all four videos use them for the demo, not necessarily the product).

**Open questions for the spec**
- Are the transcripts important? Voice-over for videos 2 and 3 may carry details I could not hear. Re-run with a Whisper that Application Control allows (for example on the Mac).
