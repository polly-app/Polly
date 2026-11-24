import { describe, expect, it } from "vitest";
import { clearHeight } from "../dimensions";
import { growRect, rectContains, rectsOverlap } from "../geom";
import { layoutFor } from "../layouts";
import {
  AGENT_SEAT,
  COFFEE_ZONE,
  DISC,
  DISC_TOP_SEATED,
  CLEAR_TOP,
  discCoverage,
  discCoversScreen,
  HUDDLE_ZONE,
  hallDoorway,
  MEETING_CEILING,
  MEETING_HALL,
  MEETING_SCREENS,
  MEETING_SEATS,
  MEETING_SIGN,
  meetingLayout,
  MIN_HALL_DOORWAY,
  S1_SIZE,
  screenFront,
  screenTop,
  SCREEN_BOTTOM_MIN,
  SEATED_HEAD_TOP,
  seatAcross,
  screensInView,
  SLAT_SCREEN_H,
} from "../meetingFloor";
import { selectDecor } from "../decorLayout";
import { DECOR_SPECS } from "../modelKit";
import { isSpecialLevel, MEETING_LEVEL } from "../specialFloors";
import { PARTITION_HEIGHT, specialLayout, validateSpecialLayout } from "../specialLayout";

// The Meeting floor (HQ level 28): a fixed, pure layout. Requirements 2 and 3 of meeting-floor.

const layout = meetingLayout();
const people = MEETING_SEATS.filter((s) => !s.agent);

describe("the Meeting floor layout", () => {
  it("is level 28's special layout and passes the special floors' validator", () => {
    expect(isSpecialLevel(MEETING_LEVEL)).toBe(true);
    expect(specialLayout(MEETING_LEVEL)).toEqual(layout);
    expect(layoutFor(MEETING_LEVEL, 1)).toEqual(layoutFor(MEETING_LEVEL, 99));
    expect(validateSpecialLayout(layout)).toEqual([]);
    expect(layout.desks).toEqual([]);
  });

  it("has 12 seats round the table, one of them the agent's head seat facing Screen 1", () => {
    expect(layout.meetingSeats).toHaveLength(12);
    expect(layout.meetingSeats!.map((s) => s.id)).toEqual([...Array(12).keys()]);
    const agents = layout.meetingSeats!.filter((s) => s.agent);
    expect(agents.map((s) => s.id)).toEqual([AGENT_SEAT]);
    const s1 = MEETING_SCREENS.find((s) => s.n === 1)!;
    const head = agents[0];
    // Facing S1 across the table: on the S4 side, S1 within 15 degrees of its facing.
    expect(head.z).toBeGreaterThan(MEETING_SEATS.reduce((a, s) => a + s.z, 0) / 12);
    const off = Math.atan2(s1.x - head.x, s1.z - head.z) - head.yaw;
    expect(Math.cos(off)).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
    expect(layout.furniture.filter((f) => f.type === "roundTable")).toHaveLength(1);
    expect(layout.furniture.filter((f) => f.type === "meetingChair")).toHaveLength(12);
  });

  it("keeps the coffee point inside the hall and the huddle corner outside it", () => {
    expect(rectContains(MEETING_HALL, COFFEE_ZONE.x0, COFFEE_ZONE.z0) && rectContains(MEETING_HALL, COFFEE_ZONE.x1, COFFEE_ZONE.z1)).toBe(true);
    expect(rectsOverlap(MEETING_HALL, HUDDLE_ZONE)).toBe(false);
    expect(layout.meetingHall).toEqual(MEETING_HALL);
    // Every seat is in the hall, under the slat ceiling.
    for (const s of MEETING_SEATS) {
      expect(rectContains(MEETING_HALL, s.x, s.z)).toBe(true);
      expect(rectContains(MEETING_CEILING, s.x, s.z)).toBe(true);
    }
  });

  it("splits the hall from the foyer with slat screens as tall as the partitions, with a doorway", () => {
    expect(SLAT_SCREEN_H).toBe(PARTITION_HEIGHT);
    expect(hallDoorway(layout)).toBeGreaterThanOrEqual(MIN_HALL_DOORWAY);
    expect((layout.features ?? []).filter((f) => f.finish === "slats").length).toBeGreaterThanOrEqual(4);
    // The sign faces the lift, on the foyer side of the hall's back wall.
    expect(MEETING_SIGN.z).toBeLessThan(MEETING_HALL.z0);
  });
});

