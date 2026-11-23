// Polly brand palette for code that needs raw values (e.g. Three.js materials).
// CSS should use the --polly-* variables in base.css. Keep in sync with
// apps/macos/Polly/App/Brand.swift.
//
// Sticker + Puffy palette (design-lab/DIRECTION.md): lilac, sky blue, lime, sunny yellow.
// No pink. `purple` is the app accent; `ink` is the text color on light screens.
export const brand = {
  purple: "#5b4bff",
  lilac: "#cfc6ff",
  blue: "#5aa2ff",
  lime: "#d8ff3a",
  yellow: "#ffd23f",
  white: "#ffffff",
  ink: "#1a1446",
  // The companion's notch shape: flat black so it meets the hardware notch.
  notch: "#000000",
} as const;

// Wordmarks live in web/public/brand and are copied to the bundle root.
// Relative URLs work from both the Vite dev server and polly://app/.
export const wordmark = {
  gradient: "./brand/wordmark-gradient.svg",
  purple: "./brand/wordmark-purple.svg",
  blue: "./brand/wordmark-blue.svg",
} as const;
