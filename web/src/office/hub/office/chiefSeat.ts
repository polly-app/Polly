// Where things of this stage sit on the top floor (level 27), in HQ-local metres. The numbers
// follow `ceoFurniture()` in interior/specialLayout.ts: the assistant's desk and chair by the
// lift, and the executive desk by the window.

/** The Chief of Staff's chair at the assistant's desk, facing the desk (-x). */
export const CHIEF_SEAT = { x: 4.12, z: -3.3, yaw: -Math.PI / 2, seatY: 0.47 } as const;
/** Where the Chief stands to get the user's attention: clear floor beside the desk. */
export const CHIEF_STAND = { x: 4.3, z: -4.35 } as const;

/** The tablet on the executive desk: on the desktop beside the user's monitor, its screen toward the chair (+z). */
export const DESK_TABLET = { x: 0.62, z: 6.12, y: 0.78, yaw: 0 } as const;
/** How close the player must stand for E to open it. */
export const DESK_TABLET_REACH = 2.4;
