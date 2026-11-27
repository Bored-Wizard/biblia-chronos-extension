import { describe, expect, it } from "vitest";
import raw from "../data/chronos.json";
import { Chronos } from "./data";
import { personSpan, periodsOverlapping } from "./chronology";
import { linkCitations } from "./citations";
import { formatSpan, formatYear, summarize, type T } from "./format";
import { citeRefs } from "./scripture";
import { search } from "./search";
import { packLanes } from "./timeline";
import type { Dataset, Person, Period } from "./types";

// A stand-in for the extension's translations: "{{x}}" filled in, and the
// year formats the app uses.
const FORMATS: Record<string, string> = {
  "year-bc": "{{year}} BC",
  "year-ad": "AD {{year}}",
  "span-bc": "{{start}}–{{end}} BC",
  "span-ad": "AD {{start}}–{{end}}",
  span: "{{start}} – {{end}}",
  today: "today {{name}}",
};
const t: T = (key, options = {}) =>
  (FORMATS[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(options[name])
  );

const chronos = new Chronos(raw as unknown as Dataset);

describe("dates", () => {
  it("formats astronomical years as BC and AD", () => {
    expect(formatYear(t, -1995)).toBe("1996 BC");
    expect(formatYear(t, 0)).toBe("1 BC");
    expect(formatYear(t, 30)).toBe("AD 30");
    expect(formatSpan(t, -1995, -1820)).toBe("1996–1821 BC");
    expect(formatSpan(t, 30, 96)).toBe("AD 30–96");
    expect(formatSpan(t, -3, 30)).toBe("4 BC – AD 30");
  });

  it("places a person by their dated events when their lifespan is unknown", () => {
    const person = { id: "x", kind: "person", name: "X" } as Person;
    const event = (year: number) => ({
      id: `e${year}`,
      kind: "event" as const,
      name: "",
      date: { earliest: year, latest: year },
    });
    // A late appearance doesn't stretch the life across centuries.
    expect(personSpan(person, [event(-870), event(-860), event(30)])).toEqual({
      start: -870,
      end: -860,
      lifetime: false,
      marks: [-870, -860],
    });
  });

  it("puts a span touching an era's boundary in one era only", () => {
    const periods = [
      { id: "a", name: "A", date: { earliest: -100, latest: 0 } },
      { id: "b", name: "B", date: { earliest: 0, latest: 100 } },
    ] as Period[];
    expect(periodsOverlapping({ start: -50, end: 0 }, periods)).toEqual([
      periods[0],
    ]);
  });

  it("summarizes Easton's without stopping at an abbreviation", () => {
    expect(summarize("Born B.C. 459 in Ur. Later he moved.")).toBe(
      "Born B.C. 459 in Ur."
    );
  });
});

describe("lanes", () => {
  it("packs the heaviest first and hides what doesn't fit", () => {
    const items = [
      { id: "light", x: [0, 50], w: 1 },
      { id: "heavy", x: [10, 60], w: 9 },
      { id: "apart", x: [100, 150], w: 5 },
    ];
    const { placed, hidden } = packLanes(
      items,
      (i) => i.w,
      (i) => i.x as [number, number],
      1
    );
    expect(placed.map((p) => p.item.id)).toEqual(["heavy", "apart"]);
    expect(hidden).toBe(1);
  });
});

describe("the bundled Biblia Chronos data", () => {
  it("has the eras and the kingdoms track", () => {
    expect(chronos.periods.map((p) => p.name)).toContain("Patriarchs");
    expect(chronos.track.kingdoms.map((k) => k.name)).toEqual([
      "United Kingdom",
      "Israel",
      "Judah",
    ]);
    const judah = chronos.track.kingdoms[2]!;
    expect(judah.reigns.find((r) => r.king === "David")).toBeUndefined();
    expect(judah.houses[0]?.name).toBe("House of David");
  });

  it("puts people and events on the timeline, linked to their family and events", () => {
    const abraham = chronos.itemById.get("abraham_58");
    expect(abraham).toMatchObject({ kind: "person", name: "Abraham" });
    expect(abraham?.related).toContain("isaac_616");
    // God has a page, but no lifespan on the timeline.
    expect(chronos.itemById.has("god_1324")).toBe(false);
  });

  it("finds who and what a verse mentions", () => {
    const key = chronos.keyOf("JHN", 3, 1)!;
    const ids = chronos.mentionedIn([key]).map((r) => r.id);
    expect(ids).toContain("nicodemus_2204");
    expect(ids).toContain("jesus-and-nicodemus");
    // People come before events.
    expect(ids.indexOf("nicodemus_2204")).toBeLessThan(
      ids.indexOf("jesus-and-nicodemus")
    );
    expect(chronos.keyOf("XYZ", 1, 1)).toBeUndefined();
  });

  it("cites a record's verses by book, with runs collapsed", () => {
    const nicodemus = chronos.record("nicodemus_2204")!;
    const cited = citeRefs(chronos.refsOf(nicodemus), chronos.books);
    expect(cited.map((c) => c.book.name)).toEqual(["John"]);
    expect(cited[0]!.chapters.flat().map((r) => r.label)).toContain("19:39");
  });

  it("links the citations in Easton's prose, carrying the book forward", () => {
    const [segments] = linkCitations(
      ["Aaron (Ex. 6:20), and later (7:7) and Num. 33:39."],
      chronos.books
    );
    const cites = segments!.filter((s) => s.cite).map((s) => s.cite!);
    expect(cites.map((c) => `${c.book.osis} ${c.chapter}:${c.start}`)).toEqual([
      "Exod 6:20",
      "Exod 7:7",
      "Num 33:39",
    ]);
  });

  it("searches names, busiest first", () => {
    const index = chronos.search(t);
    expect(search(index, "nicodem")[0]?.id).toBe("nicodemus_2204");
    expect(search(index, "jerusalem")[0]).toMatchObject({
      id: "jerusalem_636",
      kind: "place",
    });
    expect(search(index, "patri")[0]).toMatchObject({ kind: "period" });
  });

  it("rebuilds the search index when the language changes", () => {
    const english = chronos.search(t, "en");
    expect(chronos.search(t, "en")).toBe(english);
    const other: typeof t = (key, options) => `[${t(key, options)}]`;
    const hint = (index: ReturnType<typeof chronos.search>) =>
      search(index, "abraham")[0]?.hint;
    expect(hint(chronos.search(other, "xx"))).toMatch(/^\[/);
    expect(hint(chronos.search(t, "en"))).not.toMatch(/^\[/);
  });
});
