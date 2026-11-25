import { describe, expect, it, vi } from "vitest";

// deptUi's neighbours load the whole office (the page, the 3D world); small stand-ins are enough.
vi.mock("../../explore/ride/rideController", () => ({ isRiding: () => false }));
vi.mock("../../hub/hubStore", () => ({ hubStore: { get: () => ({ data: { approvals: [] } }) } }));
vi.mock("../../hub/hubUi", () => ({ hubUi: { get: () => ({ open: false }), open: () => undefined, close: () => undefined } }));
vi.mock("../../hub/actions", () => ({ selectedNeed: () => null }));
vi.mock("../departmentStore", () => ({ departmentStore: { get: () => ({ data: { departments: {}, items: {}, jobs: {} } }) } }));

const { deptUi } = await import("../deptUi");

describe("opening the canvas from the wall screen", () => {
  it("goes back to that floor's designs full screen, the team's on a team floor", () => {
    deptUi.openDesignFromScreen("ui", "b2", "launch");
    expect(deptUi.get().design).toMatchObject({ deptId: "ui", itemId: "b2", from: "screen", teamId: "launch" });
    // Another version opened in the editor keeps the way back.
    deptUi.openDesign("ui", "b1");
    expect(deptUi.get().design).toMatchObject({ itemId: "b1", from: "screen", teamId: "launch" });
    deptUi.closeDesign();
    const s = deptUi.get();
    expect(s.design).toBeNull();
    expect(s.fullScreen).toBe("ui");
    expect(s.fullTeam).toBe("launch");
    expect(s.tab).toBe("designs");
    deptUi.closeFullScreen();
  });
});
