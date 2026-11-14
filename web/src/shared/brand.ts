// Polly brand palette for code that needs raw values (e.g. Three.js materials).
// CSS should use the --polly-* variables in base.css. Keep in sync with
// apps/macos/Polly/App/Brand.swift.
export const brand = {
  pink: "#f01b79",
  yellow: "#feeb30",
  white: "#ffffff",
  blue: "#4da7e2",
  purple: "#7717ef",
} as const;

// Wordmarks live in web/public/brand and are copied to the bundle root.
// Relative URLs work from both the Vite dev server and polly://app/.
export const wordmark = {
  gradient: "./brand/wordmark-gradient.svg",
  purple: "./brand/wordmark-purple.svg",
  blue: "./brand/wordmark-blue.svg",
} as const;
