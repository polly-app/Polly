"""Importing from Figma, with recorded Figma REST answers (`fixtures/figma/`) and no network: link
reading, the conversion of every node type, auto layout, text, vectors, pictures, transforms and
flips, the import routes with the token kept or not, plain refusals, and the token never showing
up in logs, answers or events."""

import json
import logging
import math
import os
import stat
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_departments import make, run
from test_ui_studio import PNG_1x1

from polly_backend.departments import routes as kit_routes
from polly_backend.departments import tools
from polly_backend.departments.design import figma, figma_import, kit, ops
from polly_backend.departments.errors import KitError
from polly_backend.departments.models import Job

RECORDED = Path(__file__).parent / "fixtures" / "figma"
TOKEN = "figd_secret-token-123"
ASSET = "a" * 64 + ".png"


def recorded(name: str) -> dict:
    return json.loads((RECORDED / name).read_text())


def documents() -> list[dict]:
    nodes = recorded("nodes.json")["nodes"]
    return [nodes["1:2"]["document"], nodes["2:1"]["document"]]


def by_name(nodes: list[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    stack = list(nodes)
    while stack:
        n = stack.pop()
        out[n["name"]] = n
        stack += n.get("children", [])
    return out


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("POLLY_DATA_DIR", str(tmp_path / "settings"))
    monkeypatch.setenv("POLLY_ENGINE_FAKE", "1")
    monkeypatch.delenv("POLLY_FIGMA_TOKEN", raising=False)
    monkeypatch.setattr(figma_import, "transport", None)


# --- Links ------------------------------------------------------------------------------------------


def test_figma_links_are_read() -> None:
    key = "AbCdEf1234567890"
    assert figma.parse_url(f"https://www.figma.com/design/{key}/Habit-app?node-id=1-23&t=x") == (key, "1:23")
    assert figma.parse_url(f"https://figma.com/file/{key}/Habit-app") == (key, None)
    assert figma.parse_url(f"www.figma.com/design/{key}/x?node-id=1%3A23") == (key, "1:23")
    assert figma.parse_url(f"https://www.figma.com/design/{key}/branch/Branch123456/x?node-id=4-5") == ("Branch123456", "4:5")
    assert figma.parse_url(f"https://www.figma.com/design/{key}/x?node-id=I12-3;4-5") == (key, "I12:3;4:5")
    for bad in ("https://example.com/design/AbCdEf1234567890/x", "https://www.figma.com/proto/AbCdEf1234567890/x", "https://www.figma.com/design/../x", "https://www.figma.com/design/", f"https://www.figma.com/design/{key}/x?node-id=../etc"):
        with pytest.raises(figma.LinkError):
            figma.parse_url(bad)


# --- Conversion ---------------------------------------------------------------------------------------


def test_every_node_type_converts_into_a_sound_design() -> None:
    nodes, warnings = figma.convert(documents(), {"img-hero": ASSET})
    doc, _ = ops.apply_ops(ops.empty_doc(), [{"op": "create", "parent": "page-1", "node": n} for n in nodes])
    assert ops.problems(doc) == []
    named = {n["name"]: n for n in doc["nodes"].values()}
    assert {n["type"] for n in doc["nodes"].values()} == {"frame", "text", "image", "rect", "group", "ellipse", "vector", "line"}
    assert "Note" not in named and "Export" not in named  # a sticky is warned about, a slice is not
    assert any("Sticky layers are not supported" in w for w in warnings)
    assert not any("Slice" in w for w in warnings)
    # Positions are relative to the import's top-left corner.
    assert (named["Sign in"]["x"], named["Sign in"]["y"]) == (0, 0) and (named["Canvas"]["x"], named["Canvas"]["y"]) == (500, 0)


def test_frames_and_auto_layout() -> None:
    named = by_name(figma.convert(documents(), {"img-hero": ASSET})[0])
    screen = named["Sign in"]
    assert screen["type"] == "frame" and screen["clip"] is True and screen["fills"] == [{"type": "solid", "color": "#ffffff", "opacity": 1, "visible": True}]
    assert screen["layout"] == {"mode": "column", "gap": 12, "padding": [24, 24, 24, 24], "align": "center", "justify": "start", "wrap": False}
    assert screen["effects"] == [{"type": "drop-shadow", "x": 0, "y": 4, "blur": 12, "spread": 0, "color": "#00000040", "visible": True}]
    button = named["Primary button"]
    assert button["layout"]["mode"] == "row" and button["layout"]["justify"] == "center" and button["sizing"] == {"h": "fill", "v": "hug"}
    assert button["fills"] == [{"type": "linear", "angle": 90, "stops": [{"at": 0, "color": "#3d5980"}, {"at": 1, "color": "#4c45e6"}], "opacity": 1, "visible": True}]
    assert button["stroke"] == {"color": "#00000033", "width": 1, "align": "inside", "dashed": True} and button["radius"] == 12
    assert "absolute" not in named["Divider"]  # not in an auto layout
    canvas = named["Canvas"]
    assert "layout" not in canvas and canvas["clip"] is False and canvas["effects"][0]["type"] == "background-blur"


def test_text_is_mapped_to_mac_fonts_with_a_warning_for_mixed_styles() -> None:
    named, warnings = figma.convert(documents(), {})
    named = by_name(named)
    title = named["Title"]
    assert (title["text"], title["font"], title["size"], title["weight"], title["lineHeight"], title["letterSpacing"]) == ("Welcome back", "SF Pro", 28, 700, 34, -0.5)
    assert title["sizing"] == {"h": "hug", "v": "hug"} and title["fills"] == [{"type": "solid", "color": "#17141f"}]
    label = named["Label"]
    assert (label["font"], label["case"], label["decoration"], label["align"], label["lineHeight"]) == ("SF Mono", "upper", "underline", "center", 0)
    count = named["Count"]
    assert (count["font"], count["italic"], count["valign"], count["sizing"]) == ("New York", True, "middle", {"h": "fixed", "v": "hug"})
    assert any("mixes styles" in w for w in warnings) and any("Inter is drawn in SF Pro" in w for w in warnings)
    assert figma.font_for("Georgia") == "Georgia" and figma.font_for("Fira Code") == "SF Mono" and figma.font_for("Nunito") == "SF Pro Rounded"


def test_vectors_lines_pictures_and_hidden_layers() -> None:
    nodes, warnings = figma.convert(documents(), {"img-hero": ASSET})
    named = by_name(nodes)
    chevron = named["Chevron"]
    assert chevron["type"] == "vector" and chevron["viewBox"] == [0, 0, 24, 24]
    assert [(p["d"], p["fill"]) for p in chevron["paths"]] == [("M0 0L24 12L0 24L0 0Z", "#1a1a1a"), ("M1 1L23 12L1 23Z", "#808080")]
    assert named["Star"]["paths"][0]["fillRule"] == "evenodd"
    line = named["Divider"]
    assert line["type"] == "line" and line["w"] == 300 and line["h"] == 0 and line["stroke"]["align"] == "center"
    hero = named["Hero"]
    assert hero["type"] == "image" and hero["asset"] == ASSET and hero["fit"] == "cover" and hero["radius"] == [16, 16, 0, 0]
    assert named["Old header"]["visible"] is False
    assert any("Gradient angular" in w for w in warnings)
    # Without the picture the layer stays, its fill is left out, and the user is told.
    named, warnings = figma.convert(documents(), {})
    assert by_name(named)["Hero"]["type"] == "rect" and any("could not be fetched" in w for w in warnings)
    assert figma.image_refs(documents()) == {"img-hero"}


def test_transforms_rotations_flips_and_groups_land_in_place() -> None:
    nodes, _ = figma.convert(documents(), {})
    named = by_name(nodes)
    card = named["Rotated card"]
    # Centred at (700, 300) in Figma, inside a frame at (600, 200): (100, 100) in the frame.
    assert (card["w"], card["h"], card["x"], card["y"]) == (100, 50, 50, 75)
    assert card["rotation"] == -45 and "flipX" not in card
    arrow = named["Flipped arrow"]
    assert arrow["flipX"] is True and arrow["rotation"] == 0 and (arrow["x"], arrow["y"]) == (40, 200)
    doc, _ = ops.apply_ops(ops.empty_doc(), [{"op": "create", "parent": "page-1", "node": n} for n in nodes])
    by = {n["name"]: n for n in doc["nodes"].values()}
    badge = by["Badge"]
    assert (badge["x"], badge["y"], badge["w"], badge["h"]) == (220, 280, 80, 40)
    assert (by["Dot"]["x"], by["Dot"]["y"], by["Count"]["x"], by["Count"]["y"]) == (0, 0, 50, 10)
    a, b = math.cos(math.radians(30)), math.sin(math.radians(30))
    assert figma.rotation_and_flip((a, b, -b, a)) == (30, False)
    assert figma.rotation_and_flip((-a, -b, -b, a)) == (30, True)


# --- The import --------------------------------------------------------------------------------------


class Recorder:
    """A stand-in for api.figma.com and the picture host, recording every request."""

    def __init__(self, answers: dict[str, httpx.Response] | None = None) -> None:
        self.requests: list[httpx.Request] = []
        self.answers = answers or {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path
        for prefix, response in self.answers.items():
            if path.startswith(prefix):
                return response
        if request.url.host == "s3-alpha.figma.com":
            return httpx.Response(200, content=PNG_1x1)
        if path.endswith("/nodes"):
            wanted = request.url.params["ids"].split(",")
            nodes = recorded("nodes.json")["nodes"]
            return httpx.Response(200, json={"name": "Habit app", "nodes": {i: nodes.get(i) for i in wanted}})
        if path.endswith("/images"):
            return httpx.Response(200, json=recorded("images.json"))
        return httpx.Response(200, json=recorded("file.json"))


def _app(tmp_path):
    svc, events = make(tmp_path)
    app = FastAPI()
    app.include_router(kit_routes.make_router(svc, lambda: None, lambda s: None))
    return svc, events, app


def _design(svc, client) -> tuple[str, str]:
    dept = client.post("/departments", json={"kindId": "ui-studio", "plotId": "plot-north"}).json()
    mira = dept["residentIds"][1]
    job = Job(departmentId=dept["id"], brief="import", count=1)
    svc.store.jobs[job.id] = job
    item, _, _ = kit.new_design(svc, mira, job, "Imported", ["iPhone 16"])
    return item.id, mira


URL = "https://www.figma.com/design/AbCdEf1234567890/Habit-app"


def test_an_import_lands_as_one_batch_and_the_token_stays_secret(tmp_path, monkeypatch, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    recorder = Recorder()
    monkeypatch.setattr(figma_import, "transport", httpx.MockTransport(recorder))
    svc, events, app = _app(tmp_path)
    with TestClient(app) as client:
        item_id, _ = _design(svc, client)
        assert client.get("/designs/figma").json() == {"tokenSaved": False}
        missing = client.post(f"/designs/{item_id}/import/figma", json={"url": URL})
        assert missing.status_code == 422 and missing.json()["detail"].startswith("Add a Figma access token")
        assert recorder.requests == []
        bad_link = client.post(f"/designs/{item_id}/import/figma", json={"url": "https://example.com/x", "token": TOKEN})
        assert bad_link.status_code == 422 and "not a Figma link" in bad_link.json()["detail"]

        answer = client.post(f"/designs/{item_id}/import/figma", json={"url": URL, "token": TOKEN, "remember": True})
        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert set(body) == {"rev", "pageId", "nodeIds", "warnings"} and len(body["nodeIds"]) == 2
        loaded = client.get(f"/designs/{item_id}").json()
        assert loaded["rev"] == body["rev"]
        page = ops.find_page(loaded["doc"], body["pageId"])
        assert page["name"] == "Mobile" and page["children"] == body["nodeIds"]
        hero = next(n for n in loaded["doc"]["nodes"].values() if n["name"] == "Hero")
        assert hero["type"] == "image" and client.get(f"/design-assets/{svc.store.departments[next(iter(svc.store.departments))].id}/{hero['asset']}").content == PNG_1x1
        edit = [e for e in events if e["type"] == "design.ops"][-1]
        assert edit["rev"] == body["rev"] and edit["by"]["kind"] == "user" and edit["batchId"].startswith("figma-")
        assert any("Inter is drawn in SF Pro" in w for w in body["warnings"])

        # The token went to api.figma.com only, in its header; pictures came from the API's own
        # addresses, without it.
        for request in recorder.requests:
            if request.url.host == "api.figma.com":
                assert request.headers["X-Figma-Token"] == TOKEN and request.url.scheme == "https"
                assert TOKEN not in str(request.url)
            else:
                assert request.url.host == "s3-alpha.figma.com" and "X-Figma-Token" not in request.headers
        assert {r.url.path for r in recorder.requests if r.url.host == "s3-alpha.figma.com"} == {"/img/aa/bb/hero"}
        nodes_call = next(r for r in recorder.requests if r.url.path.endswith("/nodes"))
        assert nodes_call.url.params["geometry"] == "paths" and nodes_call.url.params["ids"] == "1:2,2:1"

        # Kept in the settings, readable by the user only; never in an answer, event or log.
        settings = Path(os.environ["POLLY_DATA_DIR"]) / "settings.json"
        assert json.loads(settings.read_text())["figma"]["token"] == TOKEN
        assert stat.S_IMODE(settings.stat().st_mode) == 0o600
        assert client.get("/designs/figma").json() == {"tokenSaved": True}
        assert TOKEN not in answer.text and TOKEN not in json.dumps(events)
        assert not any(TOKEN in record.getMessage() for record in caplog.records)

        # A linked layer goes onto a chosen page, right of what is there, with the saved token.
        again = client.post(f"/designs/{item_id}/import/figma", json={"url": URL + "?node-id=1-5", "pageId": "page-1"})
        assert again.status_code == 200, again.text
        doc = client.get(f"/designs/{item_id}").json()["doc"]
        [button] = again.json()["nodeIds"]
        assert again.json()["pageId"] == "page-1" and doc["pages"][0]["children"][-1] == button
        first = doc["nodes"][doc["pages"][0]["children"][0]]
        assert doc["nodes"][button]["x"] == first["x"] + first["w"] + figma_import.GAP

        assert client.delete("/designs/figma/token").json() == {"tokenSaved": False}
        assert "token" not in json.loads(settings.read_text())["figma"]
        assert client.post(f"/designs/{item_id}/import/figma", json={"url": URL}).status_code == 422


def test_a_token_used_once_is_not_kept(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(figma_import, "transport", httpx.MockTransport(Recorder()))
    svc, _, app = _app(tmp_path)
    with TestClient(app) as client:
        item_id, _ = _design(svc, client)
        assert client.post(f"/designs/{item_id}/import/figma", json={"url": URL, "token": TOKEN}).status_code == 200
        assert client.get("/designs/figma").json() == {"tokenSaved": False}


@pytest.mark.parametrize(
    ("status", "body", "want_status", "want"),
    [
        (403, {"status": 403, "err": "Invalid token"}, 422, "refused the token"),
        (404, {"status": 404, "err": "Not found"}, 404, "no such file"),
        (429, {"status": 429, "err": "Rate limit exceeded"}, 429, "Try again in a minute"),
        (400, {"status": 400, "err": "Request too large"}, 422, "too big"),
        (500, {"status": 500, "err": "Internal"}, 502, "could not send"),
    ],
)
def test_figma_refusals_are_plain(tmp_path, monkeypatch, status, body, want_status, want) -> None:
    monkeypatch.setattr(figma_import, "transport", httpx.MockTransport(Recorder({"/v1/files": httpx.Response(status, json=body)})))
    svc, _, app = _app(tmp_path)
    with TestClient(app) as client:
        item_id, _ = _design(svc, client)
        answer = client.post(f"/designs/{item_id}/import/figma", json={"url": URL, "token": TOKEN, "remember": True})
        assert answer.status_code == want_status and want in answer.json()["detail"] and TOKEN not in answer.text
        assert client.get("/designs/figma").json() == {"tokenSaved": False}  # a refused token is not kept


def test_a_file_too_big_and_a_read_only_design_are_refused(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(figma_import, "transport", httpx.MockTransport(Recorder()))
    monkeypatch.setattr(figma_import, "MAX_RESPONSE", 500)
    svc, _, app = _app(tmp_path)
    with TestClient(app) as client:
        item_id, _ = _design(svc, client)
        big = client.post(f"/designs/{item_id}/import/figma", json={"url": URL, "token": TOKEN})
        assert big.status_code == 422 and "too big to import at once" in big.json()["detail"]
        item = svc.item(item_id)
        item.state = "approved"
        refused = client.post(f"/designs/{item_id}/import/figma", json={"url": URL, "token": TOKEN})
        assert refused.status_code == 422 and "read only" in refused.json()["detail"]


def test_residents_import_with_the_saved_token_only(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(figma_import, "transport", httpx.MockTransport(Recorder()))

    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        mira = dept.residentIds[1]
        assert "import_figma" in [t["name"] for t in tools.listing(svc, mira)]
        job = Job(departmentId=dept.id, brief="import", count=1)
        svc.store.jobs[job.id] = job
        item, _, _ = kit.new_design(svc, mira, job, "Imported", None)
        with pytest.raises(KitError, match="REFUSED no Figma access token is saved"):
            await tools.call(svc, mira, "import_figma", {"item_id": item.id, "url": URL})
        figma_import.save_token(TOKEN)
        answer = await tools.call(svc, mira, "import_figma", {"item_id": item.id, "url": URL + "?node-id=2-1"})
        assert answer.startswith("rev ") and "Imported 1 top layers" in answer and TOKEN not in answer

    run(go())
