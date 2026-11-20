"""Importing from Figma into a design file, over Figma's REST API with the user's personal access
token.

The token is used for one call, or kept in the user's `settings.json` (readable by the user only,
like the other keys) when they ask to remember it; `POLLY_FIGMA_TOKEN` wins over the file. It is
sent only to `https://api.figma.com`, in its header, and never written to a log, an answer or an
event. Pictures are downloaded only from the addresses the API answers with, each at most 20 MB,
and stored as the studio's content-addressed assets.

The import is one ordinary batch: a new page (unless one is given), then the converted layers to
the right of what is already there. The editor sees it arrive live like any other edit."""

import json
import logging
import os
from typing import TYPE_CHECKING
from urllib.parse import quote, urlparse

import httpx

from ...chief import settings_store
from ..errors import KitError
from ..models import Item, new_id
from . import assets, figma, kit, ops
from .model import Author

if TYPE_CHECKING:
    from ..service import DepartmentService

log = logging.getLogger("polly.departments")

API = "https://api.figma.com"
MAX_FRAMES = 20
MAX_PICTURES = 60
MAX_RESPONSE = 60 * 1024 * 1024
MAX_PICTURE_BYTES = 200 * 1024 * 1024
GAP = 160
TIMEOUT = 60.0
# Tests put a stand-in transport here; never the network in tests.
transport: httpx.AsyncBaseTransport | None = None

NO_TOKEN = (
    "Add a Figma access token to import: in Figma, open Settings, Security, Personal access tokens, "
    "make one with read access to files, and paste it here."
)
REFUSED = "Figma refused the token, or its account cannot open this file. Check the token and that the file is shared with that account."
NOT_FOUND = "Figma has no such file or layer. Check the link (copy it again from Figma)."
RATE_LIMITED = "Figma is limiting requests right now. Try again in a minute."
TOO_BIG = "This Figma file is too big to import at once. In Figma, right-click one frame, choose Copy link to selection, and import that link."
UNREACHABLE = "Figma could not be reached. Check the internet connection and try again."
FAILED = "Figma could not send this file. Try again in a moment."


