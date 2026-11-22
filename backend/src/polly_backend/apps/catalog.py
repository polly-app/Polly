"""The apps Polly offers. An app's slug is its Composio toolkit slug. Adding an app is one
line here (and an icon in the web's `appIcons.tsx`, which falls back to the first letter)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class AppSpec:
    slug: str
    name: str
    # What kind of app it is, for grouping the list in Settings.
    group: str = ""


APPS: tuple[AppSpec, ...] = (
    # The first five were the whole list before the marketplace; their order stays.
    AppSpec("gmail", "Gmail", "Mail"),
    AppSpec("notion", "Notion", "Docs and notes"),
    AppSpec("slack", "Slack", "Chat"),
    AppSpec("linear", "Linear", "Work tracking"),
    AppSpec("googledrive", "Drive", "Files"),
    # Mail, calendar and meetings.
    AppSpec("outlook", "Outlook", "Mail"),
    AppSpec("googlecalendar", "Google Calendar", "Calendar"),
    AppSpec("calendly", "Calendly", "Calendar"),
    AppSpec("googlemeet", "Google Meet", "Calendar"),
    AppSpec("zoom", "Zoom", "Calendar"),
    # Docs, sheets and tasks.
    AppSpec("googledocs", "Google Docs", "Docs and notes"),
    AppSpec("googlesheets", "Google Sheets", "Docs and notes"),
    AppSpec("airtable", "Airtable", "Docs and notes"),
    AppSpec("googletasks", "Google Tasks", "Tasks"),
    AppSpec("todoist", "Todoist", "Tasks"),
    AppSpec("trello", "Trello", "Tasks"),
    AppSpec("asana", "Asana", "Work tracking"),
    AppSpec("jira", "Jira", "Work tracking"),
    # Building software.
    AppSpec("github", "GitHub", "Code"),
    AppSpec("sentry", "Sentry", "Code"),
    AppSpec("supabase", "Supabase", "Code"),
    # Design, video and social.
    AppSpec("figma", "Figma", "Design and media"),
    AppSpec("canva", "Canva", "Design and media"),
    AppSpec("youtube", "YouTube", "Design and media"),
    AppSpec("spotify", "Spotify", "Design and media"),
    AppSpec("twitter", "X (Twitter)", "Social"),
    AppSpec("linkedin", "LinkedIn", "Social"),
    AppSpec("reddit", "Reddit", "Social"),
    AppSpec("discord", "Discord", "Chat"),
    AppSpec("hubspot", "HubSpot", "Customers"),
    # Money, places, weather and the web.
    AppSpec("ynab", "YNAB", "Money"),
    AppSpec("yelp", "Yelp", "Places"),
    AppSpec("accu_weather", "AccuWeather", "Places"),
    AppSpec("composio_search", "Web search", "Web"),
    AppSpec("exa", "Exa", "Web"),
)

SLUGS: tuple[str, ...] = tuple(a.slug for a in APPS)


def find(slug: str) -> AppSpec | None:
    return next((a for a in APPS if a.slug == slug), None)


def name_of(slug: str) -> str:
    spec = find(slug)
    return spec.name if spec else slug
