// Search across people, places, events, groups, and eras: the index and the
// ranking. Ported from Biblia Chronos (src/lib/search.ts,
// jamers99/biblia-chronos, MIT).

export type SearchKind =
  "person" | "place" | "event" | "peopleGroup" | "period";

export type SearchEntry = {
  id: string;
  kind: SearchKind;
  name: string;
  hint: string; // what tells it apart in a list: its dates, or what kind of place
  also?: string[]; // other names it goes by
  weight: number; // how much Scripture says about it; busier records rank first
};

// Case- and accent-insensitive.
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

export type Prepared = { entry: SearchEntry; name: string; also: string[] };
export const prepare = (entries: SearchEntry[]): Prepared[] =>
  entries.map((entry) => ({
    entry,
    name: fold(entry.name),
    also: (entry.also ?? []).map(fold),
  }));

// How well a name matches: the whole name, its start, the start of a word in
// it, or anywhere in it (lower is better).
function score(name: string, q: string): number {
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  for (let i = name.indexOf(q); i > 0; i = name.indexOf(q, i + 1)) {
    if (!/[a-z0-9]/.test(name[i - 1]!)) return 2;
  }
  return name.includes(q) ? 3 : Infinity;
}

// The best matches for a query: by how well they match (a record's own name
// beats one it also goes by), then by weight.
export function search(
  index: Prepared[],
  query: string,
  limit = 8
): SearchEntry[] {
  const q = fold(query);
  if (!q) return [];
  const hits: { entry: SearchEntry; score: number }[] = [];
  for (const p of index) {
    const s = Math.min(
      score(p.name, q),
      ...p.also.map((a) => score(a, q) + 0.5)
    );
    if (s < Infinity) hits.push({ entry: p.entry, score: s });
  }
  return hits
    .sort(
      (a, b) =>
        a.score - b.score ||
        b.entry.weight - a.entry.weight ||
        a.entry.name.length - b.entry.name.length
    )
    .slice(0, limit)
    .map((h) => h.entry);
}
