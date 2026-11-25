// Tags in a team chat: "@Theo" for a teammate, "@You" for the user, "@Chief" for the Chief of Staff,
// "@everyone" for the whole team. The same rules as the backend's (teams/service.py, `mentions`).
// Pure: no React or DOM.

import type { TeamPerson } from "./types";
import { USER } from "./types";

const TAG = /(^|[^\w@])@([A-Za-z][A-Za-z0-9_-]*)/g;
const USER_WORDS = new Set(["you", "user", "boss"]);
const ALL_WORDS = new Set(["everyone", "all", "team"]);

/** The id a tag word stands for: a teammate's id, USER, "chief", "everyone", or null. */
export function tagTarget(word: string, people: readonly Pick<TeamPerson, "id" | "name">[]): string | null {
  const w = word.toLowerCase().replace(/(?:'s|s')$/, "");
  const person = people.find((p) => p.name.toLowerCase() === w);
  if (person) return person.id;
  if (USER_WORDS.has(w)) return USER;
  if (ALL_WORDS.has(w)) return "everyone";
  if (w === "chief") return "chief";
  return null;
}

/** The text with each known tag turned into a link the chat draws as a chip: `[@Theo](#mention-id)`. */
export function withMentionLinks(text: string, people: readonly Pick<TeamPerson, "id" | "name">[]): string {
  // Tags inside code stay as they are.
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(TAG, (whole, before: string, word: string) => {
            const target = tagTarget(word, people);
            return target ? `${before}[@${word}](#mention-${target})` : whole;
          }),
    )
    .join("");
}

/** The id in a chip link's address, or null for any other link. */
export const mentionOf = (href: string | undefined): string | null => (href?.startsWith("#mention-") ? href.slice("#mention-".length) : null);

/** The tag being typed just before the caret ("@th"), or null. */
export function typingTag(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([A-Za-z0-9_-]*)$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

export type TagChoice = { id: string; name: string; hint: string };

/** What the picker offers for a typed tag: teammates whose name starts with it, then You. */
export function tagChoices(people: readonly TeamPerson[], query: string): TagChoice[] {
  const q = query.toLowerCase();
  const choices: TagChoice[] = [
    ...people.map((p) => ({ id: p.id, name: p.name, hint: p.role === "lead" ? `Lead · ${p.title}` : p.title })),
    { id: "everyone", name: "everyone", hint: "The whole team" },
  ];
  return choices.filter((c) => c.name.toLowerCase().startsWith(q)).slice(0, 8);
}

/** The text with the tag being typed replaced by the chosen one, and where the caret goes. */
export function insertTag(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const inserted = `@${name} `;
  const next = text.slice(0, start) + inserted + text.slice(caret).replace(/^\s+/, "");
  return { text: next, caret: start + inserted.length };
}
