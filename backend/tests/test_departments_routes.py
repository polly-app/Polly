"""The department kit over HTTP on the real app, with stand-in pictures: every route needs the
token, place a building, run a job, review, the file route, residents as staff, and the agents'
tool server over real stdio."""

import json
import os
import subprocess
import sys

os.environ["POLLY_IMAGES_FAKE"] = "1"

import httpx
from conftest import AUTH, TOKEN
from test_chief import wait_for

from polly_backend.departments import fake_images
from polly_backend.departments import wiring as departments

fake_images.DELAY = 0.0


def test_every_new_route_needs_the_token(server: str) -> None:
    calls = [
        ("GET", "/departments/kinds"),
        ("GET", "/departments/snapshot"),
        ("GET", "/departments"),
        ("POST", "/departments"),
        ("DELETE", "/departments/dept-1"),
        ("PUT", "/departments/dept-1/settings"),
        ("GET", "/departments/dept-1/items"),
        ("POST", "/departments/dept-1/jobs"),
        ("POST", "/jobs/job-1/finish"),
        ("POST", "/jobs/job-1/answer"),
        ("POST", "/items/item-1/approve"),
        ("POST", "/items/item-1/comment"),
        ("POST", "/items/item-1/redo"),
        ("POST", "/items/item-1/retry"),
        ("GET", "/items/item-1/file"),
        ("PUT", "/departments/images/model"),
        ("POST", "/department-tools/list"),
        ("POST", "/department-tools/send_job"),
    ]
    for method, path in calls:
        assert httpx.request(method, server + path, json={}).status_code == 401, path
        wrong = httpx.request(method, server + path, json={}, headers={"Authorization": "Bearer nope"})
        assert wrong.status_code == 401, path


