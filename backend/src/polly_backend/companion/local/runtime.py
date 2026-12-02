"""The two local models behind one small interface.

- `generate(task, system, user)`: one answer from the assistant model, a fresh context every time.
  Low temperature with nucleus sampling and a repetition penalty: greedy decoding on small models
  tends to loop, and a high temperature invents.
- `embed(texts, kind)`: unit vectors from the search model. EmbeddingGemma wants its task prefix:
  `task: search result | query: ` for what is searched for, `title: none | text: ` for what is stored.

`MlxRuntime` runs both on MLX in one worker thread (MLX work is kept off the event loop and never
runs on two threads at once). Each model loads on first use and unloads after `IDLE_UNLOAD` seconds
unused. Loading never touches the network: the paths are the verified local folders and the
Hugging Face libraries are told to stay offline.

`FakeRuntime` (`POLLY_LOCAL_FAKE=1`, and tests) answers from rules: fixed drafts, triage and
extractions read from the text itself, and hashed bag-of-words embeddings, so similar text is near."""

from __future__ import annotations

import asyncio
import concurrent.futures
import hashlib
import json
import logging
import os
import re
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, Literal, Protocol

log = logging.getLogger("polly.companion.local")

Task = Literal["fill", "ask", "triage", "extract", "profile", "style", "suggest"]
EmbedKind = Literal["query", "document"]

IDLE_UNLOAD = 600.0
TEMPERATURE = 0.2
TOP_P = 0.95
REPETITION_PENALTY = 1.1
EMBED_MAX_TOKENS = 512
EMBED_BATCH = 16
QUERY_PREFIX = "task: search result | query: "
DOC_PREFIX = "title: none | text: "


