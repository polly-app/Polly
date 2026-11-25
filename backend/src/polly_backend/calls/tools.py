"""The `polly-calls` tools an agent sees, and what every session is told about them."""

from .models import LANGUAGES

_STR = {"type": "string"}

TOOLS: list[dict] = [
    {
        "name": "place_call",
        "description": (
            "Have a voice assistant phone a business or person for the user: to book, reschedule or "
            "cancel, or to ask about availability, prices or opening hours. It knows only this brief. "
            "The user sees the brief and approves the call first; returns at once, and the result "
            "comes as a later message, so end your turn after placing it."
        ),
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["to", "callee", "goal"],
            "properties": {
                "to": {
                    **_STR,
                    "description": "The number to call, with its country code: +91 40 1234 5678.",
                },
                "callee": {
                    **_STR,
                    "description": 'Who is called: "Paradise, Banjara Hills", "Dr. Mehta\'s clinic".',
                },
                "goal": {
                    **_STR,
                    "description": 'The outcome wanted, specific: "Book a table for 4 this Saturday at 8pm."',
                },
                "details": {
                    **_STR,
                    "description": "Facts it may use: the name it is under, dates, party size, an existing booking reference.",
                },
                "flexibility": {
                    **_STR,
                    "description": 'What it may accept instead: "7:30 to 9pm, or Sunday at the same time".',
                },
                "never_agree_to": {
                    **_STR,
                    "description": 'What it must not agree to: "prepaying, a deposit over ₹500".',
                },
                "may_share": {
                    **_STR,
                    "description": 'What it may say about the user: "first name, party size".',
                },
                "questions": {
                    "type": "array",
                    "items": _STR,
                    "maxItems": 8,
                    "description": "Things to find out on the call.",
                },
                "language": {
                    "type": "string",
                    "enum": list(LANGUAGES),
                    "description": "The language to speak; leave out for the user's default.",
                },
                "opening": {
                    **_STR,
                    "description": "The first line when they pick up, in the call's language. Leave out for the default.",
                },
                "share_callback": {
                    "type": "boolean",
                    "description": "Whether it may give the user's own number as the callback number.",
                },
            },
        },
    },
    {
        "name": "get_call",
        "description": "Where a call you placed is now (waiting, ringing, live, done, failed, cancelled), with its result and transcript once it has ended.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["call_id"],
            "properties": {"call_id": _STR},
        },
    },
]

PREAMBLE = """Phone calls (the `polly-calls` tools): you can have a voice assistant phone a business or person
for the user with place_call: to book, reschedule or cancel, or to ask about availability, prices or
hours. The voice assistant knows only the brief you write, so make it complete: the number with its
country code, the goal as a specific outcome, the details it may use, what it may accept instead, what
it must not agree to, and what it may say about the user. If you are missing any of these, ask the
user first (a ui_form works well), and find the number yourself when you can. One business per call.
Keep card numbers, passwords, one-time codes, PINs, ID and bank numbers out of every brief. The user
approves every call and may edit the brief; end your turn after place_call. The result comes to you
as a message when the call ends: tell the user what happened in a line or two."""
