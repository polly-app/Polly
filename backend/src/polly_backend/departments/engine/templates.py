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

HYPERFRAMES_JSON = {"paths": {"blocks": "compositions", "components": "compositions/components", "assets": "assets"}, "media": {"autoProxy": True}}


def write(kind: str, folder: Path, width: int, height: int, seconds: float | None, title: str, gsap: Path | None) -> Path:
    """Writes the starting page for `kind` (video, clip or poster) into `folder` and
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
    if kind == "poster":
        style, body = _POSTER_STYLE.format(**fmt), _POSTER.format(**fmt)
    else:
        style, body = _VIDEO_STYLE.format(**fmt), _VIDEO.format(**fmt)
    page.write_text(_HEAD.format(**fmt, scripts=scripts, style=style) + body, encoding="utf-8")
    return page
