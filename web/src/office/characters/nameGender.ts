// Whether a first name reads as a woman's or a man's, so an agent's character matches its name.
// Known names first (the ones Polly gives out, and common ones), then the usual endings. A guess,
// not a fact: the user can always pick another look on the agent's profile.

import type { Gender } from "./catalog";

const FEMININE = new Set(
  `ada alice amara amy ana anya ava bella cleo clara daisy elena elin ella emma eva freya grace
  hana hannah iris isla ivy jade june juno kate lark lena lila lily luna mae maren maya mia mila
  mira nia noor nora nova olivia pia priya rhea rosa ruby sara sarah sofia sophie suki tess una
  vera wren zara zoe`.split(/\s+/),
);

const MASCULINE = new Set(
  `adam alex arlo ben bodhi cyrus dario david elan elio ezra felix finn hugo ivan jonas jude kai
  kofi leo liam luca marco max milo nico noah omar oscar rafa remy sam sol theo tom zane`.split(/\s+/),
);

/** "f", "m", or null when the name gives no hint. Only the first word counts. */
export function nameGender(name: string | undefined): Gender | null {
  const first = (name ?? "").trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  if (!first) return null;
  if (FEMININE.has(first)) return "f";
  if (MASCULINE.has(first)) return "m";
  if (/(a|ah|ie|elle|ette|ine|lyn|een)$/.test(first)) return "f";
  return "m";
}