class FigmaError(KitError):
    """A refused import; `status` is what the route answers."""

    def __init__(self, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.status = status


# --- The token ------------------------------------------------------------------------------------


def saved_token() -> str:
    env = os.environ.get("POLLY_FIGMA_TOKEN", "").strip()
    if env:
        return env
    stored = settings_store._read().get("figma", {})
    return str(stored.get("token", "")).strip() if isinstance(stored, dict) else ""


def save_token(token: str) -> None:
    value = settings_store._read()
    figma_settings = dict(value.get("figma", {}) or {})
    figma_settings["token"] = token.strip()
    value["figma"] = figma_settings
    settings_store._write(value)


def forget_token() -> None:
    value = settings_store._read()
    figma_settings = dict(value.get("figma", {}) or {})
    if "token" in figma_settings:
        figma_settings.pop("token")
        value["figma"] = figma_settings
        settings_store._write(value)


def _clean_token(token: str) -> str:
    token = token.strip()
    if not token or len(token) > 200 or any(ch.isspace() or ord(ch) < 33 or ord(ch) > 126 for ch in token):
        raise FigmaError(NO_TOKEN if not token else "That does not look like a Figma access token. Paste it again.")
    return token


# --- The API ---------------------------------------------------------------------------------------


class Figma:
    def __init__(self, token: str) -> None:
        self._token = token
        self.client = httpx.AsyncClient(transport=transport, timeout=TIMEOUT, follow_redirects=False)

    async def close(self) -> None:
        await self.client.aclose()

    async def get(self, path: str, params: dict | None = None) -> dict:
        try:
            async with self.client.stream("GET", API + path, params=params, headers={"X-Figma-Token": self._token}) as res:
                if res.status_code in (401, 403):
                    raise FigmaError(REFUSED)
                if res.status_code == 404:
                    raise FigmaError(NOT_FOUND, 404)
                if res.status_code == 429:
                    raise FigmaError(RATE_LIMITED, 429)
                if res.status_code == 413:
                    raise FigmaError(TOO_BIG)
                body = bytearray()
                async for chunk in res.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_RESPONSE:
                        raise FigmaError(TOO_BIG)
                status = res.status_code
        except httpx.TimeoutException:
            raise FigmaError(TOO_BIG) from None
        except httpx.HTTPError:
            raise FigmaError(UNREACHABLE, 502) from None
        try:
            data = json.loads(bytes(body))
        except ValueError:
            raise FigmaError(FAILED, 502) from None
        if status == 400:
            err = str(data.get("err", "")) if isinstance(data, dict) else ""
            raise FigmaError(TOO_BIG if "large" in err.lower() or "timeout" in err.lower() else NOT_FOUND)
        if status >= 400 or not isinstance(data, dict):
            raise FigmaError(FAILED, 502)
        return data

    async def picture(self, url: str) -> bytes | None:
        """A picture from an address the API gave (https only, no token, size-capped)."""
        parsed = urlparse(url)
        if parsed.scheme != "https" or not parsed.hostname:
            return None
        try:
            async with self.client.stream("GET", url) as res:
                if res.status_code != 200:
                    return None
                body = bytearray()
                async for chunk in res.aiter_bytes():
                    body += chunk
                    if len(body) > assets.LIMIT:
                        return None
                return bytes(body)
        except httpx.HTTPError:
            return None


# --- Importing -------------------------------------------------------------------------------------


def _page_of(file: dict, node_id: str) -> dict | None:
    for page in (file.get("document") or {}).get("children") or []:
        if page.get("id") == node_id or any(c.get("id") == node_id for c in page.get("children") or []):
            return page
    return None


async def _pictures(api: Figma, key: str, refs: set[str], dept_folder, warnings: list[str]) -> dict[str, str]:
    if not refs:
        return {}
    data = await api.get(f"/v1/files/{quote(key)}/images")
    urls = ((data.get("meta") or {}).get("images") or {}) if isinstance(data.get("meta"), dict) else {}
    out: dict[str, str] = {}
    total = 0
    wanted = sorted(refs)
    if len(wanted) > MAX_PICTURES:
        warnings.append(f"Only the first {MAX_PICTURES} pictures were imported.")
        wanted = wanted[:MAX_PICTURES]
    for ref in wanted:
        url = urls.get(ref)
        if not isinstance(url, str):
            continue
        data_bytes = await api.picture(url)
        if data_bytes is None:
            continue
        total += len(data_bytes)
        if total > MAX_PICTURE_BYTES:
            warnings.append("The file's pictures are very large; the rest were left out.")
            break
        try:
            out[ref] = assets.save(dept_folder, data_bytes)["asset"]
        except KitError:
            continue
    return out


def _placement(doc: dict, page_id: str | None) -> tuple[float, float]:
    """Where imported layers start on an existing page: right of what is there, at its top."""
    page = ops.find_page(doc, page_id) if page_id else None
    if page is None or not page["children"]:
        return 0.0, 0.0
    boxes = [ops.bounds_in_parent(doc["nodes"][c]) for c in page["children"] if c in doc["nodes"]]
    if not boxes:
        return 0.0, 0.0
    return max(b["x"] + b["w"] for b in boxes) + GAP, min(b["y"] for b in boxes)


async def import_figma(
    svc: "DepartmentService",
    item: Item,
    url: str,
    by: Author,
    *,
    token: str = "",
    remember: bool = False,
    page_id: str | None = None,
) -> dict:
    """Imports a Figma file or layer into `item`: `{rev, pageId, nodeIds, warnings}`. Raises
    `FigmaError` (or `KitError`) with a plain reason."""
    why = kit.read_only(svc, item)
    if why:
        raise FigmaError(why)
    try:
        key, node_id = figma.parse_url(url)
    except figma.LinkError as e:
        raise FigmaError(str(e)) from None
    token = _clean_token(token or saved_token())
    _, doc = kit.files(svc).read(item)
    if page_id and not ops.is_page(doc, page_id):
        raise FigmaError("That page is not in this design.")

    warnings: list[str] = []
    api = Figma(token)
    try:
        file = await api.get(f"/v1/files/{quote(key)}", {"depth": 2})
        pages = (file.get("document") or {}).get("children") or []
        if not pages:
            raise FigmaError(NOT_FOUND, 404)
        if node_id:
            page = _page_of(file, node_id)
            if page is not None and page.get("id") == node_id:
                targets = [c.get("id") for c in page.get("children") or [] if c.get("type") != "SLICE"]
            else:
                targets = [node_id]
        else:
            page = pages[0]
            targets = [c.get("id") for c in page.get("children") or [] if c.get("type") != "SLICE"]
        targets = [t for t in targets if isinstance(t, str)]
        if not targets:
            raise FigmaError("That Figma page is empty.")
        if len(targets) > MAX_FRAMES:
            warnings.append(f"The page has {len(targets)} top-level layers; the first {MAX_FRAMES} were imported. Link one frame to import it on its own.")
            targets = targets[:MAX_FRAMES]
        data = await api.get(f"/v1/files/{quote(key)}/nodes", {"ids": ",".join(targets), "geometry": "paths"})
        found = data.get("nodes") or {}
        nodes = [entry["document"] for t in targets if isinstance(entry := found.get(t), dict) and isinstance(entry.get("document"), dict)]
        if not nodes:
            raise FigmaError(NOT_FOUND, 404)
        if remember:
            save_token(token)
        pictures = await _pictures(api, key, figma.image_refs(nodes), kit.dept_folder(svc, item), warnings)
    finally:
        await api.close()

    converted, notes = figma.convert(nodes, pictures)
    warnings += notes
    if not converted:
        raise FigmaError("Nothing in that Figma link can be drawn here." + (" " + warnings[0] if warnings else ""))

    batch: list[dict] = []
    target = page_id
    if target is None:
        name = str((page or {}).get("name") or file.get("name") or "Figma")[:100]
        batch.append({"op": "page.create", "page": {"id": "$figma-page", "name": name}})
        target = "$figma-page"
    x0, y0 = _placement(doc, page_id)
    for i, node in enumerate(converted):
        node["id"] = f"$figma{i + 1}"
        node["x"] = ops.tidy_number(round(node.get("x", 0) + x0, 2))
        node["y"] = ops.tidy_number(round(node.get("y", 0) + y0, 2))
        batch.append({"op": "create", "parent": target, "node": node})
    try:
        rev, ids, _ = kit.edit(svc, item, batch, by, f"figma-{new_id('import')[7:]}")
    except ops.OpError as e:
        log.warning("a Figma import did not fit the design: %s", e)
        raise FigmaError(f"Part of that Figma file cannot be drawn here: {e}.") from None
    return {
        "rev": rev,
        "pageId": ids.get("$figma-page", page_id),
        "nodeIds": [ids[f"$figma{i + 1}"] for i in range(len(converted))],
        "warnings": warnings,
    }
