// What every studio wall screen shares: the size the UI Studio's Designs screen is laid out at, the
// colours the wall hands its screens, and how a screen names who makes a piece. The screens
// themselves are DesignWallScreen.tsx and MediaWallScreen.tsx.

/** Who makes an item and where they sit ("Theo, floor 2"). */
export type WhoOf = (agentId: string) => string;

export const SCREEN_W = 1024;
export const SCREEN_H = 576;

export type ScreenColours = { background: string; panel: string; text: string; muted: string; accent: string; good: string; warn: string };
