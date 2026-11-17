# Requirements Document

## Introduction

This stage builds on `teams-and-floors` and `connected-apps`. It adds a reusable building kit. A department is: a workspace, a list of allowed apps, know-how (instructions) and a review tray. The island has empty plots. A "Build" catalog lets the user place a department on a plot. Adding a new kind of department needs only a config entry, with no special-case code.

The first building is the Design Studio. It has resident specialist agents and a shared flat canvas where image results land. Each item on the canvas can be approved, commented on or redone. A team Lead can send a job to the studio and get the result back without the user. Images are made with the existing Gemini key.

**Out of scope:** Video Studio, Social Media and other buildings. They come later on the same kit.

**Terms.** Department: a building kind defined by config. Plot: an empty spot on the island where a department can stand. Resident: an agent that works in a department full time. Job: a request from a Lead or the user, with a brief and a count. Item: one result on the canvas. Review tray: the list of items waiting for the user.

## Requirements

### 1. The kit

1. A department kind SHALL be defined by one config entry with: id, name, short summary, building look, workspace folder name, allowed apps, know-how text, resident roles, and which tools it offers.
2. Adding a department kind SHALL need only a new config entry. It SHALL NOT need new branches in the code that places, lists, draws or runs departments.
3. Each department SHALL have its own workspace folder on disk. Files made there SHALL stay when the department is removed.
4. Each department SHALL list the apps its residents may use. These SHALL go through the `connected-apps` grants. A department SHALL NOT give more than the user granted.
5. Each department SHALL have a review tray: items waiting for the user, with their state.
6. Each department's know-how SHALL be given to its residents as instructions.
7. A department SHALL work with the Chief and teams as ordinary staff. Residents are agents with a `departmentId`.

### 2. Plots and Build

1. The island SHALL have empty plots, shown in the world as marked ground with a sign.
2. The tablet SHALL have a "Build" catalog listing the department kinds that can be placed, each with its summary and a picture.
3. The user SHALL be able to choose a kind and a free plot, and place it. Placing SHALL ask for confirmation and show what it will start (residents, apps).
4. A placed building SHALL appear on its plot and survive an app restart.
5. A plot SHALL hold one building. An occupied plot SHALL NOT take a second.
6. IF no plot is free, the catalog SHALL say so and keep the choice disabled.
7. The user SHALL be able to remove a building. Removal SHALL ask for confirmation, stop the residents, remove them from staff and clear the plot. Files SHALL stay on disk.
8. Both themes SHALL show plots and buildings.

### 3. Design Studio

1. The Design Studio SHALL be one department kind defined by the config entry from Requirement 1.1. Its code SHALL use only what the kit offers.
2. Placing it SHALL start its resident specialists. The first set SHALL be at least: an art director and an image maker.
3. The studio SHALL have a shared flat canvas in the tablet. Image results SHALL land on it as items, each with its brief, picture, state and who made it.
4. Item states SHALL be: making, ready for review, approved, commented, redo, failed.
5. The user SHALL be able to approve an item, leave a comment on it, or ask for a redo. A comment SHALL go back to the maker as a message and SHALL make a new version, kept next to the old one.
6. Items ready for review SHALL show in Needs you and in the review tray.
7. The user SHALL be able to start a job from the canvas with a brief and a count.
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
4. Department, plot, item and job state SHALL be saved to disk. A restart SHALL show the same buildings and canvas. Making images SHALL NOT restart on its own.
5. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser (demo data).
6. All text SHALL be in plain language.
7. Tests SHALL use a fake image maker and SHALL NOT need a key or network.
8. A dismissed or removed department SHALL leave no process behind.
