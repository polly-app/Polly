"""Private Intelligence by hand: loads the real models and times a search, a fill and a triage.
Never part of a test run.

    cd backend
    uv run --extra local python scripts/local_probe.py                  # the models Polly downloaded
    uv run --extra local python scripts/local_probe.py --models <folder> # a folder with <model id>/ inside

It prints load and answer times and the answers, so a model pick can be judged on this Mac."""

import argparse
import asyncio
import time
from pathlib import Path

from polly_backend.companion.local import download, manifest, prompts
from polly_backend.companion.local.runtime import MlxRuntime


def default_models() -> Path:
    return Path.home() / "Library" / "Application Support" / "Polly" / "companion" / "local" / "models"


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, default=default_models())
    parser.add_argument("--assistant", default="", help="a model id from models.json (default: the pick for this Mac)")
    args = parser.parse_args()
    man = manifest.load()
    assistant = man.get(args.assistant) if args.assistant else man.recommended(manifest.ram_bytes())
    search = man.search
    if assistant is None:
        raise SystemExit(f"unknown model {args.assistant}")
    for m in (assistant, search):
        bad = download.verify(args.models, m, deep=False)
        if bad:
            raise SystemExit(f"{m.id} is missing files in {args.models}: {bad[:3]}")
    print(f"assistant {assistant.name}, search {search.name}, memory {manifest.ram_bytes() / manifest.GB:.0f} GB")
    rt = MlxRuntime(download.model_dir(args.models, assistant), download.model_dir(args.models, search))
    t = time.monotonic()
    vecs = await rt.embed(["Maya leads the platform team at Northwind", "The platform lead is Maya", "I like pizza"])
    print(f"search model: {time.monotonic() - t:.2f} s (first call loads it); similar {float(vecs[0] @ vecs[1]):.2f}, unrelated {float(vecs[0] @ vecs[2]):.2f}")
    field = {"role": "AXTextArea", "label": "Message"}
    user = prompts.fill("Messages", "Jordan Lee", "chat reply", field, "Jordan Lee: Are we still on for climbing on Saturday?", "", "", "")
    for label in ("fill, first (loads the model)", "fill, again"):
        t = time.monotonic()
        out = await rt.generate("fill", prompts.FILL_SYSTEM, user, max_tokens=120)
        print(f"{label}: {time.monotonic() - t:.2f} s -> {out!r}")
    t = time.monotonic()
    out = await rt.generate("triage", prompts.TRIAGE_SYSTEM, prompts.triage("mail", "48% off everything", "From: Shop <deals@shop.test>", "Huge sale ends tonight. Unsubscribe here."), max_tokens=160)
    print(f"triage: {time.monotonic() - t:.2f} s -> {prompts.parse_json(out)}")
    await rt.close()


if __name__ == "__main__":
    asyncio.run(main())
