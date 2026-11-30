"""Lessons on screen (registry module): `begin_lesson` and `show_lesson` for the brain, and
`explain_close` for the voice ("close it").

The brain writes the lesson; `lesson.clean` checks it and it goes to the overlay page over the
open Live socket. The page runs the drawing in a sandboxed frame and reports back, and
`show_lesson` returns that report with a picture of the last step, so the brain can see its
drawing and fix it. When the brain's run ends, `ask_brain` tells the page to start the steps as
Polly says them (`tools_brain`)."""

import asyncio
import logging
from typing import Any

from . import brain, guide, lesson, wiring
from .registry import ToolSpec
from .tools_look import NO_COMPANION

log = logging.getLogger("polly.companion.lesson")

NO_PAGE = "Polly's overlay is not open, so nothing can be drawn."
LOOK_NOTE = (
    "The picture is the lesson's last step as the user will see it (labels included). Check it: "
    "labels overlapping or covering the parts, something cut off or too small to read, wrong "
    "colours or shapes. If anything is off, fix it and call show_lesson again (at most twice). "
    "If it is good, finish with a one-line spoken lead-in."
)

KIT = """The drawing's code is JavaScript run in a sandboxed page (no network, no imports) with two
globals: THREE (three.js r187) and kit. It runs once; top-level await is fine. Build the picture for
every step up front and give each part the step it appears in: the kit shows step 1, then reveals
the rest as Polly speaks.
Put braces on every loop. A loop that runs longer than 2.5 seconds in one go is stopped with an
error: do heavy work in small pieces, or over frames in kit.onFrame.

Colours: "purple" "blue" "sky" "teal" "green" "lime" "yellow" "orange" "red" "pink" "ink" "grey"
"white", or any CSS colour. The page is light (paper white), so use strong colours on it.

3D (mode "3d", or the left half of "3d+2d"). Y is up; build around the origin, 4 to 10 units across
(the camera fits itself to what you add).
- kit.add(object3d, {step=1, outline=true}) -> object. Appears at its step and stays.
- kit.mat(colour, {finish, opacity, emissive, metalness, roughness, wireframe}) -> a material.
  finish: "metal" "brushed" "plastic" "rubber" "matte" "ceramic" "glass" (see-through, for casings
  over the parts inside) "glow" (lit from within: sparks, signals, hot gas).
- Building blocks for detailed shapes (each returns a geometry or a Group; add it with kit.add):
  kit.roundedBox(w, h, d, radius); kit.lathe([[radius, height], ...]) for anything turned (pistons,
  cylinders with grooves, bottles, nozzles, lenses); kit.extrude([[x, y], ...], depth, {bevel,
  holes}) for anything cut from a profile (gears with teeth, brackets, a wing section, a connecting
  rod); kit.surface((u, v) => [x, y, z]) for curved sheets and fields; kit.around(object, count,
  {radius, axis}) for copies around a circle (bolts, blades, fins, teeth); kit.row(object, count,
  [dx, dy, dz]) for copies in a line (cells, layers, cylinders); kit.cutaway(object, {axis, at,
  keep, step}) opens a part along a plane from that step on, to show what is inside.
- kit.label(target, text, {step, color}) -> label. target: an Object3D or [x,y,z]. A chip with a
  leader line; the kit places labels so they never overlap. Short plain text with Unicode (ρ, ∇·u, x²).
- kit.arrow(from, to, {color, step, label, width}) -> Group. from, to: [x,y,z].
- kit.line(points, {color, step, width, dashed}); kit.tube(points, {radius, color, step}).
- kit.flow(points, {count=24, color, speed=1, size, step}): dots streaming along a path (airflow,
  current, data moving through layers).
- kit.grid({size, step}); kit.axes({length, labels, step}).
- kit.highlight(object, {step, color}): glows while that step is shown.
- kit.focus(target, {step, distance}): the camera glides to frame target (an object, a point, or
  an array of objects) at that step; kit.focus("all", {step}) glides back to the whole scene.
- kit.onFrame((t, dt) => ...): every frame, t in seconds (animate rotations, waves, motion).
- kit.onStep(n => ...): when the step changes; kit.step is the step shown now.
- kit.slider({label, min, max, value, step, onChange}); kit.toggle({label, value, onChange}).
- Many repeated parts (neurons, particles, grid cells): use THREE.InstancedMesh.
- Shadows and soft studio light are on: parts sit on a soft floor shadow by themselves.

2D (mode "2d", or the right half of "3d+2d"):
- const p = kit.plot({x: [min, max], y: [min, max], equal, grid=true, xLabel, yLabel, title})
- p.fn(x => y, {color, step, label, width, dashed, domain: [a, b]})
- p.curve(t => [x, y], [t0, t1], {color, step, label})  (parametric)
- p.points([[x, y], ...], {color, step, size, labels})
- p.vector([x0, y0], [x1, y1], {color, step, label}); p.segment(a, b, {...}); p.vline(x, {...}); p.hline(y, {...})
- p.area(f, g, [a, b], {color, step})  (between two functions; g may be 0)
- p.polygon(points, {color, fill, step}); p.circle([cx, cy], r, {color, fill, step})
- p.label([x, y], text, {step, color}) (a chip with a leader line); p.text([x, y], text, {step, color, size})
- p.dot([x, y], {color, size, step}) -> handle with .set([x, y]) (move it in kit.onFrame)
- Every shape returns a handle with .set(...) taking the same first arguments, to animate or to
  follow a slider. p.fn(...).set(x => ...) redraws the curve.

Example (3D, two steps):
  const ball = kit.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 32), kit.mat("blue")));
  kit.label(ball, "Ball");
  kit.arrow([0, 0.8, 0], [0, 2.4, 0], {color: "red", label: "Lift", step: 2});
  kit.onFrame(t => { ball.position.y = Math.sin(t) * 0.2; });
Example (2D projectile):
  const p = kit.plot({x: [0, 40], y: [0, 15], xLabel: "x (m)", yLabel: "y (m)"});
  const v = 18, a = Math.PI / 4, g = 9.8, T = 2 * v * Math.sin(a) / g;
  p.curve(t => [v * Math.cos(a) * t, v * Math.sin(a) * t - g * t * t / 2], [0, T], {color: "purple", label: "Path"});
  const d = p.dot([0, 0], {color: "orange", step: 2});
  kit.onFrame(t => { const s = (t % T); d.set([v * Math.cos(a) * s, v * Math.sin(a) * s - g * s * s / 2]); });"""


