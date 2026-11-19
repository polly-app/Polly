"""The pages a composition starts from: one per work kind, written into the item's folder by
`new_composition`. Everything they use is local: GSAP is copied from the HyperFrames install
when there is one, and nothing is loaded from the internet."""

import html
import json
import shutil
from pathlib import Path

ENTRY = "index.html"

_HEAD = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={w}, height={h}" />
    <title>{title}</title>
{scripts}    <style>
      :root {{ --ground: #14111f; --ink: #f6f2ff; --accent: #7717ef; --font-display: system-ui, sans-serif; }}
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: var(--ground); }}
{style}    </style>
  </head>
"""

_VIDEO = """  <body>
    <!-- One composition. Everything it shows lives inside #root, one level deep (HyperFrames
         builds its timeline from the root's children); every file it uses lives in this folder.
         A scene is an element with data-scene (a backdrop for its stretch of time); give every
         element you animate an id and its own data-start and data-duration. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="{s}" data-width="{w}" data-height="{h}">
      <div id="scene-1" class="scene clip" data-scene="Opening" data-start="0" data-duration="{s}" data-track-index="0"></div>
      <h1 id="title" class="clip" data-start="0" data-duration="{s}" data-track-index="1">{title}</h1>
    </div>
    <script>
      const tl = gsap.timeline({{ paused: true }});
      tl.fromTo("#title", {{ opacity: 0, y: 40 }}, {{ opacity: 1, y: 0, duration: 0.8, ease: "power3.out" }}, 0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
"""

_VIDEO_STYLE = """      #root {{ position: relative; width: 100%; height: 100%; font-family: var(--font-display); }}
      .scene {{ position: absolute; inset: 0; background: var(--ground); }}
      #title {{ position: absolute; inset: 0 10%; display: flex; align-items: center; justify-content: center; color: var(--ink); font-size: {fs}px; font-weight: 700; letter-spacing: -0.02em; text-align: center; }}
"""

_POSTER = """  <body>
    <!-- One poster. Everything inside #root; every file it uses lives in this folder. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="{w}" data-height="{h}">
      <h1 id="title">{title}</h1>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      if (window.gsap) window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
"""

_POSTER_STYLE = """      #root {{ width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-family: var(--font-display); }}
      #title {{ color: var(--ink); font-size: {fs}px; font-weight: 800; max-width: 80%; text-align: center; }}
"""

_GAME = """  <body>
    <canvas id="game" width="{w}" height="{h}"></canvas>
    <script>
      // A small game loop. Keep window.__game and the message hooks: the studio uses them to
      // pause, take a picture, jump and restart (play-tests and the user's notes).
      const canvas = document.getElementById("game");
      const ctx = canvas.getContext("2d");
      const keys = new Set();
      let state, paused = false, last = 0;
      function reset() {{ state = {{ t: 0, x: canvas.width / 2, y: canvas.height / 2, score: 0 }}; }}
      function step(dt) {{
        state.t += dt;
        const speed = 420 * dt;
        if (keys.has("ArrowLeft")) state.x -= speed;
        if (keys.has("ArrowRight")) state.x += speed;
        if (keys.has("ArrowUp")) state.y -= speed;
        if (keys.has("ArrowDown")) state.y += speed;
        state.x = Math.max(24, Math.min(canvas.width - 24, state.x));
        state.y = Math.max(24, Math.min(canvas.height - 24, state.y));
      }}
      function draw() {{
        ctx.fillStyle = "#14111f"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#7717ef"; ctx.beginPath(); ctx.arc(state.x, state.y, 24, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#f6f2ff"; ctx.font = "32px system-ui, sans-serif"; ctx.fillText({title_js}, 32, 56);
      }}
      function frame(now) {{
        const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
        if (!paused) step(dt);
        draw();
        requestAnimationFrame(frame);
      }}
      addEventListener("keydown", (e) => keys.add(e.key === " " ? "Space" : e.key));
      addEventListener("keyup", (e) => keys.delete(e.key === " " ? "Space" : e.key));
      window.__game = {{
        pause() {{ paused = true; }},
        resume() {{ paused = false; }},
        restart() {{ reset(); paused = false; }},
        seek(seconds) {{ reset(); const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) step(1 / 60); draw(); }},
        picture() {{ draw(); return canvas.toDataURL("image/png"); }},
      }};
      addEventListener("message", (e) => {{
        const m = e.data;
        if (!m || typeof m.type !== "string") return;
        if (m.type === "polly.pause") {{ window.__game.pause(); parent.postMessage({{ type: "polly.paused", image: window.__game.picture() }}, "*"); }}
        if (m.type === "polly.resume") window.__game.resume();
        if (m.type === "polly.restart") window.__game.restart();
      }});
      reset();
      requestAnimationFrame(frame);
    </script>
  </body>
</html>
"""

_GAME_STYLE = """      #game {{ display: block; width: 100%; height: 100%; }}
"""

HYPERFRAMES_JSON = {"paths": {"blocks": "compositions", "components": "compositions/components", "assets": "assets"}, "media": {"autoProxy": True}}


def write(kind: str, folder: Path, width: int, height: int, seconds: float | None, title: str, gsap: Path | None) -> Path:
    """Writes the starting page for `kind` (video, clip, poster or game) into `folder` and
    returns its path. Leaves an existing page alone."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "assets").mkdir(exist_ok=True)
    page = folder / ENTRY
    if page.exists():
        return page
    safe = html.escape(title.strip() or "Untitled")
    fs = max(32, int(min(width, height) * 0.07))
    scripts = ""
    if kind in ("video", "clip", "poster"):
        if gsap is not None and gsap.is_file():
            shutil.copyfile(gsap, folder / "gsap.min.js")
        scripts = '    <script src="gsap.min.js"></script>\n'
        (folder / "hyperframes.json").write_text(json.dumps(HYPERFRAMES_JSON, indent=2), encoding="utf-8")
    fmt = {"w": width, "h": height, "s": f"{seconds or 10:g}", "title": safe, "fs": fs}
    if kind == "game":
        style, body = _GAME_STYLE.format(), _GAME.format(**fmt, title_js=json.dumps(title.strip()[:60] or "Untitled"))
    elif kind == "poster":
        style, body = _POSTER_STYLE.format(**fmt), _POSTER.format(**fmt)
    else:
        style, body = _VIDEO_STYLE.format(**fmt), _VIDEO.format(**fmt)
    page.write_text(_HEAD.format(**fmt, scripts=scripts, style=style) + body, encoding="utf-8")
    return page
