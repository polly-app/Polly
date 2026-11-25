"""Files the user attaches in a chat: kept for the chat, copied into the agent's folder when the
message reaches it, named in the prompt, and pictures sent along as images."""

import base64
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
from conftest import AUTH

from polly_backend import attachments

PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


class InboxTest(unittest.TestCase):
    def test_saves_by_content_and_name_and_resolves_only_its_own(self) -> None:
        with TemporaryDirectory() as root:
            inbox = attachments.Inbox(Path(root))
            ref = inbox.save("a1", "../../secret/Brief v2.pdf", b"%PDF-1", "")
            self.assertTrue(ref.id.endswith("__Brief v2.pdf"))
            self.assertEqual((ref.name, ref.mime, ref.size), ("Brief v2.pdf", "application/pdf", 6))
            self.assertEqual(inbox.resolve("a1", [ref.id, ref.id]), [Path(root) / "a1" / ref.id])
            self.assertIsNone(inbox.path("a2", ref.id))
            self.assertIsNone(inbox.path("a1", "../a1/" + ref.id))
            with self.assertRaises(attachments.BadFile):
                inbox.resolve("a1", ["0123456789abcdef__gone.txt"])
            with self.assertRaises(attachments.BadFile):
                inbox.save("a1", "empty.txt", b"")

    def test_delivers_into_a_hidden_ignored_folder_without_clobbering(self) -> None:
        with TemporaryDirectory() as root, TemporaryDirectory() as work:
            inbox = attachments.Inbox(Path(root))
            one = inbox.resolve("a", [inbox.save("a", "notes.txt", b"one").id])
            two = inbox.resolve("a", [inbox.save("a", "notes.txt", b"two").id])
            pic = inbox.resolve("a", [inbox.save("a", "dot.png", PIXEL).id])
            first = attachments.deliver(one + pic, Path(work))
            again = attachments.deliver(one, Path(work))
            other = attachments.deliver(two, Path(work))
            folder = Path(work) / ".polly" / "attachments"
            self.assertEqual([p.name for p in first], ["notes.txt", "dot.png"])
            self.assertEqual(again, first[:1])
            self.assertEqual(other[0], folder / "notes (2).txt")
            self.assertEqual((Path(work) / ".polly" / ".gitignore").read_text(), "*\n")
            self.assertEqual(attachments.images(first), [("image/png", base64.b64encode(PIXEL).decode())])
            note = attachments.note(first, 1)
            self.assertIn(f"- {folder / 'notes.txt'} (text/plain, 3 bytes)", note)
            self.assertIn("shown to you as images", note)


def test_an_agent_opens_the_files_attached_in_its_chat(server: str) -> None:
    agent_id = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Juno"}).json()["id"]
    try:
        up = httpx.post(
            f"{server}/agents/{agent_id}/files",
            params={"name": "plan.txt"},
            content=b"ship friday",
            headers={**AUTH, "Content-Type": "text/plain"},
        )
        assert up.status_code == 201, up.text
        ref = up.json()
        assert (ref["name"], ref["mime"], ref["size"]) == ("plan.txt", "text/plain", 11)

        got = httpx.get(f"{server}/agents/{agent_id}/files/{ref['id']}", headers=AUTH)
        assert got.status_code == 200 and got.content == b"ship friday"
        assert httpx.get(f"{server}/agents/{agent_id}/files/0123456789abcdef__x.txt", headers=AUTH).status_code == 404

        empty = httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": " "})
        assert empty.status_code == 400

        sent = httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": "", "files": [ref["id"]]})
        assert sent.status_code == 202, sent.text
        deadline = time.time() + 30
        while time.time() < deadline:
            messages = httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json()
            replies = [m for m in messages if m["role"] == "agent" and not m["streaming"] and m["text"]]
            if replies:
                break
            time.sleep(0.2)
        else:
            raise AssertionError("no reply")
        user = next(m for m in messages if m["role"] == "user")
        assert user["files"] == [ref]
        # The fake agent opened the file from the path in its prompt; its harness takes no images.
        assert replies[-1]["text"] == "files 1 | plan.txt=ship friday | images 0"

        cleared = httpx.delete(f"{server}/agents/{agent_id}/messages", headers=AUTH)
        assert cleared.status_code == 200
        assert httpx.get(f"{server}/agents/{agent_id}/files/{ref['id']}", headers=AUTH).status_code == 404
    finally:
        httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)
