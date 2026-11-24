// meeting-screens on the web: the F menu's rows per role, refusals that name who is sharing, which
// screen the hint is for (walking up, seated), the full view's faces shot, and theater framing.
import { describe, expect, it } from "vitest";
import { emptyScreens, type MeetingScreens, type MeetingView } from "../../../shared/net";
import { MEETING_SCREENS, MEETING_SEATS, SEAT_COUNT, screensInView } from "../../interior/meetingFloor";
import { theaterShot } from "../../voice/theaterShot";
import { contentLine, possessive, screenAhead, screenInSeatView, screenMenu, sharesLine } from "../screenRules";
import { facesShot, FACES_BAND, SEATED_DISC_TOP, DISC_SIZE, screenShot, tableShot } from "../seatPlaces";

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  id: "0123456789abcdef",
  title: "Weekly sync",
  hostId: "h",
  invited: ["h", "a", "b"],
  present: [
    { id: "h", seat: 1, since: 1 },
    { id: "a", seat: 5, since: 2 },
    { id: "b", seat: 9, since: 3 },
  ],
  startedAt: 0,
  screens: emptyScreens(),
  twoShares: false,
  agent: null,
  askPolicy: "everyone",
  agenda: [],
  transcript: false,
  liveCaptions: false,
  noCaptions: [],
  endingAt: null,
  ...over,
});
const names: Record<string, string> = { h: "Maya", a: "Ada", b: "James" };
const nameOf = (id: string) => names[id] ?? "Someone";
const ids = (items: { id: string }[]) => items.map((i) => i.id);
const with1 = (holder: string): MeetingScreens => [{ kind: "share", holder }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }];

describe("the F menu", () => {
  it("offers only Share on an empty screen, to the host too", () => {
    expect(ids(screenMenu(view(), "a", 2, nameOf))).toEqual(["share"]);
    expect(ids(screenMenu(view(), "h", 2, nameOf))).toEqual(["share"]);
  });

  it("shows Stop sharing and Full view on my share, and Clear and Move for the host", () => {
    expect(ids(screenMenu(view({ screens: with1("a") }), "a", 1, nameOf))).toEqual(["stop", "full"]);
    // The host's own share: Stop, not Clear.
    expect(ids(screenMenu(view({ screens: with1("h") }), "h", 1, nameOf))).toEqual(["stop", "full", "move"]);
    const host = screenMenu(view({ screens: with1("a") }), "h", 1, nameOf);
    expect(ids(host)).toEqual(["share", "full", "clear", "move"]);
    expect(host.find((i) => i.id === "clear")?.note).toBe("Ends Ada's share");
  });

  it("refuses a second share with who is sharing, and allows it with two shares on", () => {
    const share = screenMenu(view({ screens: with1("a") }), "b", 3, nameOf)[0];
    expect(share).toMatchObject({ id: "share", enabled: false, note: "Ada is sharing on Screen 1. One share at a time." });
    expect(screenMenu(view({ screens: with1("a") }), "b", 1, nameOf)[0]).toMatchObject({ enabled: false, note: "Ada is sharing on Screen 1." });
    expect(screenMenu(view({ screens: with1("a"), twoShares: true }), "b", 3, nameOf)[0]).toMatchObject({ enabled: true });
  });

  it("hides Share on other screens while I share (moving is the host's)", () => {
    expect(ids(screenMenu(view({ screens: with1("a"), twoShares: true }), "a", 3, nameOf))).toEqual([]);
  });

  it("says when sharing isn't available", () => {
    expect(screenMenu(view(), "a", 1, nameOf, false)[0]).toMatchObject({ enabled: false, note: "Screen sharing isn't available here." });
  });
});

describe("words", () => {
  it("says what a screen shows and who shares where", () => {
    expect(contentLine({ kind: "share", holder: "b" }, "a", nameOf)).toBe("James' screen");
    expect(contentLine({ kind: "share", holder: "a" }, "a", nameOf)).toBe("Your screen");
    expect(contentLine({ kind: "board", boardId: "x", title: "Roadmap" }, "a", nameOf)).toBe("Roadmap");
    expect(contentLine({ kind: "empty" }, "a", nameOf)).toBe("Nothing on it yet");
    expect(possessive("Ada")).toBe("Ada's");
    expect(sharesLine(view({ screens: with1("a") }), "a", nameOf)).toBe("You on Screen 1");
    expect(sharesLine(view(), "a", nameOf)).toBeNull();
  });
});

describe("which screen the hint is for", () => {
  it("is the screen I walk up to and face, not one behind me or off to the side", () => {
    for (const s of MEETING_SCREENS) {
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const x = s.x + fx * 2;
      const z = s.z + fz * 2;
      const facing = Math.atan2(-fx, -fz);
      expect(screenAhead(x, z, facing)?.n).toBe(s.n);
      expect(screenAhead(x, z, facing + Math.PI)).toBeNull();
      expect(screenAhead(s.x + fx * 5, s.z + fz * 5, facing)?.n ?? null).not.toBe(s.n);
      const side = s.width / 2 + 1.2;
      expect(screenAhead(x + fz * side, z - fx * side, facing)?.n ?? null).not.toBe(s.n);
    }
  });

  it("seated, is the screen I look at, or at the table one in view", () => {
    for (const seat of MEETING_SEATS) {
      for (const n of [1, 2, 3, 4] as const) expect(screenInSeatView(seat, n)?.n).toBe(n);
      const ahead = screenInSeatView(seat, 0);
      expect(ahead).not.toBeNull();
      // A screen with something on it wins over an empty one in view.
      for (const s of screensInView(seat, MEETING_SCREENS)) expect(screenInSeatView(seat, 0, MEETING_SCREENS, (n) => n === s.n)?.n).toBe(s.n);
    }
  });
});

describe("the full view's faces shot", () => {
  it("puts the disc of the person across low in the frame, under the overlay", () => {
    const vfov = (42 * Math.PI) / 180;
    for (let id = 0; id < SEAT_COUNT; id++) {
      const shot = facesShot(id, vfov);
      const t = tableShot(id);
      expect(shot.pos).toEqual(t.pos);
      // The disc across, in the shot's frame: its angle under the view's axis.
      const across = MEETING_SEATS[(id + SEAT_COUNT / 2) % SEAT_COUNT];
      const discY = SEATED_DISC_TOP - DISC_SIZE / 2;
      const d = Math.hypot(across.x - shot.pos[0], across.z - shot.pos[2]);
      const axis = Math.atan2(shot.look[1] - shot.pos[1], Math.hypot(shot.look[0] - shot.pos[0], shot.look[2] - shot.pos[2]));
      const disc = Math.atan2(discY - shot.pos[1], d);
      const ndc = Math.tan(axis - disc) / Math.tan(vfov / 2);
      expect(ndc).toBeCloseTo(FACES_BAND, 2);
    }
  });
});

describe("theater per screen", () => {
  it("frames each hall screen straight on, whole, with the shared framing", () => {
    const vfov = (42 * Math.PI) / 180;
    for (const s of MEETING_SCREENS) {
      expect(screenShot(s, vfov, 16 / 10)).toEqual(theaterShot(s, vfov, 16 / 10, 1.1));
      const shot = screenShot(s, vfov, 16 / 10);
      const d = Math.hypot(shot.pos[0] - s.x, shot.pos[2] - s.z);
      expect((s.height / 2) * 1.1).toBeLessThanOrEqual(Math.tan(vfov / 2) * d + 1e-9);
      expect((s.width / 2) * 1.1).toBeLessThanOrEqual(Math.tan(vfov / 2) * (16 / 10) * d + 1e-9);
    }
  });
});
