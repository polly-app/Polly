---
inclusion: always
---

# Rules for 3D web work

1. **Measure before and after.** `page_perf` from fixed views before a change and after it,
   then `perf_compare`. Feel is not a measurement.
2. **Judge the look from several views.** `page_contact_sheet` from 3 to 6 views, never one
   angle. Use `baseline_save` and `screenshot_diff` when the look must hold.
3. **Near stays sharp.** Savings come from far, hidden and off-screen things, never from what
   the player stands next to.
4. **Count every pass.** Shadow maps, probes and render targets are draws too.
5. **Never loosen a budget to make a change pass.** Fix the change, or agree a new budget with
   the user on purpose.
6. **Every model goes through `gltf_inspect` before it enters a scene**, and through
   `gltf_optimize` once. Never re-compress a KTX2 texture.
7. **Every downloaded asset gets a licence record** (`licence_add`) before it ships, and the
   credits come from those records (`credits_write`).
8. **Blender runs from scripts with autoexec off.** Never run scripts embedded in a
   downloaded `.blend`.
9. **Report honestly.** Headless timings are a guide, counts are exact. Say what was not
   checked (a device, a view, a real display).
