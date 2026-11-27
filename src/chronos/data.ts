// The bundled Biblia Chronos data, indexed: records by id, the graph of links
// between them, the timeline's items and kingdoms track, search, and an index
// from verses back to who and what they mention (for the reader's selection).
// Plays the part of Biblia Chronos' own loader (src/lib/data/load.ts).

import type {
  Book,
  Dataset,
  EdgeType,
  Entity,
  EntityKind,
  Event,
  Period,
  Person,
  PeopleGroup,
  Place,
  ScriptureRef,
  Source,
  VerseKey,
} from "./types";
import { personSpan } from "./chronology";
import { formatEstimate, formatSpan, label, type T } from "./format";
import { kingdomTrack, type KingdomTrack } from "./kingdoms";
import {
  countVerses,
  eachVerse,
  expandRefs,
  usfm,
  verseKey,
} from "./scripture";
import { prepare, type Prepared, type SearchEntry } from "./search";
import {
  timelineItems,
  timelinePeriods,
  type TimelineItem,
  type TimelinePeriod,
} from "./timeline";

type Link = { id: string; type: EdgeType };

/** The order kinds are listed in wherever records of every kind are mixed. */
export const KIND_ORDER: readonly EntityKind[] = [
  "person",
  "event",
  "place",
  "peopleGroup",
];

export class Chronos {
  /** Where the bundled data comes from: the Biblia Chronos commit it was built from. */
  readonly source: string;
  readonly books: Book[];
  readonly sources: Map<string, Source>;
  readonly periods: Period[];
  readonly people: Person[];
  readonly places: Place[];
  readonly events: Event[];
  readonly groups: PeopleGroup[];
  readonly track: KingdomTrack;
  readonly items: TimelineItem[];
  readonly itemById: Map<string, TimelineItem>;
  readonly timelinePeriods: TimelinePeriod[];

  private readonly records: Entity[];
  private readonly byId = new Map<string, Entity>();
  private readonly out = new Map<string, Link[]>();
  private readonly inc = new Map<string, Link[]>();
  private readonly byVerse = new Map<VerseKey, number[]>();
  private readonly bookByUsfm: Map<string, Book>;
  private searchIndex?: { language: string; entries: Prepared[] };

  constructor(data: Dataset) {
    this.source = data.source;
    this.books = data.books.map((b, i) => ({ ...b, order: i + 1 }));
    this.bookByUsfm = new Map(this.books.map((b) => [usfm(b), b]));
    this.sources = new Map(data.sources.map((s) => [s.id, s]));
    this.periods = data.periods;
    this.people = data.people.map((p) => ({ ...p, kind: "person" }));
    this.places = data.places.map((p) => ({ ...p, kind: "place" }));
    this.events = data.events.map((e) => ({ ...e, kind: "event" }));
    this.groups = data.groups.map((g) => ({ ...g, kind: "peopleGroup" }));
    this.records = [
      ...this.people,
      ...this.places,
      ...this.events,
      ...this.groups,
    ];

    this.records.forEach((record, n) => {
      this.byId.set(record.id, record);
      for (const key of eachVerse(record.refs)) {
        const list = this.byVerse.get(key);
        if (list) list.push(n);
        else this.byVerse.set(key, [n]);
      }
    });

    for (let i = 0; i + 2 < data.edges.length; i += 3) {
      const from = this.records[data.edges[i]!];
      const to = this.records[data.edges[i + 1]!];
      const type = data.edgeTypes[data.edges[i + 2]!];
      if (!from || !to || !type) continue;
      push(this.out, from.id, { id: to.id, type });
      push(this.inc, to.id, { id: from.id, type });
    }

    this.track = kingdomTrack(
      data.kingdoms,
      this.events,
      (id) => this.incoming(id, "participated-in")[0]
    );
    this.timelinePeriods = timelinePeriods(this.periods);
    // What a selection lights up: a person's family and events, an event's people.
    this.items = timelineItems(
      this.people,
      this.events,
      this.periods,
      (id) => this.eventsOf(id),
      (record) => countVerses(record.refs),
      (id) => [
        ...this.incoming(id, "parent-of"),
        ...this.outgoing(id, "parent-of"),
        ...this.either(id, "partner-of"),
        ...this.outgoing(id, "participated-in"),
        ...this.incoming(id, "participated-in"),
      ]
    );
    this.itemById = new Map(this.items.map((i) => [i.id, i]));
  }

  // --- Records and links ------------------------------------------------------

  /** One record by id, of any kind. */
  record(id: string): Entity | undefined {
    return this.byId.get(id);
  }

  /** Ids of one kind, as records, dropping any that don't resolve. */
  resolve<K extends EntityKind>(
    ids: (string | undefined)[],
    kind: K
  ): Extract<Entity, { kind: K }>[] {
    return ids
      .map((id) => (id === undefined ? undefined : this.byId.get(id)))
      .filter((e): e is Extract<Entity, { kind: K }> => e?.kind === kind);
  }