def test_build_run_review_and_remove_over_http(server: str) -> None:
    kinds = httpx.get(f"{server}/departments/kinds", headers=AUTH).json()
    assert kinds[0]["name"] == "Design Studio" and "knowHow" not in kinds[0]
    snap = httpx.get(f"{server}/departments/snapshot", headers=AUTH).json()
    assert snap["images"]["ready"] is True and snap["images"]["provider"] == "fake"
    assert "key" not in json.dumps(snap["images"]).lower()

    bad = httpx.post(f"{server}/departments", headers=AUTH, json={"kindId": "design-studio", "plotId": "../x"})
    assert bad.status_code == 400 and "no such plot" in bad.json()["detail"]
    made = httpx.post(f"{server}/departments", headers=AUTH, json={"kindId": "design-studio", "plotId": "plot-north"})
    assert made.status_code == 200, made.text
    dept = made.json()
    assert dept["status"] == "ready" and len(dept["residentIds"]) == 2

    # Residents are staff, with their department; they cannot be fired one by one.
    agents = {a["id"]: a for a in httpx.get(f"{server}/agents", headers=AUTH).json()}
    for rid in dept["residentIds"]:
        assert agents[rid]["departmentId"] == dept["id"] and agents[rid]["teamId"] == dept["id"]
        refused = httpx.delete(f"{server}/agents/{rid}", headers=AUTH)
        assert refused.status_code == 409 and "Remove the building instead" in refused.json()["detail"]

    job = httpx.post(f"{server}/departments/{dept['id']}/jobs", headers=AUTH, json={"brief": "a paper boat", "count": 2}).json()
    assert job["status"] == "making" and job["from"]["kind"] == "user"

    def ready() -> list[dict] | None:
        items = httpx.get(f"{server}/departments/{dept['id']}/items", headers=AUTH).json()
        mine = [i for i in items if i["jobId"] == job["id"]]
        return mine if len(mine) == 2 and all(i["state"] == "review" for i in mine) else None

    items = wait_for(ready, timeout=60)
    ask_ids = [a["id"] for a in httpx.get(f"{server}/approvals", headers=AUTH).json()]
    assert f"deptreview-{job['id']}" in ask_ids

    png = httpx.get(f"{server}/items/{items[0]['id']}/file", headers=AUTH)
    assert png.status_code == 200 and png.headers["content-type"] == "image/png" and png.content[:4] == b"\x89PNG"

    approved = httpx.post(f"{server}/items/{items[0]['id']}/approve", headers=AUTH)
    assert approved.json()["state"] == "approved"
    v2 = httpx.post(f"{server}/items/{items[1]['id']}/comment", headers=AUTH, json={"text": "more waves"}).json()
    assert v2["versionOf"] == items[1]["id"] and v2["version"] == 2
    again = httpx.post(f"{server}/items/{items[0]['id']}/approve", headers=AUTH)
    assert again.status_code == 400

    # Approving every newest version through Needs you finishes the job.
    def made_v2() -> bool:
        items_now = httpx.get(f"{server}/departments/{dept['id']}/items", headers=AUTH).json()
        return any(i["id"] == v2["id"] and i["state"] == "review" for i in items_now)

    wait_for(made_v2, timeout=60)
    answer = httpx.post(f"{server}/approvals/deptreview-{job['id']}", headers=AUTH, json={"decision": "approve_all"})
    assert answer.status_code < 300, answer.text
    snap = httpx.get(f"{server}/departments/snapshot", headers=AUTH).json()
    assert next(j for j in snap["jobs"] if j["id"] == job["id"])["status"] == "done"

    settings = httpx.put(f"{server}/departments/{dept['id']}/settings", headers=AUTH, json={"teamsWithoutAsking": True})
    assert settings.json()["settings"]["teamsWithoutAsking"] is True

    folder = departments.service.folder_of(departments.service.department(dept["id"]))
    files = sorted(p.name for p in folder.iterdir())
    gone = httpx.delete(f"{server}/departments/{dept['id']}", headers=AUTH)
    assert gone.status_code == 200
    agents = {a["id"] for a in httpx.get(f"{server}/agents", headers=AUTH).json()}
    assert not agents & set(dept["residentIds"])
    assert sorted(p.name for p in folder.iterdir()) == files  # the files stay
    assert httpx.get(f"{server}/items/{items[0]['id']}/file", headers=AUTH).status_code == 404


def test_the_tool_server_lists_a_residents_tools_over_stdio(server: str) -> None:
    dept = httpx.post(f"{server}/departments", headers=AUTH, json={"kindId": "design-studio", "plotId": "plot-west"}).json()
    try:
        svc = departments.service
        resident = dept["residentIds"][1]
        manager_record = __import__("polly_backend.main", fromlist=["agents"]).agents.agents[resident].record
        servers = [s for p in __import__("polly_backend.main", fromlist=["agents"]).agents.mcp_providers for s in p(manager_record)]
        studio = next(s for s in servers if s.name == "polly-studio")
        env = {**os.environ, **{e.name: e.value for e in studio.env}, "POLLY_BACKEND_URL": server}
        assert env["POLLY_TOKEN"] == TOKEN
        lines = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "list_items", "arguments": {}}},
        ]
        out = subprocess.run(
            [sys.executable, "-m", "polly_backend.departments.mcp_server"],
            input="\n".join(json.dumps(m) for m in lines) + "\n",
            capture_output=True,
            check=False,
            text=True,
            env=env,
            timeout=30,
        ).stdout.splitlines()
        replies = [json.loads(line) for line in out]
        names = [t["name"] for t in replies[1]["result"]["tools"]]
        assert names[:3] == ["generate_image", "remake_image", "list_items"]
        assert replies[2]["result"]["isError"] is False
        # A made-up session is refused.
        refused = httpx.post(f"{server}/department-tools/list", headers=AUTH, json={"session": "nope"})
        assert refused.status_code == 403
        assert svc.department_of(resident) is not None
    finally:
        httpx.delete(f"{server}/departments/{dept['id']}", headers=AUTH)
