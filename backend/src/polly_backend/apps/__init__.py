"""Connected apps (Stage 4): outside apps linked through Composio, used by agents by permission.

`wiring.install(app, ...)` is the only call `main.py` makes. Only this package talks to
Composio, and only through `client.AppsClient`. Every app call an agent makes goes through
`gate.Gate.run`. See `.kiro/specs/connected-apps/design.md`.
"""
