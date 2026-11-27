// The kingdoms and their lines of kings: the united monarchy, then Israel and
// Judah side by side, each king coloured by his ruling house. Ported from
// Biblia Chronos (src/lib/kingdoms.ts, jamers99/biblia-chronos, MIT). Built
// from the hand-authored kingdoms and the "Reign of X" events, for the
// timeline's kingdoms track and the kingdom and reign pages.

import type { Event, Kingdom } from "./types";
import { spanOf } from "./chronology";

export type Reign = {
  id: string; // the reign's event id, so it selects like any timeline item
  king: string; // "Jeroboam II"
  kingId?: string; // the king's person record
  house: string; // "House of Jehu"
  note?: string; // "Rival to Omri for the throne"
  // Colour: 0 is the house of David, other dynasties cycle 1..TONES, and LONE
  // is a king who founded no dynasty (Zimri, Pekah).
  tone: number;
  start: number;
  end: number;
  // 0 for the main line; 1+ for a reign that overlaps it (a co-regency or a
  // rival claimant), drawn as a thin stripe under the main block.
  sub: number;
  // A sub-line reign: the main-line king it overlaps. Without a `note` saying
  // why (a co-regency, a rival), the overlap comes from the dates alone.
  alongside?: string;
  // Main-line reigns only: whether this reign begins or ends a run of its
  // house, where the track leaves a wider gap than between two kings.
  opens: boolean;
  closes: boolean;
};

// A run of consecutive reigns by one house: a dynasty, as far as the track
// shows. `named` is false for a one-king "house" named after him (Zimri,
// Pekah): the block already says who he was.
export type House = {
  name: string;
  tone: number;
  start: number;
  end: number;
  reigns: Reign[];
  named: boolean;
};

export type KingdomRow = {
  id: string;
  event: string; // the kingdom's own span event, selectable from its label
  place?: string; // the place record for its land
  name: string;
  region?: string;
  fate?: string;
  start: number;
  end: number;
  // The row it's drawn in, or "all" for a kingdom that overlaps no other (the
  // united monarchy), drawn across every row so the track forks at the split.
  row: number | "all";
  reigns: Reign[];
  houses: House[];
};

export type KingdomTrack = { rows: number; kingdoms: KingdomRow[] };

export const TONES = 5;
export const LONE = TONES + 1;
const DAVID = "House of David";

// Reigns that overlap by a year or less are a hand-over, not a co-regency:
// upstream dates are whole years, so a king's last year is often his
// successor's first.
const overlaps = (
  a: { start: number; end: number },
  b: { start: number; end: number }
) => Math.min(a.end, b.end) - Math.max(a.start, b.start) > 1;

