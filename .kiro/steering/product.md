# Polly: product

Polly is a macOS app. It shows a 3D virtual office where the user's own AI coding agents work as staff.

- **Agents as staff.** Agents run in departments (support, inbox, marketing, research, design). Each has its own instructions, tools, skills, routines and computer.
- **Harnesses.** Agents are existing CLIs driven over the Agent Client Protocol (ACP): the catalog in `backend/src/polly_backend/harnesses.py` has Kiro, Claude Code, Codex, Gemini CLI, OpenCode and Goose. Openclaw and hermes are planned but not in the catalog yet. Polly does not implement its own agent loop.
- **Companion.** A screen-aware overlay (needs Screen Recording and Accessibility permissions).
- **Other surfaces.** A video canvas and built-in mini apps (for example Disk Space, Snowfall).
- **Themes.** Two visual themes: default and a spooky Halloween theme. New visuals should work in both. No theme switching code exists yet in the files I checked, so confirm the approach before adding it.
- **Planned, not built.** Teammate collaboration, meeting rooms with AI summaries, business storefronts on the island outside the office, a game room. Do not assume these exist.

## Status
Early (v0.1.0). Debug builds only: Release builds do not bundle a Python runtime, so the backend only launches from a Debug build run out of the repo. The app is not sandboxed and ships outside the Mac App Store (Developer ID plus notarization).
