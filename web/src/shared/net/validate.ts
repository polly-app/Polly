// Guards for every message, used by the server on what clients send and by the client on what
// the server sends. Each returns a clamped copy, or null when the message does not fit the
// protocol. Nothing here trusts its input: names lose control characters, numbers are clamped,
// looks are plain ids (the client maps an unknown id to a default avatar, never to a URL).

import {
  type ClientMessage,
  type ErrorCode,
  type HelloMsg,
  type Look,
  MAX_MESSAGE_BYTES,
  OWNER_KEY,
  NAME_MAX,
  PEER_ANIMS,
  type PeerAnim,
  type Peer,
  type PeerState,
  type ServerMessage,
  type Space,
} from "./protocol";
import { parseVoiceClient, parseVoiceServer } from "./voice";
import { parseCode } from "./codes";

/** Positions further out than this (metres, any axis) are clamped: the island is ~640 m across. */
export const WORLD_LIMIT = 1000;
const BUILDING_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const AVATAR_ID = /^[A-Za-z0-9_]{1,48}$/;
const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;
const RESUME = /^[A-Za-z0-9_-]{16,64}$/;
const ERROR_CODES: readonly ErrorCode[] = ["full", "no-office", "bad-version", "bad-hello", "too-big", "too-fast", "replaced", "removed", "moved", "link-limit", "busy"];
const MAX_LEVEL = 99;
const MAX_SEQ = Number.MAX_SAFE_INTEGER;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, step: number) => Math.round(v / step) * step;
/** Rounded to `step` and tidied so 0.1 + 0.2 style noise does not leak into JSON. */
const quant = (v: number, step: number, digits: number) => Number(round(v, step).toFixed(digits));

export function wrapAngle(a: number): number {
  const t = 2 * Math.PI;
  let r = a % t;
  if (r > Math.PI) r -= t;
  if (r < -Math.PI) r += t;
  return r;
}

/** Trimmed, control and formatting characters removed, at most `NAME_MAX` characters. Null if empty. */
export function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  // Control characters (C0, C1) and bidi / zero-width formatting marks.
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, "").trim();
  if (!s) return null;
  return Array.from(s).slice(0, NAME_MAX).join("").trim() || null;
}

export function cleanLook(v: unknown): Look | null {
  if (!isObj(v) || typeof v.avatar !== "string" || !AVATAR_ID.test(v.avatar)) return null;
  return { avatar: v.avatar };
}

export function cleanSpace(v: unknown): Space | null {
  if (!isObj(v)) return null;
  if (v.k === "island") return { k: "island" };
  if (v.k === "building" && typeof v.id === "string" && BUILDING_ID.test(v.id) && isNum(v.level)) {
    return { k: "building", id: v.id, level: clamp(Math.round(v.level), 0, MAX_LEVEL) };
  }
  return null;
}

export function cleanState(v: unknown): PeerState | null {
  if (!isObj(v)) return null;
  const p = v.p;
  if (!Array.isArray(p) || p.length !== 3 || !p.every(isNum)) return null;
  if (!isNum(v.yaw) || !isNum(v.spd) || !isNum(v.air) || !isNum(v.seq)) return null;
  if (typeof v.anim !== "string" || !(PEER_ANIMS as readonly string[]).includes(v.anim)) return null;
  const sp = cleanSpace(v.sp);
  if (!sp) return null;
  return {
    p: [
      quant(clamp(p[0], -WORLD_LIMIT, WORLD_LIMIT), 0.01, 2),
      quant(clamp(p[1], -WORLD_LIMIT, WORLD_LIMIT), 0.01, 2),
      quant(clamp(p[2], -WORLD_LIMIT, WORLD_LIMIT), 0.01, 2),
    ],
    yaw: quant(wrapAngle(v.yaw), 0.01, 2),
    anim: v.anim as PeerAnim,
    spd: quant(clamp(v.spd, 0, 20), 0.05, 2),
    air: quant(clamp(v.air, 0, 1), 0.05, 2),
    sp,
    ...cleanScooter(v.sc, v.rd),
    seq: clamp(Math.floor(v.seq), 0, MAX_SEQ),
  };
}

