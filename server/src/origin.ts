// Which pages may talk to the server from a browser: the Mac app (`polly://app`), the site's own
// origin (`PUBLIC_ORIGIN`: browser guests), and localhost in development (the Vite dev server,
// `pnpm dev`).
// This stops other web pages using the server from a visitor's browser. It is not access
// control: the invite code is. Requests with no Origin (curl, wscat, tests) come from no page.

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function originAllowed(origin: string | null, self: string): boolean {
  if (origin === null) return true;
  return origin === "polly://app" || origin === self || LOCAL.test(origin);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
