// The title screen's camera, aimed once per frame after the player has moved (the explorer calls
// it at the end of its frame, so a tracking shot never lags the body by a frame). Before the
// character exists the cinematic aims it itself.

export const introAim: { run: ((rawDt: number) => void) | null } = { run: null };
