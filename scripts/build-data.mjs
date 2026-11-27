// Builds src/data/chronos.json, the data the extension bundles, from Biblia
// Chronos (https://github.com/jamers99/biblia-chronos): its seed data (people,
// places, events, groups, and the links between them, imported from
// Theographic Bible Metadata) with its hand-authored overrides layered on top
// (eras, kingdoms, corrections). The data is CC BY-SA 4.0.
//
//   node scripts/build-data.mjs                  # downloads the pinned commit
//   node scripts/build-data.mjs <path/to/repo>   # reads a local checkout
//
// It keeps the records' shape (see src/chronos/types.ts) but trims it:
// - each record's scripture references become numbers, book * 1_000_000 +
//   chapter * 1_000 + verse (book 1 is Genesis), with a run of consecutive
//   verses in one chapter as [first, last];
// - links become one flat list of numbers, [from, to, type, …], where from and
//   to index the records in order (people, then places, events, groups);
// - fields nothing reads (`kind`, `isProperName`, a link's source) are dropped,
//   and so is a record's `source` when it's the default, "theographic".
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "jamers99/biblia-chronos";
const COMMIT = "4b56b22e2eef60f61dffd34a558d0c7c5617def5";
const REMOTE = `https://raw.githubusercontent.com/${REPO}/${COMMIT}/data/`;
// Overrides the remote may have. A local checkout is read in full instead.
const OVERRIDES = [
  "people",
  "places",
  "events",
  "peopleGroups",
  "edges",
  "periods",
  "kingdoms",
];

const OUTPUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/data/chronos.json"
);

const local = process.argv[2];

async function load(file, { optional = false } = {}) {
  if (local) {
    try {
      return JSON.parse(await readFile(path.join(local, "data", file), "utf8"));
    } catch (error) {
      if (optional && error.code === "ENOENT") return [];
      throw error;
    }
  }
  const response = await fetch(REMOTE + file);
  if (optional && response.status === 404) return [];
  if (!response.ok)
    throw new Error(`Fetching ${file} failed: ${response.status}`);
  return response.json();
}

/** The override files a local checkout has (none, if it has no folder for them). */
async function localOverrides() {
  try {
    return (await readdir(path.join(local, "data/overrides")))
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function overrides() {
  const names = local ? await localOverrides() : OVERRIDES;
  const entries = await Promise.all(
    names.map(async (name) => [
      name,
      await load(`overrides/${name}.json`, { optional: true }),
    ])
  );
  return Object.fromEntries(entries);
}

// The merge rules of Biblia Chronos' own loader (src/lib/data/merge.ts):
// an override's fields overlay the seed record with its id, or add a new one;
// links are keyed by from|to|type, and `"remove": true` deletes one.
function mergeEntities(seed, extra = []) {
  const byId = new Map(seed.map((r) => [r.id, r]));
  for (const o of extra) byId.set(o.id, { ...byId.get(o.id), ...o });
  return [...byId.values()];
}

function mergeEdges(seed, extra = []) {
  const key = (e) => `${e.from}|${e.to}|${e.type}`;
  const byKey = new Map(seed.map((e) => [key(e), e]));
  for (const { remove, ...o } of extra) {
    if (remove) byKey.delete(key(o));
    else byKey.set(key(o), { ...byKey.get(key(o)), ...o });
  }
  return [...byKey.values()];
}

const [people, places, events, groups, books, edges, sources, extra] =
  await Promise.all([
    load("seed/people.json"),
    load("seed/places.json"),
    load("seed/events.json"),
    load("seed/peopleGroups.json"),
    load("seed/books.json"),
    load("seed/edges.json"),
    load("sources.json"),
    overrides(),
  ]);

const orderedBooks = [...books].sort((a, b) => a.order - b.order);
const bookNumber = new Map(orderedBooks.map((b, i) => [b.id, i + 1]));

/** Per-verse refs → sorted verse numbers, consecutive runs folded. */
function compactRefs(refs = []) {
  const keys = new Set();
  for (const r of refs) {
    const book = bookNumber.get(r.book);
    if (!book) continue;
    for (let v = r.verse; v <= (r.verseEnd ?? r.verse); v++) {
      keys.add(book * 1_000_000 + r.chapter * 1_000 + v);
    }
  }
  const out = [];
  for (const key of [...keys].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    const end = Array.isArray(last) ? last[1] : last;
    if (end !== undefined && key === end + 1) {
      out[out.length - 1] = [Array.isArray(last) ? last[0] : last, key];
    } else {
      out.push(key);
    }
  }
  return out;
}

/** A copy of `record` without `keys`. */
function omit(record, keys) {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => !keys.includes(key))
  );
}

function trim(record) {
  const { scriptureRefs, source } = record;
  const rest = omit(record, [
    "kind",
    "isProperName",
    "scriptureRefs",
    "source",
  ]);
  const refs = compactRefs(scriptureRefs);
  return {
    ...rest,
    ...(source && source !== "theographic" ? { source } : {}),
    ...(refs.length ? { refs } : {}),
  };
}

const merged = {
  people: mergeEntities(people, extra.people).map(trim),
  places: mergeEntities(places, extra.places).map(trim),
  events: mergeEntities(events, extra.events).map(trim),
  groups: mergeEntities(groups, extra.peopleGroups).map(trim),
};

// Records are numbered in this order; links refer to them by number.
const index = new Map(
  [...merged.people, ...merged.places, ...merged.events, ...merged.groups].map(
    (r, i) => [r.id, i]
  )
);
const edgeTypes = [];
const flatEdges = [];
let dropped = 0;
for (const e of mergeEdges(edges, extra.edges)) {
  const from = index.get(e.from);
  const to = index.get(e.to);
  if (from === undefined || to === undefined) {
    dropped++;
    continue;
  }
  let type = edgeTypes.indexOf(e.type);
  if (type === -1) type = edgeTypes.push(e.type) - 1;
  flatEdges.push(from, to, type);
}

const periods = (extra.periods ?? [])
  // The map's parts of an era (its places, journey, moments, and people) aren't shown here.
  .map((p) => omit(p, ["kind", "places", "journey", "moments", "people"]))
  .sort((a, b) => a.date.earliest - b.date.earliest);

const data = {
  source: `https://github.com/${REPO}/tree/${COMMIT}/data`,
  books: orderedBooks.map(({ id, name, osis, chapterCount }) => ({
    id,
    name,
    osis,
    chapterCount,
  })),
  sources: sources.map(({ id, title, author, url, license }) => ({
    id,
    title,
    ...(author ? { author } : {}),
    ...(url ? { url } : {}),
    ...(license ? { license } : {}),
  })),
  periods,
  kingdoms: extra.kingdoms ?? [],
  ...merged,
  edgeTypes,
  edges: flatEdges,
};

await mkdir(path.dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, JSON.stringify(data));
console.log(
  `Wrote ${path.relative(process.cwd(), OUTPUT)}: ${merged.people.length} people, ` +
    `${merged.places.length} places, ${merged.events.length} events, ` +
    `${merged.groups.length} groups, ${flatEdges.length / 3} links` +
    (dropped ? ` (${dropped} links to missing records dropped)` : "") +
    `, ${periods.length} eras, ${data.kingdoms.length} kingdoms.`
);
