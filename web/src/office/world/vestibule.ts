// The glass vestibule at the front of every tower but the HQ, in tower-local metres. Pure numbers:
// the towers draw it (Buildings.tsx) and a department's tower opens its doorway through it
// (interior/building.ts).

/**
 * 6.4 m wide, from 1 m inside the facade to 2.3 m in front of it, 3.4 m high, with a transom
 * across its front glass at 2.23 m. `back` and `front` are measured from the facade.
 */
export const VESTIBULE = { halfWidth: 3.2, back: -1.0, front: 2.3, height: 3.4, transom: 2.3 } as const;
