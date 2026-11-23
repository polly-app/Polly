import { afterEach, describe, expect, it } from "vitest";
import { floorList, floorNumber, HQ_BUILDING, HQ_BUILDING_ID, setFloorList } from "../building";
import { floorY } from "../dimensions";
import { isOfficeLevel, lowestFreeOffice, officeLevelAt, officeOrdinal, storeyOf } from "../officeLevels";
import { ridePath } from "../ride";
import { levelMark, levelRank, plateFor, PLATES, slabRow } from "../specialFloors";
import { entryLevels, tabletEntries } from "../tabletEntries";

// Floors have no top: office levels go 1 to 25 and then 28 on; past the HQ's 25 office storeys a
// floor is drawn in one of them, round again, and only floors someone sits on are listed.

afterEach(() => setFloorList(HQ_BUILDING_ID, []));

describe("office levels without a top", () => {
  it("skip the HQ's two named floors and count on without end", () => {
    expect([1, 25, 26, 27, 28, 400].map(isOfficeLevel)).toEqual([true, true, false, false, true, true]);
    expect([1, 25, 28, 29].map(officeOrdinal)).toEqual([1, 25, 26, 27]);
    expect([1, 25, 26, 27].map(officeLevelAt)).toEqual([1, 25, 28, 29]);
    expect(lowestFreeOffice(new Set(Array.from({ length: 25 }, (_, i) => i + 1)))).toBe(28);
    expect(lowestFreeOffice(new Set([1, 3]), 2)).toBe(2);
  });

  it("draws a floor past the storeys in one of them, round again from the first", () => {
    expect([1, 25, 26, 50, 51].map((o) => storeyOf(o, 25))).toEqual([1, 25, 1, 25, 1]);
    // Level 28 is the 26th office floor: drawn in storey 1, on the office plate, at floor 1's height.
    expect(slabRow(28)).toBe(slabRow(1));
    expect(floorY(28, 0)).toBeCloseTo(floorY(1, 0), 9);
    expect(plateFor(28)).toBe(PLATES[0]);
    // The named floors keep their own tiers.
    expect(slabRow(26)).toBe(26);
    expect(slabRow(27)).toBe(38);
  });

  it("puts floors past 27 below the named floors in the lift, and rides through them in that order", () => {
    expect(levelRank(28)).toBeGreaterThan(levelRank(25));
    expect(levelRank(28)).toBeLessThan(levelRank(26));
    const list = entryLevels([1, 3, 28], true, 0);
    expect(list).toEqual([27, 26, 28, 3, 1, 0]);
    expect(ridePath(list, 0, 27, levelRank)).toEqual([1, 3, 28, 26, 27]);
    expect(ridePath(list, 27, 3, levelRank)).toEqual([26, 28, 3]);
  });

  it("lists only the floors that exist, numbered by their place, without gaps", () => {
    const entries = tabletEntries([1, 4, 28], [], 0, String, false);
    expect(entries.map((e) => e.level)).toEqual([27, 28, 4, 1, 0]);
    expect(entries.map((e) => e.key)).toEqual(["P", "3", "2", "1", "0"]);
    expect(entries[1].name).toBe("Floor 3, 28");
    setFloorList(HQ_BUILDING_ID, [1, 4, 28]);
    expect(floorList(HQ_BUILDING)).toEqual([1, 4, 28]);
    expect([1, 4, 28].map((l) => floorNumber(l, HQ_BUILDING))).toEqual([1, 2, 3]);
    expect(levelMark(28)).toBe("3");
    expect(levelMark(27)).toBe("CEO");
  });
});