class RuntimeError_(Exception):
    """The model could not answer; `code` names why (`not-loaded`, `load-failed`, `failed`)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class Runtime(Protocol):
    async def generate(self, task: Task, system: str, user: str, max_tokens: int = 512) -> str: ...

    async def embed(self, texts: list[str], kind: EmbedKind = "document") -> Any: ...

    async def close(self) -> None: ...


# --- Thinking tags and stray markup -------------------------------------------------------------

_THINK = re.compile(r"<(think|thinking)>.*?</\1>", re.DOTALL | re.IGNORECASE)
_CHANNEL = re.compile(r"<\|channel\|?>.*?<\|?channel\|>", re.DOTALL)
_SPECIAL = re.compile(r"<(?:start_of_turn|end_of_turn|eos|bos|pad)>|<\|[a-z_]+\|>")


def clean_answer(text: str) -> str:
    text = _THINK.sub("", text)
    text = _CHANNEL.sub("", text)
    text = _SPECIAL.sub("", text)
    return text.strip()


# --- MLX ----------------------------------------------------------------------------------------


class MlxRuntime:
    def __init__(self, assistant_dir: Path, search_dir: Path, idle_unload: float = IDLE_UNLOAD) -> None:
        self.assistant_dir = assistant_dir
        self.search_dir = search_dir
        self.idle_unload = idle_unload
        self._pool = concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="polly-mlx")
        self._lm: tuple[Any, Any] | None = None
        self._emb: tuple[Any, Any] | None = None
        self._used = time.monotonic()
        self._reaper: asyncio.Task | None = None
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

    async def _run(self, fn: Callable[[], Any]) -> Any:
        self._used = time.monotonic()
        if self._reaper is None or self._reaper.done():
            self._reaper = asyncio.get_running_loop().create_task(self._reap())
        try:
            return await asyncio.get_running_loop().run_in_executor(self._pool, fn)
        finally:
            self._used = time.monotonic()

    async def _reap(self) -> None:
        while self._lm is not None or self._emb is not None:
            await asyncio.sleep(min(60.0, self.idle_unload))
            if time.monotonic() - self._used >= self.idle_unload:
                await asyncio.get_running_loop().run_in_executor(self._pool, self._unload)

    def _unload(self) -> None:
        self._lm = None
        self._emb = None
        try:
            import mlx.core as mx

            mx.clear_cache()
        except Exception:  # noqa: BLE001
            log.debug("clearing the MLX cache failed")

    def _load_lm(self) -> tuple[Any, Any]:
        if self._lm is None:
            try:
                from mlx_lm import load

                self._lm = load(str(self.assistant_dir))[:2]
            except Exception as e:
                log.warning("loading the assistant model failed: %s", type(e).__name__)
                raise RuntimeError_("load-failed") from e
        return self._lm

    def _load_emb(self) -> tuple[Any, Any]:
        if self._emb is None:
            try:
                from mlx_embeddings import load

                self._emb = load(str(self.search_dir))
            except Exception as e:
                log.warning("loading the search model failed: %s", type(e).__name__)
                raise RuntimeError_("load-failed") from e
        return self._emb

    def _generate(self, system: str, user: str, max_tokens: int) -> str:
        from mlx_lm import generate
        from mlx_lm.sample_utils import make_logits_processors, make_sampler

        model, tokenizer = self._load_lm()
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        try:
            prompt = tokenizer.apply_chat_template(messages, add_generation_prompt=True, enable_thinking=False)
        except Exception:  # noqa: BLE001 — a template with no system turn
            merged = [{"role": "user", "content": f"{system}\n\n{user}"}]
            prompt = tokenizer.apply_chat_template(merged, add_generation_prompt=True)
        text = generate(
            model,
            tokenizer,
            prompt=prompt,
            max_tokens=max_tokens,
            sampler=make_sampler(temp=TEMPERATURE, top_p=TOP_P),
            logits_processors=make_logits_processors(repetition_penalty=REPETITION_PENALTY),
            verbose=False,
        )
        return clean_answer(text)

    def _embed(self, texts: list[str], kind: EmbedKind) -> Any:
        import mlx.core as mx
        import numpy as np

        model, processor = self._load_emb()
        prefix = QUERY_PREFIX if kind == "query" else DOC_PREFIX
        out = []
        for i in range(0, len(texts), EMBED_BATCH):
            batch = [prefix + t for t in texts[i : i + EMBED_BATCH]]
            # The model is called directly: the library's own helper passes `input_ids` by name,
            # which the Gemma embedding model does not take.
            enc = processor(batch, return_tensors="mlx", padding=True, truncation=True, max_length=EMBED_MAX_TOKENS)
            got = model(enc["input_ids"], attention_mask=enc["attention_mask"])
            vecs = got.text_embeds
            mx.eval(vecs)
            out.append(np.array(vecs.astype(mx.float32)))
        if not out:
            return np.zeros((0, 0), dtype=np.float32)
        vecs = np.concatenate(out)
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        return vecs / np.maximum(norms, 1e-9)

    async def generate(self, task: Task, system: str, user: str, max_tokens: int = 512) -> str:
        try:
            return await self._run(lambda: self._generate(system, user, max_tokens))
        except RuntimeError_:
            raise
        except Exception as e:
            log.warning("the assistant model failed (%s): %s", task, type(e).__name__)
            raise RuntimeError_("failed") from e

    async def embed(self, texts: list[str], kind: EmbedKind = "document") -> Any:
        try:
            return await self._run(lambda: self._embed(texts, kind))
        except RuntimeError_:
            raise
        except Exception as e:
            log.warning("the search model failed: %s", type(e).__name__)
            raise RuntimeError_("failed") from e

    async def close(self) -> None:
        if self._reaper is not None:
            self._reaper.cancel()
        await asyncio.get_running_loop().run_in_executor(self._pool, self._unload)
        self._pool.shutdown(wait=False)


# --- The stand-in -------------------------------------------------------------------------------

FAKE_DIM = 64
FAKE_DRAFT = "Thanks for the note. Thursday at 2 pm works for me; I'll send an invite."
_WORD = re.compile(r"[a-z0-9@.]+")
_FROM = re.compile(r"^From:\s*(?P<name>[^<\n]*?)\s*<(?P<email>[^>\s]+@[^>\s]+)>", re.MULTILINE)
_SUBJECT = re.compile(r"^(?:Subject|Title):\s*(?P<s>.+)$", re.MULTILINE)


class FakeRuntime:
    """Deterministic answers for tests and `polly-dev`. `scripts` overrides a task's answer."""

    def __init__(self, scripts: dict[str, Callable[[str, str], str]] | None = None) -> None:
        self.scripts = dict(scripts or {})
        self.calls: list[tuple[str, str]] = []

    async def generate(self, task: Task, system: str, user: str, max_tokens: int = 512) -> str:
        self.calls.append((task, user))
        if task in self.scripts:
            return self.scripts[task](system, user)
        if task == "fill":
            return FAKE_DRAFT
        if task == "ask":
            return json.dumps({"say": "Done.", "actions": []})
        if task == "triage":
            junk = bool(re.search(r"unsubscribe|% off|sale ends", user, re.IGNORECASE))
            return json.dumps({"junk": junk, "sensitive": False, "summary": user[-160:].strip()})
        if task == "extract":
            return json.dumps(_fake_extract(user))
        if task in ("profile", "style"):
            return "Short and friendly; signs off with the first name."
        if task == "suggest":
            return "none"
        return ""

    async def embed(self, texts: list[str], kind: EmbedKind = "document") -> Any:
        import numpy as np

        out = np.zeros((len(texts), FAKE_DIM), dtype=np.float32)
        for i, t in enumerate(texts):
            for w in _WORD.findall(t.lower()):
                h = int.from_bytes(hashlib.blake2b(w.encode(), digest_size=4).digest(), "little")
                out[i, h % FAKE_DIM] += 1.0
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        return out / np.maximum(norms, 1e-9)

    async def close(self) -> None:
        return None


def _fake_extract(text: str) -> dict:
    entities = []
    facts = []
    chunk = re.search(r"<chunk id=\"(\d+)\"", text)
    cid = int(chunk.group(1)) if chunk else 0
    for m in _FROM.finditer(text):
        name = m.group("name").strip() or m.group("email").split("@")[0]
        entities.append({"name": name, "type": "person", "email": m.group("email").lower()})
        subject = _SUBJECT.search(text)
        if subject:
            facts.append({"about": name, "text": f"{name} wrote about {subject.group('s').strip()}", "chunk": cid})
    return {"entities": entities, "edges": [], "facts": facts}


def make(fake: bool, assistant_dir: Path | None, search_dir: Path | None) -> Runtime:
    if fake:
        return FakeRuntime()
    if assistant_dir is None or search_dir is None:
        raise RuntimeError_("not-loaded")
    return MlxRuntime(assistant_dir, search_dir)