describe("the four screens", () => {
  it("are S1 to S4 with their ids, inside the hall, 16:9 video walls topped out just under the ceiling", () => {
    expect(MEETING_SCREENS.map((s) => s.id)).toEqual(["L28-M1", "L28-M2", "L28-M3", "L28-M4"]);
    expect(layout.meetingScreens).toEqual(MEETING_SCREENS);
    for (const s of MEETING_SCREENS) {
      expect(rectContains(growRect(MEETING_HALL, 0.2), s.x, s.z)).toBe(true);
      expect(s.y - s.height / 2).toBeGreaterThanOrEqual(SCREEN_BOTTOM_MIN - 1e-9);
      expect(s.y + s.height / 2).toBeCloseTo(screenTop(), 9);
      expect(s.y + s.height / 2).toBeLessThan(clearHeight(MEETING_LEVEL));
      expect(s.width / s.height).toBeCloseTo(16 / 9, 6);
      expect(s.width).toBeGreaterThanOrEqual(3.2);
    }
    expect(DISC_TOP_SEATED).toBeCloseTo(SEATED_HEAD_TOP + DISC.gap + DISC.diameter, 9);
  });

  it("makes S1 the biggest: about 4.1 m wide, its bottom near 1.2 m", () => {
    const [s1, ...rest] = MEETING_SCREENS;
    for (const s of rest) expect(s1.width).toBeGreaterThan(s.width);
    expect(s1.width).toBe(S1_SIZE.width);
    expect(s1.width).toBeGreaterThanOrEqual(4.0);
    expect(s1.width).toBeLessThanOrEqual(4.2);
    expect(s1.y - s1.height / 2).toBeGreaterThanOrEqual(1.0);
    expect(s1.y - s1.height / 2).toBeLessThanOrEqual(1.25);
    // The plan's 4.8 x 2.7 m does not fit under this storey's ceiling.
    expect(clearHeight(MEETING_LEVEL)).toBeLessThan(1.0 + 2.7);
  });

  it("keeps the floor in front of every screen clear of anything that reaches its picture", () => {
    for (const s of MEETING_SCREENS) {
      const front = screenFront(s);
      const bottom = s.y - s.height / 2;
      for (const p of layout.furniture) if (p.footprint && rectsOverlap(p.footprint, front)) expect(p.height, `${p.type} in front of ${s.id}`).toBeLessThan(bottom);
      // Props on what stands there (books, a vase on S4's credenza) stay under the picture too.
      for (const d of selectDecor(layout).props) {
        if (!rectContains(front, d.x, d.z)) continue;
        expect(d.y + (DECOR_SPECS[d.name].size?.h ?? 0.5), `${d.name} in front of ${s.id}`).toBeLessThan(bottom);
      }
      // No wall in front: the bezel's wall is behind the picture.
      for (const f of layout.features ?? []) if (f.finish !== "display") expect(rectsOverlap(f.rect, growRect(front, -0.05)), `wall in front of ${s.id}`).toBe(false);
    }
  });

  it("puts S2 and S3 face to face on the side walls and S4 opposite S1", () => {
    const [s1, s2, s3, s4] = MEETING_SCREENS;
    expect(Math.cos(s2.yaw - s3.yaw)).toBeCloseTo(-1, 9);
    expect(s2.z).toBeCloseTo(s3.z, 9);
    expect(Math.cos(s1.yaw - s4.yaw)).toBeCloseTo(-1, 9);
  });

  it("leaves at least two screens within 70 degrees of every seat's facing", () => {
    for (const seat of MEETING_SEATS) expect(screensInView(seat, MEETING_SCREENS).length, `seat ${seat.id}`).toBeGreaterThanOrEqual(2);
  });

  it("keeps each screen's top third clear of the disc of the seat across, seen from every person's seat", () => {
    for (const seat of people) {
      const across = seatAcross(seat);
      for (const screen of MEETING_SCREENS) {
        const top = screen.y + screen.height / 2;
        expect(discCoversScreen(seat, across, screen, top - screen.height * CLEAR_TOP, top, 81, 21), `seat ${seat.id} to ${screen.id}`).toBe(false);
        // Of the top half, that disc covers a sliver at most.
        expect(discCoverage(seat, across, screen), `seat ${seat.id} to ${screen.id}`).toBeLessThan(0.06);
      }
    }
    // The check does catch a disc in the way: a screen straight behind the seat across.
    const seat = MEETING_SEATS[3];
    const across = seatAcross(seat);
    const behind = { ...MEETING_SCREENS[1], x: across.x + (across.x - seat.x) * 0.5, z: across.z + (across.z - seat.z) * 0.5, y: 2.0, height: 1 };
    expect(discCoversScreen(seat, across, behind, 1.5, 2.5)).toBe(true);
  });
});
