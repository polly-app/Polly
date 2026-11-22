"""Writes the marketplace as JSON for the web's demo (no backend): the templates, categories and
the apps they name. A test checks the file matches, so run this after changing a template:

    uv run python -m polly_backend.marketplace.export
"""

import json
from pathlib import Path

from ..apps import catalog as apps_catalog
from . import catalog

OUT = (
    Path(__file__).resolve().parents[4] / "web" / "src" / "office" / "marketplace" / "catalog.json"
)


def data() -> dict:
    return {
        **catalog.catalog().wire(),
        "apps": [{"slug": a.slug, "name": a.name, "group": a.group} for a in apps_catalog.APPS],
    }


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data(), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