// `kingOf` names the person who reigned in a reign event, if known.
export function kingdomTrack(
  kingdoms: Kingdom[],
  events: Event[],
  kingOf: (reignId: string) => string | undefined = () => undefined
): KingdomTrack {
  // Each dated event's span, and the king it names ("Reign of Asa" -> "Asa").
  const spans = new Map(
    events.flatMap((e) => {
      const span = spanOf(e.date);
      return span
        ? [[e.id, { ...span, king: e.name.replace(/^Reign of /, "") }] as const]
        : [];
    })
  );

  // A "house" named after its only king is a lone reign, not a dynasty.
  const kingsOf = new Map<string, Set<string>>();
  for (const k of kingdoms) {
    for (const r of k.reigns) {
      kingsOf.set(
        r.house,
        (kingsOf.get(r.house) ?? new Set()).add(spans.get(r.event)?.king ?? "")
      );
    }
  }
  const lone = (house: string) => {
    const kings = kingsOf.get(house);
    return !!kings && kings.size === 1 && kings.has(house);
  };

  // Dynasties take colours in the order they first appear, so neighbours
  // differ and a house keeps its colour across kingdoms (Athaliah, of Ahab's
  // house, on Judah's throne). Lone kings share a neutral tone.
  const tones = new Map<string, number>([[DAVID, 0]]);
  const tone = (house: string) => {
    if (lone(house)) return LONE;
    if (!tones.has(house)) tones.set(house, ((tones.size - 1) % TONES) + 1);
    return tones.get(house)!;
  };

  const rows = kingdoms.flatMap((k): KingdomRow[] => {
    const span = spans.get(k.event);
    if (!span) return [];
    const reigns: Reign[] = k.reigns.flatMap((r) => {
      const s = spans.get(r.event);
      if (!s) return [];
      const { king, start, end } = s;
      const kingId = kingOf(r.event);
      return [
        {
          id: r.event,
          king,
          ...(kingId ? { kingId } : {}),
          house: r.house,
          ...(r.note ? { note: r.note } : {}),
          tone: tone(r.house),
          start,
          end,
          sub: 0,
          opens: false,
          closes: false,
        },
      ];
    });

    // Longest reigns claim the main line; shorter overlapping ones step down.
    const lanes: Reign[][] = [];
    for (const r of [...reigns].sort(
      (a, b) => b.end - b.start - (a.end - a.start)
    )) {
      let lane = lanes.findIndex((l) => !l.some((o) => overlaps(o, r)));
      if (lane === -1) lane = lanes.push([]) - 1;
      lanes[lane]!.push(r);
      r.sub = lane;
    }

    for (const r of reigns.filter((r) => r.sub)) {
      const overlap = (o: Reign) =>
        Math.min(o.end, r.end) - Math.max(o.start, r.start);
      const main = reigns
        .filter((o) => !o.sub && overlaps(o, r))
        .sort((a, b) => overlap(b) - overlap(a))[0];
      if (main) r.alongside = main.king;
    }

    const houses: House[] = [];
    for (const r of reigns) {
      const last = houses[houses.length - 1];
      if (last?.name === r.house) {
        last.end = Math.max(last.end, r.end);
        last.reigns.push(r);
      } else {
        houses.push({
          name: r.house,
          tone: r.tone,
          start: r.start,
          end: r.end,
          reigns: [r],
          named: r.tone !== LONE,
        });
      }
    }
    const main = reigns.filter((r) => !r.sub);
    main.forEach((r, i) => {
      r.opens = main[i - 1]?.house !== r.house;
      r.closes = main[i + 1]?.house !== r.house;
    });

    return [
      {
        id: k.id,
        event: k.event,
        ...(k.place ? { place: k.place } : {}),
        name: k.name,
        ...(k.region ? { region: k.region } : {}),
        ...(k.fate ? { fate: k.fate } : {}),
        start: span.start,
        end: span.end,
        row: 0,
        reigns,
        houses,
      },
    ];
  });

  // Kingdoms that overlap in time get rows of their own, in file order; one
  // that overlaps none spans them all.
  let count = 0;
  for (const k of rows) {
    const rivals = rows.filter((o) => o !== k && overlaps(o, k));
    k.row = rivals.length ? count++ : "all";
  }
  return { rows: Math.max(1, count), kingdoms: rows };
}

// A kingdom's dynasties, each once, in the order they first reigned: the key on
// its page and the count of royal houses. Lone kings aren't dynasties.
export const dynasties = (k: KingdomRow): House[] =>
  k.houses.filter(
    (h, i) => h.named && k.houses.findIndex((o) => o.name === h.name) === i
  );

// Where a reign sits in its kingdom's line: the kingdom, and the kings either
// side of it in order of succession.
export function reignContext(track: KingdomTrack, reignId: string) {
  for (const kingdom of track.kingdoms) {
    const i = kingdom.reigns.findIndex((r) => r.id === reignId);
    if (i !== -1) {
      return {
        kingdom,
        reign: kingdom.reigns[i]!,
        before: kingdom.reigns[i - 1],
        after: kingdom.reigns[i + 1],
      };
    }
  }
  return undefined;
}

// --- Labels -------------------------------------------------------------------

export type TrackLabel = {
  text: string;
  start: number;
  end: number;
  width: number;
};

// Place a row of labels left to right, each at the start of its range in
// pixels but sticking to the left edge while the range runs off-screen, and
// never overlapping the one before. A label that no longer fits in its range
// is dropped. Returns each kept label's x.
export function placeLabels<T extends TrackLabel>(
  labels: T[],
  edge = 6,
  gap = 12
): (T & { x: number })[] {
  const out: (T & { x: number })[] = [];
  let next = -Infinity;
  for (const l of labels) {
    const x = Math.max(l.start + 4, edge, next);
    if (x + l.width > l.end - 4) continue;
    out.push({ ...l, x });
    next = x + l.width + gap;
  }
  return out;
}