/** A person's scooter and their place on it (both optional); anything malformed is dropped. */
function cleanScooter(sc: unknown, rd: unknown): Pick<PeerState, "sc" | "rd"> {
  const out: Pick<PeerState, "sc" | "rd"> = {};
  if (Array.isArray(sc) && sc.length === 10 && sc.every(isNum)) {
    const [x, y, z, yaw, pitch, lean, steer, stand, fall, brake] = sc as number[];
    const w = (n: number) => quant(clamp(n, -WORLD_LIMIT, WORLD_LIMIT), 0.01, 2);
    const a = (n: number, lim: number) => quant(clamp(n, -lim, lim), 0.01, 2);
    out.sc = [w(x), w(y), w(z), quant(wrapAngle(yaw), 0.01, 2), a(pitch, 1), a(lean, 1), a(steer, 1), a(stand, 1), a(fall, 1), quant(clamp(brake, 0, 1), 0.05, 2)];
    if (Array.isArray(rd) && rd.length === 3 && rd.every(isNum)) {
      const kind = Math.round(rd[0] as number);
      if (kind >= 1 && kind <= 3) out.rd = [kind, quant(clamp(rd[1] as number, 0, 1), 0.01, 2), (rd[2] as number) < 0 ? -1 : 1];
    }
  }
  return out;
}

function cleanPeer(v: unknown): Peer | null {
  if (!isObj(v) || typeof v.id !== "string" || !PEER_ID.test(v.id)) return null;
  const name = cleanName(v.name);
  const look = cleanLook(v.look);
  if (!name || !look) return null;
  const s = v.s === null ? null : cleanState(v.s);
  if (v.s !== null && !s) return null;
  return v.owner === true ? { id: v.id, name, look, s, owner: true } : { id: v.id, name, look, s };
}

function parseJson(raw: unknown): Obj | null {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** What the server accepts from a client. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  const m = parseJson(raw);
  if (!m) return null;
  if (m.t === "hello") {
    if (!isNum(m.v)) return null;
    const name = cleanName(m.name);
    const look = cleanLook(m.look);
    if (!name || !look) return null;
    const hello: HelloMsg = { t: "hello", v: Math.floor(m.v), name, look };
    if (typeof m.resume === "string" && RESUME.test(m.resume)) hello.resume = m.resume;
    if (typeof m.key === "string" && RESUME.test(m.key)) hello.key = m.key;
    if (typeof m.owner === "string" && OWNER_KEY.test(m.owner)) hello.owner = m.owner;
    return hello;
  }
  if (m.t === "remove") return typeof m.id === "string" && PEER_ID.test(m.id) ? { t: "remove", id: m.id } : null;
  if (m.t === "new-link") return { t: "new-link" };
  if (m.t === "state") {
    const s = cleanState(m.s);
    return s ? { t: "state", s } : null;
  }
  // Voice and boardroom (voice.ts).
  return parseVoiceClient(m);
}

/** What the client accepts from the server. Batches are big, so the byte limit does not apply. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== "string") return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(m)) return null;
  switch (m.t) {
    case "welcome": {
      if (typeof m.selfId !== "string" || typeof m.resume !== "string" || !isNum(m.serverTime) || !Array.isArray(m.peers)) return null;
      const peers = m.peers.map(cleanPeer).filter((p): p is Peer => p !== null);
      return { t: "welcome", selfId: m.selfId, resume: m.resume, peers, serverTime: m.serverTime, ...(m.owner === true ? { owner: true as const } : {}) };
    }
    case "moved": {
      const code = typeof m.code === "string" ? parseCode(m.code) : null;
      return code && code === m.code ? { t: "moved", code } : null;
    }
    case "joined": {
      const peer = cleanPeer(m.peer);
      return peer ? { t: "joined", peer } : null;
    }
    case "left":
      return typeof m.id === "string" && PEER_ID.test(m.id) ? { t: "left", id: m.id } : null;
    case "batch": {
      if (!isNum(m.serverTime) || !Array.isArray(m.states)) return null;
      const states: [string, PeerState][] = [];
      for (const e of m.states) {
        if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== "string" || !PEER_ID.test(e[0])) continue;
        const s = cleanState(e[1]);
        if (s) states.push([e[0], s]);
      }
      return { t: "batch", serverTime: m.serverTime, states };
    }
    case "error":
      return typeof m.code === "string" && (ERROR_CODES as readonly string[]).includes(m.code) ? { t: "error", code: m.code as ErrorCode } : null;
    default:
      // Voice and boardroom (voice.ts).
      return parseVoiceServer(m);
  }
}
