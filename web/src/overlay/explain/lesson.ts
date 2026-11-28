// A lesson as the page gets it from the backend (`companion.explain.show`), checked again here: the
// page is the trust boundary. The backend's `lesson.py` checks the same shape first.

export type Mode = "3d" | "2d" | "3d+2d";
export type CodeExample = { lang: string; text: string; output: string };
export type Step = { n: number; title: string; say: string; math: string[]; code: CodeExample | null };
export type Lesson = { title: string; mode: Mode; code: string; steps: Step[] };

const text = (v: unknown, limit: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, limit) : "");
const block = (v: unknown, limit: number): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").slice(0, limit) : "");

export const MAX_CODE = 80_000;

export function parseLesson(raw: unknown): Lesson | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = text(r.title, 80);
  const code = block(r.code, MAX_CODE);
  if (!title || !code.trim() || !Array.isArray(r.steps)) return null;
  const mode: Mode = r.mode === "2d" || r.mode === "3d+2d" ? r.mode : "3d";
  const steps: Step[] = [];
  for (const s of r.steps.slice(0, 10)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const say = text(o.say, 320);
    if (!say) continue;
    const c = o.code && typeof o.code === "object" ? (o.code as Record<string, unknown>) : null;
    const codeText = c ? block(c.text, 6000).trimEnd() : "";
    steps.push({
      n: steps.length + 1,
      title: text(o.title, 60),
      say,
      math: Array.isArray(o.math) ? o.math.slice(0, 4).map((m) => block(m, 600).trim()).filter(Boolean) : [],
      code: codeText ? { lang: text(c?.lang, 20) || "text", text: codeText, output: block(c?.output, 2000).trimEnd() } : null,
    });
  }
  return steps.length ? { title, mode, code, steps } : null;
}

/** The words of a line, as a speaker would count them. */
export const words = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

/** Each spoken line takes about 0.4 s a word, at least 2 s and at most 14 s. */
export const stepMs = (say: string): number => Math.min(14000, Math.max(2000, words(say) * 400));

/**
 * The step Polly's voice has reached: after `lead` words of lead-in, step n begins once the words
 * of steps before it have been said (a little early, so the picture is there as she starts it).
 */
export function stepForWords(steps: Pick<Step, "say">[], spoken: number, lead: number): number {
  let said = spoken - lead;
  let n = 1;
  for (let i = 0; i < steps.length - 1; i++) {
    said -= words(steps[i].say);
    if (said >= -2) n = i + 2;
    else break;
  }
  return n;
}
