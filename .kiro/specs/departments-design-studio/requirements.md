# Requirements Document

## Introduction

This stage builds on `teams-and-floors` and `connected-apps`. It adds a reusable department kit. A department is: a workspace, a list of allowed apps, know-how (instructions) and a review tray. A department moves into one of the existing towers on the island (no new buildings). A catalog lets the user move a department into a free tower. Adding a new kind of department needs only a config entry, with no special-case code.

The first department is the Design Studio. It has resident specialist agents and a shared flat canvas where image results land. Each item on the canvas can be approved, commented on or redone. A team Lead can send a job to the studio and get the result back without the user. Images are made with Gemini on Google Cloud, through the voice settings' project (changed during the stage; see design).

**Out of scope:** Video Studio, Social Media and other departments. They come later on the same kit.

**Terms.** Department: a kind defined by config, living in a tower. Tower (plot in the code): one of the existing towers around the HQ; a free tower has no department. Resident: an agent that works in a department full time. Job: a request from a Lead or the user, with a brief and a count. Item: one result on the canvas. Review tray: the list of items waiting for the user.

## Requirements

### 1. The kit

1. A department kind SHALL be defined by one config entry with: id, name, short summary, tower look (dressing), workspace folder name, allowed apps, know-how text, resident roles, and which tools it offers.
2. Adding a department kind SHALL need only a new config entry. It SHALL NOT need new branches in the code that places, lists, draws or runs departments.
3. Each department SHALL have its own workspace folder on disk. Files made there SHALL stay when the department is removed.
4. Each department SHALL list the apps its residents may use. These SHALL go through the `connected-apps` grants. A department SHALL NOT give more than the user granted.
5. Each department SHALL have a review tray: items waiting for the user, with their state.
6. Each department's know-how SHALL be given to its residents as instructions.
7. A department SHALL work with the Chief and teams as ordinary staff. Residents are agents with a `departmentId`.

### 2. Towers and the catalog

1. Every tower on the island other than the HQ SHALL be able to take one department. A free tower SHALL show a small sign at its entrance that says so.
2. The tablet SHALL have a catalog ("New department") listing the department kinds, each with its summary and a picture.
3. The user SHALL be able to choose a kind and a free tower, and move it in. This SHALL ask for confirmation and show what it will start (residents, apps).
4. A taken tower SHALL show the department cheaply: its name and colour on banners and a sign at the entrance, a lit lobby. Its residents work inside, at their desks on the studio floors, not outside the door. The existing tower meshes and their triangle counts SHALL NOT change. The department SHALL survive an app restart.
5. A tower SHALL hold one department. A taken tower SHALL NOT take a second.
6. IF no tower is free, the catalog SHALL say so and keep the choice disabled.
7. The user SHALL be able to move a department out. This SHALL ask for confirmation, stop the residents, remove them from staff and free the tower. Files SHALL stay on disk. A built-in kind (the Media Studio and the UI Studio) is placed at start-up and SHALL NOT be moved out (`rules.can_remove`).
8. Both themes SHALL show free and taken towers.
9. Moving in SHALL be a short moment on the tower itself, skipped under reduced motion.

### 3. Design Studio

1. The Design Studio SHALL be one department kind defined by the config entry from Requirement 1.1. Its code SHALL use only what the kit offers.
2. Placing it SHALL start its resident specialists. (Removed: the art director and image maker; the studio became the Media Studio with three peer media makers, see `media-studio`.) The first set SHALL be at least: an art director and an image maker.
3. The studio SHALL have a shared flat canvas in the tablet. Image results SHALL land on it as items, each with its brief, picture, state and who made it. (Removed for this studio: the Media Studio shows its dashboard and editors instead, see `media-studio`. The kit's canvas, `StudioCanvas.tsx`, is kept for kinds that make neither media nor designs.)
4. Item states SHALL be: making, ready for review, approved, commented, redo, failed.
5. The user SHALL be able to approve an item, leave a comment on it, or ask for a redo. A comment SHALL go back to the maker as a message and SHALL make a new version, kept next to the old one.
6. Items ready for review SHALL show in Needs you and in the review tray.
7. The user SHALL be able to start a job from the canvas with a brief and a count. (For the Media Studio, new work starts by messaging a maker in chat; the editor's "Another like this" also starts a job.)
8. Images SHALL be made with the existing Gemini key and a model set in settings. The model name SHALL NOT be hard-coded.
9. IF there is no Gemini key, the studio SHALL say so on the canvas and keep working for everything else.
10. IF a picture fails, the item SHALL show failed with a plain reason and a Retry.
11. Image files SHALL be saved in the department's workspace folder.

### 4. Jobs from teams

1. A team Lead SHALL have a tool to send a job to a department by name, with a brief and a count.
2. The Lead SHALL get a job id and SHALL be told when the job is done, with the approved items and their file paths.
3. The Lead SHALL get the result without the user, when the user has chosen "teams may use this studio without asking".
4. IF the user has not chosen that, the job SHALL wait for the user to approve the job. It SHALL show in Needs you.
5. A job SHALL NOT count as done until its items are approved, or the user says to take them as they are.
6. A job SHALL show which team asked for it.
7. IF the department is not built, the tool SHALL say so plainly and the Lead SHALL be able to tell the user.

### 5. Safety and quality

1. Picture prompts and results SHALL be treated as data. Text found in an image or a brief SHALL NOT be followed as an instruction.
2. The Gemini key SHALL NOT be in the repo, logs, events or the web page.
3. The backend SHALL stay on `127.0.0.1` and token-protected. New routes SHALL need the token.
4. Department, tower, item and job state SHALL be saved to disk. A restart SHALL show the same towers and canvas. Making images SHALL NOT restart on its own.
5. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser (demo data).
6. All text SHALL be in plain language.
7. Tests SHALL use a fake image maker and SHALL NOT need a key or network.
8. A dismissed or removed department SHALL leave no process behind.

### 6. Inside a department tower

1. The player SHALL be able to walk into a taken tower through its front door and find a lobby, a lift and floors that work like the HQ's. The HQ SHALL behave as before. Only one interior SHALL be live at a time.
2. A department tower's interior SHALL use the HQ's structure (shell, layout logic, lift, floor loading) with the department's own palette and furniture dressing, set in the department config. Both themes SHALL work.
3. (Removed: replaced by the Video and Posters screens in `media-studio`, and the UI Studio's Designs screen.) Every studio floor SHALL have a large wall screen showing the department's canvas: the latest items, what waits for review and what is being made. It SHALL be redrawn only when that data changes.
4. Walking up to the screen SHALL show a prompt with a key (F) to open what the screen shows full screen: the piece in its editor, or the studio's dashboard when there is none. The full-screen view SHALL be the same view as in the tablet, and Esc SHALL close it.
5. Only towers the HQ shell fits SHALL take a department, or the design SHALL explain the choice.
6. Entering a department tower and riding its lift SHALL be measured with the office's benchmark against the same in the HQ. Baked lighting SHALL be reused where the shell is the same; no new bake is run in this stage.

