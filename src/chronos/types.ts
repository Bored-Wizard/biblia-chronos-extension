// The shape of Biblia Chronos' data, from its schema (src/lib/data/schema.ts
// in jamers99/biblia-chronos, MIT), as plain types: the data is validated
// there, before it's bundled here.
//
// Years are astronomical (ISO 8601), as upstream: 0 is 1 BC, -1573 is 1574 BC.

export interface DateEstimate {
  earliest?: number;
  latest?: number;
  /** "c. 1574 BC" */
  display?: string;
}

/** One verse, or a run in one chapter: book number (1 = Genesis) * 1e6 + chapter * 1e3 + verse. */
export type VerseKey = number;
export type CompactRef = VerseKey | [VerseKey, VerseKey];

export interface ScriptureRef {
  /** Book id, e.g. "gen". */
  book: string;
  chapter: number;
  verse: number;
  verseEnd?: number;
}

interface Base {
  id: string;
  name: string;
  /** A key into the sources; "theographic" when absent. */
  source?: string;
  description?: string;
  descriptionSource?: string;
  refs?: CompactRef[];
}

export interface Person extends Base {
  kind: "person";
  displayTitle?: string;
  gender?: "male" | "female" | "unknown";
  birth?: DateEstimate;
  death?: DateEstimate;
}

export interface Place extends Base {
  kind: "place";
  coordinates?: { lat: number; lng: number };
  featureType?: string;
  featureSubType?: string;
  modernName?: string;
  altNames?: string[];
  date?: DateEstimate;
}

export interface Event extends Base {
  kind: "event";
  date?: DateEstimate;
}

export interface PeopleGroup extends Base {
  kind: "peopleGroup";
}

export type Entity = Person | Place | Event | PeopleGroup;
export type EntityKind = Entity["kind"];

export interface Period {
  id: string;
  name: string;
  description?: string;
  lede?: string;
  date: DateEstimate & { earliest: number; latest: number };
}

export interface Kingdom {
  id: string;
  name: string;
  region?: string;
  source: string;
  event: string;
  place?: string;
  fate?: string;
  reigns: { event: string; house: string; note?: string }[];
}

export interface Book {
  /** osis lowercased, e.g. "gen" */
  id: string;
  name: string;
  osis: string;
  /** 1 (Genesis) to 66 (Revelation). */
  order: number;
  chapterCount: number;
}

export interface Source {
  id: string;
  title: string;
  author?: string;
  url?: string;
  license?: string;
}

export type EdgeType =
  | "parent-of"
  | "sibling-of"
  | "half-sibling-of"
  | "partner-of"
  | "member-of"
  | "participated-in"
  | "occurred-at"
  | "died-at"
  | "visited"
  | "part-of"
  | "near"
  | "alias-of";

/** src/data/chronos.json, as scripts/build-data.mjs writes it. */
export interface Dataset {
  source: string;
  books: Omit<Book, "order">[];
  sources: Source[];
  periods: Period[];
  kingdoms: Kingdom[];
  people: Omit<Person, "kind">[];
  places: Omit<Place, "kind">[];
  events: Omit<Event, "kind">[];
  groups: Omit<PeopleGroup, "kind">[];
  edgeTypes: EdgeType[];
  /** [from, to, type, …]: record numbers (people, places, events, groups) and an index into edgeTypes. */
  edges: number[];
}
