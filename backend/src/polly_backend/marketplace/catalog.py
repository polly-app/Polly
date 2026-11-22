"""Every template Polly offers, and the categories they are shown in. Adding an agent is one
`Template` in `work.py` or `life.py`."""

from .life import LIFE
from .models import Catalog, Category, Template
from .work import WORK

CATEGORIES: list[Category] = [
    Category(id="build", name="Build", group="work"),
    Category(id="design", name="Design", group="work"),
    Category(id="media", name="Media", group="work"),
    Category(id="writing", name="Writing and research", group="work"),
    Category(id="data", name="Data", group="work"),
    Category(id="growth", name="Growth", group="work"),
    Category(id="time", name="Time and mail", group="life"),
    Category(id="health", name="Health", group="life"),
    Category(id="money", name="Money", group="life"),
    Category(id="travel", name="Travel", group="life"),
    Category(id="home", name="Home", group="life"),
    Category(id="learning", name="Learning", group="life"),
]

# Each agent's banner pattern, so neighbours on a shelf look different.
PATTERNS = {
    "software-engineer": "grid",
    "qa-engineer": "dither",
    "product-manager": "stripes",
    "product-designer": "rings",
    "video-producer": "waves",
    "writer": "stripes",
    "researcher": "rings",
    "data-analyst": "grid",
    "social-media-manager": "waves",
    "calendar-manager": "grid",
    "inbox-manager": "stripes",
    "fitness-coach": "waves",
    "nutrition-coach": "dither",
    "bills-and-budget": "grid",
    "trip-planner": "waves",
    "home-and-errands": "dither",
    "study-coach": "rings",
    "daily-briefing": "dither",
}

TEMPLATES: list[Template] = [*WORK, *LIFE]
for _t in TEMPLATES:
    _t.pattern = PATTERNS.get(_t.id, "dither")  # type: ignore[assignment]


def find(template_id: str) -> Template | None:
    return next((t for t in TEMPLATES if t.id == template_id), None)


def catalog() -> Catalog:
    return Catalog(templates=TEMPLATES, categories=CATEGORIES)
