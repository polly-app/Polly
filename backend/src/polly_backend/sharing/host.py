"""Where share links live: Polly's server (`server/src/sharedAgents.ts`, on AWS), or a stand-in in memory
for tests and `POLLY_SHARE_FAKE=1`. Links are read only from this one address, whatever address a
pasted link shows, so a link can never make Polly fetch from somewhere else."""

import json
import os
import re
import secrets
import time
from typing import Protocol

import httpx

DEFAULT_URL = "https://d2xls5n65cxffj.cloudfront.net"
TIMEOUT = 20.0
SHARE_ID = re.compile(r"(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])")


NOT_READY = "Polly's share service is not ready for links yet (it answered something else). Try again later."


class HostError(Exception):
    """A refusal or failure, in words the user can act on. `status` is the HTTP status, if any."""

    def __init__(self, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.status = status


def share_id(link: str) -> str | None:
    """The id in a link (`https://…/a/<id>`, `polly://agent/<id>`) or a bare id."""
    text = link.strip()
    m = re.search(r"/a/([A-Za-z0-9_-]{22})(?:[/?#]|$)", text) or re.search(
        r"^polly://agent/([A-Za-z0-9_-]{22})/?$", text
    )
    if m:
        return m.group(1)
    m = SHARE_ID.fullmatch(text)
    return m.group(1) if m else None


class ShareHost(Protocol):
    base: str

    async def create(self, package: dict) -> tuple[str, str, str]:
        """Stores a package: (id, link, key)."""
        ...

    async def fetch(self, share: str) -> dict:
        """{"id", "createdAt", "updatedAt", "package"}."""
        ...

    async def update(self, share: str, key: str, package: dict) -> None: ...

    async def remove(self, share: str, key: str) -> None: ...


def _why(status: int, error: str) -> str:
    if status == 404:
        return "This link is off, or it is not a Polly agent link."
    if status == 403:
        return "This office no longer holds the key for that link."
    if status == 413:
        return "This agent is too big to share (over 1 MB). Leave some skills out."
    if status == 429:
        return "Too many links were made from this network in the last hour. Try again later."
    if status == 400:
        return "The share service did not accept this agent."
    return f"The share service answered {status} ({error or 'no reason'})."


class WorkerHost:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")

    async def _call(self, method: str, path: str, body: dict | None = None, key: str = "") -> httpx.Response:
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = f"Bearer {key}"
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT) as client:
                res = await client.request(
                    method, self.base + path, headers=headers, content=None if body is None else json.dumps(body)
                )
        except httpx.HTTPError as e:
            raise HostError("Polly's share service could not be reached. Check the connection and try again.") from e
        if res.status_code >= 400:
            try:
                error = str(res.json().get("error", ""))
            except ValueError:
                error = ""
            raise HostError(_why(res.status_code, error), res.status_code)
        return res

    async def create(self, package: dict) -> tuple[str, str, str]:
        try:
            res = await self._call("POST", "/api/agents", {"package": package})
        except HostError as e:
            if e.status in (404, 405):
                raise HostError(NOT_READY, e.status) from e
            raise
        try:
            data = res.json()
            share, link, key = str(data["id"]), str(data["link"]), str(data["key"])
        except (ValueError, KeyError, TypeError) as e:
            raise HostError(NOT_READY) from e
        if not SHARE_ID.fullmatch(share) or not re.fullmatch(r"[0-9a-f]{32}", key):
            raise HostError(NOT_READY)
        return share, link, key

    async def fetch(self, share: str) -> dict:
        res = await self._call("GET", f"/api/agents/{share}")
        try:
            data = res.json()
        except ValueError as e:
            raise HostError("That link did not hold a Polly agent.") from e
        if not isinstance(data, dict) or not isinstance(data.get("package"), dict):
            raise HostError("That link did not hold a Polly agent.")
        return data

    async def update(self, share: str, key: str, package: dict) -> None:
        await self._call("PUT", f"/api/agents/{share}", {"package": package}, key=key)

    async def remove(self, share: str, key: str) -> None:
        await self._call("DELETE", f"/api/agents/{share}", key=key)


class FakeHost:
    """The Worker's routes in memory, with its limits on size."""

    def __init__(self, base: str = "https://polly.test") -> None:
        self.base = base
        self.items: dict[str, dict] = {}
        self.calls: list[str] = []
        self.down = False

    def _check(self, package: dict) -> None:
        if self.down:
            raise HostError("Polly's share service could not be reached. Check the connection and try again.")
        if len(json.dumps(package).encode()) > 1_000_000:
            raise HostError(_why(413, "too-big"), 413)

    async def create(self, package: dict) -> tuple[str, str, str]:
        self.calls.append("create")
        self._check(package)
        share = secrets.token_urlsafe(16)[:22].ljust(22, "A")
        key = secrets.token_hex(16)
        now = time.time() * 1000
        self.items[share] = {"key": key, "package": json.loads(json.dumps(package)), "createdAt": now, "updatedAt": now}
        return share, f"{self.base}/a/{share}", key

    async def fetch(self, share: str) -> dict:
        self.calls.append("fetch")
        if self.down:
            raise HostError("Polly's share service could not be reached. Check the connection and try again.")
        item = self.items.get(share)
        if item is None:
            raise HostError(_why(404, "not-found"), 404)
        return {"id": share, "createdAt": item["createdAt"], "updatedAt": item["updatedAt"], "package": json.loads(json.dumps(item["package"]))}

    async def update(self, share: str, key: str, package: dict) -> None:
        self.calls.append("update")
        self._check(package)
        item = self.items.get(share)
        if item is None:
            raise HostError(_why(404, "not-found"), 404)
        if item["key"] != key:
            raise HostError(_why(403, "forbidden"), 403)
        item["package"] = json.loads(json.dumps(package))
        item["updatedAt"] = time.time() * 1000

    async def remove(self, share: str, key: str) -> None:
        self.calls.append("remove")
        if self.down:
            raise HostError("Polly's share service could not be reached. Check the connection and try again.")
        item = self.items.get(share)
        if item is not None and item["key"] != key:
            raise HostError(_why(403, "forbidden"), 403)
        self.items.pop(share, None)


def make_host() -> ShareHost:
    if os.environ.get("POLLY_SHARE_FAKE") == "1":
        return FakeHost()
    return WorkerHost(os.environ.get("POLLY_SHARE_URL") or DEFAULT_URL)