def _off() -> dict | None:
    svc = wiring.service
    return None if svc is not None and svc.is_on else {"status": "failed", "error": NO_COMPANION}


async def _push(message: dict[str, Any]) -> int:
    sent = 0
    for sink in list(guide.sinks):
        try:
            await sink(message)
            sent += 1
        except Exception:
            log.debug("a lesson message could not be sent", exc_info=True)
    return sent


def _run_no() -> int:
    return brain.current.run_no if brain.current is not None else 0


async def begin(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    title = lesson._text(args.get("title"), 80) or "Lesson"
    if await _push({"type": "companion.explain.start", "id": "pending", "title": title}) == 0:
        return {"status": "failed", "error": NO_PAGE}
    lesson.lessons.begun_run = _run_no()
    return {"status": "ok", "note": "The window is open with the title. Now build the lesson and call show_lesson."}


async def show(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    try:
        data = lesson.clean(args)
    except lesson.BadLesson as e:
        return {"status": "failed", "error": str(e)}
    lesson_id = lesson.lessons.new_id()
    waiting = lesson.lessons.expect(lesson_id)
    if await _push({"type": "companion.explain.show", "id": lesson_id, "lesson": data}) == 0:
        lesson.lessons.forget(lesson_id)
        return {"status": "failed", "error": NO_PAGE}
    lesson.lessons.shown = {"id": lesson_id, "title": data["title"], "says": [s["say"] for s in data["steps"]]}
    lesson.lessons.run_no = _run_no()
    try:
        async with asyncio.timeout(lesson.REPORT_SECONDS):
            report = await waiting
    except TimeoutError:
        lesson.lessons.forget(lesson_id)
        lesson.lessons.last_ok = True
        return {
            "status": "shown",
            "steps": len(data["steps"]),
            "note": "The page did not say how the drawing went. Finish with a one-line spoken lead-in.",
        }
    lesson.lessons.last_ok = report["ok"]
    out: dict[str, Any] = {"status": "shown" if report["ok"] else "error", "steps": len(data["steps"])}
    if report["error"]:
        out["error"] = report["error"]
        out["note"] = "The drawing's code failed in the page. Fix it and call show_lesson again."
    if report["warnings"]:
        out["warnings"] = report["warnings"]
    if report["picture"] is not None:
        out["image"] = report["picture"]
        out["image_mime"] = "image/jpeg"
        if report["ok"]:
            out["note"] = LOOK_NOTE
    elif report["ok"]:
        out["note"] = "Finish with a one-line spoken lead-in."
    return out


async def close(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    await _push({"type": "companion.explain.close"})
    lesson.lessons.close()
    return {"status": "ok"}


_STEP = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "A few words."},
        "say": {"type": "string", "description": "One or two spoken sentences: what Polly says while this step shows."},
        "math": {"type": "array", "items": {"type": "string"}, "description": "Optional. LaTeX for a formula this step explains (up to 4). Leave it out when the step has none."},
        "code": {
            "type": "object",
            "description": "Optional. Only when the user is learning to code it or asked for code. Shown with Copy; nothing runs it, so write its output too.",
            "properties": {
                "lang": {"type": "string", "enum": list(lesson.LANGS)},
                "text": {"type": "string"},
                "output": {"type": "string"},
            },
            "required": ["lang", "text"],
        },
    },
    "required": ["say"],
}

TOOLS = [
    ToolSpec(
        name="begin_lesson",
        description="Open the lesson window with its title while you build the lesson (call it first; it is instant).",
        schema={"type": "object", "properties": {"title": {"type": "string"}}, "required": ["title"]},
        handler=begin,
        target="brain",
    ),
    ToolSpec(
        name="show_lesson",
        description=(
            "Teach something visually: a window over the user's screen with a 3D model you build in "
            "code (a 2D plot beside it, or alone, only when the subject calls for one) and steps "
            "that Polly narrates. Math and code on a step are optional: add them only when they help. "
            "Returns how it went and a picture of the last step: look at it and fix what is off.\n\n" + KIT
        ),
        schema={
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "mode": {"type": "string", "enum": list(lesson.MODES), "description": "3d (the usual), 3d+2d when a plot adds something, 2d only for subjects that are flat by nature."},
                "code": {"type": "string", "description": "The drawing: JavaScript using THREE and kit."},
                "steps": {"type": "array", "items": _STEP, "description": "3 to 7 steps, in order."},
            },
            "required": ["title", "mode", "code", "steps"],
        },
        handler=show,
        target="brain",
    ),
    ToolSpec(
        name="explain_close",
        description="Close the lesson window on the user's screen.",
        schema={"type": "object", "properties": {}},
        handler=close,
        target="live",
    ),
]
