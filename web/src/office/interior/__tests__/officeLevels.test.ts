import { afterEach, describe, expect, it } from "vitest";
import { floorList, floorNumber, HQ_BUILDING, HQ_BUILDING_ID, setFloorList } from "../building";
import { floorY } from "../dimensions";
import { isOfficeLevel, lowestFreeOffice, officeLevelAt, officeOrdinal, storeyOf } from "../officeLevels";
import { ridePath } from "../ride";
import { isSpecialLevel, levelBadge, levelMark, levelPlace, levelRank, plateFor, PLATES, slabRow, specialLabel } from "../specialFloors";
import { entryLevels, tabletEntries } from "../tabletEntries";

// Floors have no top: office levels go 1 to 25 and then 29 on (26, 27 and 28 are named floors);
// past the HQ's 25 office storeys a floor is drawn in one of them, round again, and only floors
// someone sits on are listed.

afterEach(() => setFloorList(HQ_BUILDING_ID, []));

describe("office levels without a top", () => {
  it("skip the HQ's three named floors and count on without end", () => {
    expect([1, 25, 26, 27, 28, 29, 400].map(isOfficeLevel)).toEqual([true, true, false, false, false, true, true]);
    expect([1, 25, 29, 30].map(officeOrdinal)).toEqual([1, 25, 26, 27]);
    expect([1, 25, 26, 27].map(officeLevelAt)).toEqual([1, 25, 29, 30]);
    // Ordinals round-trip over every office level.
    for (let o = 1; o <= 80; o++) expect(officeOrdinal(officeLevelAt(o))).toBe(o);
    for (let l = 1; l <= 80; l++) if (isOfficeLevel(l)) expect(officeLevelAt(officeOrdinal(l))).toBe(l);
    expect(lowestFreeOffice(new Set(Array.from({ length: 25 }, (_, i) => i + 1)))).toBe(29);
    expect(lowestFreeOffice(new Set([1, 3]), 2)).toBe(2);
    expect(lowestFreeOffice(new Set([1, 2]), 28)).toBe(29);
  });

  it("draws a floor past the storeys in one of them, round again from the first", () => {
    expect([1, 25, 26, 50, 51].map((o) => storeyOf(o, 25))).toEqual([1, 25, 1, 25, 1]);
    // Level 29 is the 26th office floor: drawn in storey 1, on the office plate, at floor 1's height.
    expect(slabRow(29)).toBe(slabRow(1));
    expect(floorY(29, 0)).toBeCloseTo(floorY(1, 0), 9);
    expect(plateFor(29)).toBe(PLATES[0]);
    // The Meeting floor (28) is drawn in storey 1 too, on the office plate.
    expect(slabRow(28)).toBe(0);
    expect(floorY(28, 0)).toBeCloseTo(floorY(1, 0), 9);
    expect(plateFor(28)).toBe(PLATES[0]);
    // The Game Room (26) is drawn in storey 25, the office plate's top storey; the CEO office keeps its tier.
    expect(slabRow(26)).toBe(24);
    expect(plateFor(26)).toBe(PLATES[0]);
    expect(slabRow(27)).toBe(38);
  });

  it("puts floors past 28 below the named floors in the lift, the Meeting floor lowest of those, and rides through them in that order", () => {
    expect(levelRank(29)).toBeGreaterThan(levelRank(25));
    expect(levelRank(29)).toBeLessThan(levelRank(28));
    expect(levelRank(28)).toBeLessThan(levelRank(26));
    const list = entryLevels([1, 3, 29], true, 0);
    expect(list).toEqual([27, 26, 28, 29, 3, 1, 0]);
    expect(ridePath(list, 0, 27, levelRank)).toEqual([1, 3, 29, 28, 26, 27]);
    expect(ridePath(list, 27, 3, levelRank)).toEqual([26, 28, 29, 3]);
  });

  it("lists only the floors that exist, numbered by their place, without gaps", () => {
    const entries = tabletEntries([1, 4, 29], [], 0, String, false);
    expect(entries.map((e) => e.level)).toEqual([27, 28, 29, 4, 1, 0]);
    expect(entries.map((e) => e.key)).toEqual(["P", "M", "3", "2", "1", "0"]);
    expect(entries[2].name).toBe("Floor 3, 29");
    expect(entries[1].name).toBe("28, key M");
    setFloorList(HQ_BUILDING_ID, [1, 4, 29]);
    expect(floorList(HQ_BUILDING)).toEqual([1, 4, 29]);
    expect([1, 4, 29].map((l) => floorNumber(l, HQ_BUILDING))).toEqual([1, 2, 3]);
    expect(levelMark(29)).toBe("3");
    expect(levelMark(27)).toBe("CEO");
    expect(levelMark(28)).toBe("Meeting");
    expect(levelBadge(28)).toBe("MT");
    expect(levelPlace(28)).toBe("Meeting floor");
    // The Game Room: "Games" on the lift counter, "Game Room" wherever it fits.
    expect(levelMark(26)).toBe("Games");
    expect(levelBadge(26)).toBe("GR");
    expect(levelPlace(26)).toBe("Game Room");
    expect(specialLabel(26)).toBe("Game Room");
    expect(specialLabel(28)).toBe("Meeting floor");
  });

  it("makes 28 a named floor that takes no desks", () => {
    expect(isSpecialLevel(28)).toBe(true);
    expect(isOfficeLevel(28)).toBe(false);
    expect(tabletEntries([1], [], 0, String, false).find((e) => e.level === 28)?.isNew).toBe(false);
  });
});
