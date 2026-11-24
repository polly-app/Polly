// The host's agent in the meeting (spec meeting-agent): its own character in the agent's seat (the
// head of the table, seat 0), seated, with no camera disc, and over its head a name tag
// "<Name>, agent" with its state in words ("Thinking", "Putting up a timeline"). No dots.
//
// When someone asks it, it turns toward them for a few seconds (at most a third of a turn either
// way, so it stays at the table), then back. Everyone draws it from the room's view alone: its
// name, its look (the character catalog's id) and its words. Nothing here runs unless an agent is in.
//
// Voice (spec meeting-agent-voice): while someone holds the agent floor it turns to them for as
// long as they hold it and its tag says "Listening to <Name>" in its own colour (worked out on
// every page from the floor, so it shows at once); "Speaking" fills the tag with that colour.

import { useFrame } from "@react-three/fiber";
import { Suspense, useMemo, useRef } from "react";
import type { Group } from "three";
import { MEETING_AGENT_SEAT } from "../../shared/net";
import { avatarById } from "../characters/catalog";
import { Character } from "../characters/Character";
import { floorY } from "../interior/dimensions";
import { MEETING_SEATS } from "../interior/meetingFloor";
import type { FloorLayout } from "../interior/types";
import { useAgentRoom } from "./agentStore";
import { agentTagState, turnToward } from "./agentRules";
import { useMeeting } from "./meetingStore";
import { useRoster } from "./useRoster";
import { MEETING_SEAT_Y, userSeatFor } from "./seatPlaces";

/** The sit clip's own seat height (the guest chair's): the body sits on the seat with no offset. */
const CLIP_SEAT_Y = 0.47;
/** The sit clip leans back a little; this pulls the body onto the seat. */
const SIT_FORWARD = 0.06;
/** How long it looks at whoever asked. */
const LOOK_MS = 6000;

function AgentTag({ name, words }: { name: string; words: string }) {
  const floor = useAgentRoom().floor;
  const { who } = useRoster();
  const w = agentTagState(words, floor ? who(floor).name : null);
  return (
    <div className="mt-agent-tag" data-state={w.state} data-busy={w.state === "busy" || w.state === "thinking" || undefined}>
      <span className="mt-agent-tag-name">
        {name}
        <span className="mt-agent-tag-kind">, agent</span>
      </span>
      <span className="mt-agent-tag-state">{w.text}</span>
    </div>
  );
}

export function MeetingAgent({ layout }: { layout: FloorLayout }) {
  const m = useMeeting();
  const agent = m.view?.agent ?? null;
  if (!agent || !m.view) return null;
  return (
    <Suspense fallback={null}>
      <SeatedAgent name={agent.name} look={agent.look} words={agent.words} floor={floorY(layout.level, 0)} />
    </Suspense>
  );
}

function SeatedAgent({ name, look, words, floor }: { name: string; look: string; words: string; floor: number }) {
  const seat = useMemo(() => userSeatFor(MEETING_AGENT_SEAT), []);
  const group = useRef<Group>(null);
  const appearance = useMemo(() => ({ avatar: avatarById(look).id, badge: null }), [look]);
  // Who asked last, and when: the seat it turns to.
  const room = useAgentRoom();
  const m = useMeeting();
  const lastAsk = [...room.chat].reverse().find((l) => l.kind === "ask");
  const askerSeat = lastAsk ? (m.view?.present.find((p) => p.id === lastAsk.from)?.seat ?? null) : null;
  // When this page saw the ask (the room's clock may differ from this one).
  const target = useRef({ id: "", seat: null as number | null, at: 0 });
  if (lastAsk && target.current.id !== lastAsk.id) target.current = { id: lastAsk.id, seat: askerSeat, at: Date.now() };
  // Whoever holds the floor: looked at while they hold it, and for a few seconds after.
  const holderSeat = room.floor ? (m.view?.present.find((p) => p.id === room.floor)?.seat ?? null) : null;
  if (holderSeat !== null) target.current = { id: `floor:${room.floor}`, seat: holderSeat, at: Date.now() };
  const held = useRef<number | null>(null);
  held.current = holderSeat;

  const yaw = useRef(seat.yaw);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const t = target.current;
    // Held: the look keeps going (and lasts a few seconds past letting go).
    if (held.current !== null) t.at = Date.now();
    const looking = t.seat !== null && Date.now() - t.at < LOOK_MS;
    const to = looking ? turnToward(seat, MEETING_SEATS[t.seat!]) : seat.yaw;
    yaw.current += (to - yaw.current) * Math.min(1, dt * 3);
    g.rotation.y = yaw.current;
    g.position.set(seat.x + Math.sin(seat.yaw) * SIT_FORWARD, floor + MEETING_SEAT_Y - CLIP_SEAT_Y, seat.z + Math.cos(seat.yaw) * SIT_FORWARD);
  });

  return <Character groupRef={group} appearance={appearance} action="sit" phase={0.37} label={<AgentTag name={name} words={words} />} />;
}