  /** Where `id`'s links of a type go. */
  outgoing(id: string, type: EdgeType): string[] {
    return (this.out.get(id) ?? [])
      .filter((l) => l.type === type)
      .map((l) => l.id);
  }

  /** Where `id`'s links of a type come from. */
  incoming(id: string, type: EdgeType): string[] {
    return (this.inc.get(id) ?? [])
      .filter((l) => l.type === type)
      .map((l) => l.id);
  }

  /** Both ways, for the symmetric types (sibling-of, partner-of, …). */
  either(id: string, type: EdgeType): string[] {
    return [
      ...new Set([...this.outgoing(id, type), ...this.incoming(id, type)]),
    ];
  }

  /** The events a person took part in. */
  eventsOf(personId: string): Event[] {
    return this.resolve(this.outgoing(personId, "participated-in"), "event");
  }

  /** A record's scripture refs, per run of verses. */
  refsOf(record: Entity): ScriptureRef[] {
    return expandRefs(record.refs, this.books);
  }

  /** How many verses mention a record. */
  weight(record: Entity): number {
    return countVerses(record.refs);
  }

  // --- The reader -------------------------------------------------------------

  /** The book Seed Bible calls by a USFM id ("JHN"). */
  bookOf(usfmId: string): Book | undefined {
    return this.bookByUsfm.get(usfmId);
  }

  /** A verse the reader names, as a key, or undefined for a book we don't have. */
  keyOf(usfmId: string, chapter: number, verse: number): VerseKey | undefined {
    const book = this.bookOf(usfmId);
    return book ? verseKey(book.order, chapter, verse) : undefined;
  }

  /** Everything these verses mention: people, events, places, then groups, busiest first. */
  mentionedIn(keys: Iterable<VerseKey>): Entity[] {
    const found = new Set<number>();
    for (const key of keys) {
      for (const n of this.byVerse.get(key) ?? []) found.add(n);
    }
    return [...found]
      .map((n) => this.records[n]!)
      .sort(
        (a, b) =>
          KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
          this.weight(b) - this.weight(a)
      );
  }

  // --- Search -----------------------------------------------------------------

  /**
   * The search index, built the first time it's needed in each language
   * (its hints, like dates, are written in it).
   */
  search(t: T, language = ""): Prepared[] {
    if (this.searchIndex?.language !== language) {
      this.searchIndex = {
        language,
        entries: prepare(this.searchEntries(t)),
      };
    }
    return this.searchIndex.entries;
  }

  private searchEntries(t: T): SearchEntry[] {
    const also = (names: (string | undefined)[], name: string) => {
      const rest = [...new Set(names)].filter(
        (n): n is string => !!n && n !== name
      );
      return rest.length ? { also: rest } : {};
    };
    return [
      // Eras first: they're few, and the way into the story.
      ...this.periods.map((p) => ({
        id: p.id,
        kind: "period" as const,
        name: p.name,
        hint: formatEstimate(t, p.date),
        weight: 1e6,
      })),
      ...this.people.map((p) => {
        const span = personSpan(p, this.eventsOf(p.id));
        return {
          id: p.id,
          kind: "person" as const,
          name: label(p),
          hint: span ? formatSpan(t, span.start, span.end) : "",
          ...also([p.name], label(p)),
          weight: this.weight(p),
        };
      }),
      ...this.places.map((p) => ({
        id: p.id,
        kind: "place" as const,
        name: p.name,
        hint: [
          p.featureSubType ?? p.featureType,
          p.modernName && t("today", { name: p.modernName }),
        ]
          .filter(Boolean)
          .join(" · "),
        ...also([...(p.altNames ?? []), p.modernName], p.name),
        weight: this.weight(p),
      })),
      ...this.events.map((e) => ({
        id: e.id,
        kind: "event" as const,
        name: e.name,
        hint: e.date ? formatEstimate(t, e.date) : "",
        weight: this.weight(e),
      })),
      ...this.groups.map((g) => ({
        id: g.id,
        kind: "peopleGroup" as const,
        name: g.name,
        hint: "",
        weight: this.weight(g),
      })),
    ];
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

let loading: Promise<Chronos> | undefined;

/**
 * The bundled data, indexed once. It's bundled as text and parsed here, on
 * first use, so the frames that never show it (the extension's background
 * frame) don't pay for it: the bundle is one module, so even a dynamic
 * import of it would be evaluated up front.
 */
export function loadChronos(): Promise<Chronos> {
  loading ??= import("../data/chronos.json?raw").then(
    (module) => new Chronos(JSON.parse(module.default) as Dataset)
  );
  return loading;
}
