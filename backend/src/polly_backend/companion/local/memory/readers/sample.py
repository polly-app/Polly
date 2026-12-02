"""Made-up items for `POLLY_LOCAL_FAKE=1`: what the stand-in build reads instead of the user's real
Mail, Messages, Notes, Calendar, folders and screenshots, so the setup, the build and the Memory view
can be shown and tested without anyone's data. Every name, address and message is invented."""

from __future__ import annotations

import time

from . import Batch, Item, Person

_NOW = time.time()

SAMPLES: dict[str, list[Item]] = {
    "mail": [
        Item("mail", "s1", _NOW - 86400 * 2, "Q3 roadmap review",
             "Hi,\n\nCan we move the Q3 roadmap review to Thursday? I lead the platform team at Northwind and need the numbers first.\n\nMaya",
             who="From: Maya Chen <maya.chen@northwind.test>", people=[Person("Maya Chen", ["maya.chen@northwind.test"])]),
        Item("mail", "s2", _NOW - 86400, "Re: Q3 roadmap review", "Thursday works. Cheers, Sam",
             who="From: Sam Rivera <me@home.test>\nTo: Maya Chen", from_me=True, mine=["Thursday works. Cheers, Sam"],
             people=[Person("Sam Rivera", ["me@home.test"]), Person("Maya Chen", ["maya.chen@northwind.test"])]),
        Item("mail", "s3", _NOW - 86400 * 5, "Kitchen quote",
             "Hello Sam, the quote for the kitchen fitting is 4,200 and we can start on the 14th. Regards, Tom Okafor, Okafor Builders",
             who="From: Tom Okafor <tom@okaforbuilders.test>", people=[Person("Tom Okafor", ["tom@okaforbuilders.test"], org="Okafor Builders")]),
    ],
    "messages": [
        Item("messages", "s4", _NOW - 3600 * 5, "Jordan Lee",
             "Jordan Lee: Are we still on for the climbing gym on Saturday?\nMe: Yes! 10am at Boulder Barn\nJordan Lee: Great, I'll bring the spare harness",
             who="Chat: Jordan Lee", people=[Person("Jordan Lee", [], ["+1 555 010 2233"])], mine=["Yes! 10am at Boulder Barn"], append=True),
    ],
    "notes": [
        Item("notes", "s5", _NOW - 86400 * 9, "Flat lease", "Flat lease ends on 31 March. Landlord is Priya Nair, priya.nair@lettings.test.", from_me=True),
    ],
    "calendar": [
        Item("calendar", "s6", _NOW + 86400 * 2, "Q3 roadmap review", "Event: Q3 roadmap review\nWhen: Thursday 14:00 to 15:00\nWith: Maya Chen",
             people=[Person("Maya Chen", ["maya.chen@northwind.test"])]),
    ],
    "folders": [],
    "screenshots": [],
}


class SampleReader:
    def __init__(self, source: str) -> None:
        self.source = source

    def read(self, since: float, cursor: str, limit: int) -> Batch:
        if cursor == "done":
            return Batch([], "done")
        return Batch(list(SAMPLES.get(self.source, []))[:limit], "done")
