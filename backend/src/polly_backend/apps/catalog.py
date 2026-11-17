"""The apps Polly offers. An app's slug is its Composio toolkit slug. Adding an app is one
line here (and an icon in the web's `appIcons.tsx`, which falls back to the first letter)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class AppSpec:
    slug: str
    name: str


APPS: tuple[AppSpec, ...] = (
    AppSpec("gmail", "Gmail"),
    AppSpec("notion", "Notion"),
    AppSpec("slack", "Slack"),
    AppSpec("linear", "Linear"),
    AppSpec("googledrive", "Drive"),
)

SLUGS: tuple[str, ...] = tuple(a.slug for a in APPS)


def find(slug: str) -> AppSpec | None:
    return next((a for a in APPS if a.slug == slug), None)


def name_of(slug: str) -> str:
    spec = find(slug)
    return spec.name if spec else slug
