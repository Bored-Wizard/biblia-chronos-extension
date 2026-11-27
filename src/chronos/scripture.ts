// Turns per-verse scripture refs into readable citations. Ported from Biblia
// Chronos (src/lib/scripture.ts, jamers99/biblia-chronos, MIT): refs are
// grouped by book (in canonical order) and consecutive verses collapse into
// ranges, so "Genesis 12:1–3; 13:5" reads as it should. Where the site links
// out to read a passage, the extension opens it in the reader instead.

import type { Book, CompactRef, ScriptureRef, VerseKey } from "./types";

// A run of consecutive verses in one chapter: "12:1–3" or just "5" after the first.
export type VerseRun = {
  chapter: number;
  start: number;
  end: number;
  label: string;
};
export type BookCitation = {
  book: Book;
  chapters: VerseRun[][];
  count: number;
};

export function citeRefs(refs: ScriptureRef[], books: Book[]): BookCitation[] {
  const bookById = new Map(books.map((b) => [b.id, b]));
  const byBook = new Map<string, ScriptureRef[]>();
  for (const r of refs) byBook.set(r.book, [...(byBook.get(r.book) ?? []), r]);
  return [...byBook]
    .filter(([id]) => bookById.has(id))
    .map(([id, rs]) => ({
      book: bookById.get(id)!,
      chapters: citeChapters(rs),
      count: rs.reduce((n, r) => n + (r.verseEnd ?? r.verse) - r.verse + 1, 0),
    }))
    .sort((a, b) => a.book.order - b.book.order);
}

function citeChapters(refs: ScriptureRef[]): VerseRun[][] {
  const sorted = [...refs].sort(
    (a, b) => a.chapter - b.chapter || a.verse - b.verse
  );
  const chapters: VerseRun[][] = [];
  let chapter = -1;
  let runs: VerseRun[] = [];
  let start = 0;
  let end = 0;

  const closeRun = () => {
    const verses = start === end ? `${start}` : `${start}–${end}`;
    runs.push({
      chapter,
      start,
      end,
      label: runs.length ? verses : `${chapter}:${verses}`,
    });
  };
  const closeChapter = () => {
    closeRun();
    chapters.push(runs);
  };

  for (const r of sorted) {
    const last = r.verseEnd ?? r.verse;
    if (r.chapter !== chapter) {
      if (chapter !== -1) closeChapter();
      chapter = r.chapter;
      runs = [];
      start = r.verse;
      end = last;
    } else if (r.verse <= end + 1) {
      end = Math.max(end, last);
    } else {
      closeRun();
      start = r.verse;
      end = last;
    }
  }
  if (chapter !== -1) closeChapter();
  return chapters;
}

// Seed Bible addresses books by USFM code, which differs from OSIS for these.
const USFM: Record<string, string> = {
  Exod: "EXO",
  Deut: "DEU",
  Josh: "JOS",
  Judg: "JDG",
  Ruth: "RUT",
  "1Sam": "1SA",
  "2Sam": "2SA",
  "1Kgs": "1KI",
  "2Kgs": "2KI",
  "1Chr": "1CH",
  "2Chr": "2CH",
  Esth: "EST",
  Ps: "PSA",
  Prov: "PRO",
  Eccl: "ECC",
  Song: "SNG",
  Ezek: "EZK",
  Joel: "JOL",
  Amos: "AMO",
  Obad: "OBA",
  Nah: "NAM",
  Zeph: "ZEP",
  Zech: "ZEC",
  Matt: "MAT",
  Mark: "MRK",
  Luke: "LUK",
  John: "JHN",
  Acts: "ACT",
  "1Cor": "1CO",
  "2Cor": "2CO",
  Phil: "PHP",
  "1Thess": "1TH",
  "2Thess": "2TH",
  "1Tim": "1TI",
  "2Tim": "2TI",
  Phlm: "PHM",
  Jas: "JAS",
  "1Pet": "1PE",
  "2Pet": "2PE",
  "1John": "1JN",
  "2John": "2JN",
  "3John": "3JN",
  Jude: "JUD",
};
export const usfm = (book: Pick<Book, "osis">) =>
  USFM[book.osis] ?? book.osis.slice(0, 3).toUpperCase();

// --- Verse keys ---------------------------------------------------------------

export function verseKey(book: number, chapter: number, verse: number) {
  return book * 1_000_000 + chapter * 1_000 + verse;
}

export function decodeKey(key: VerseKey) {
  return {
    book: Math.floor(key / 1_000_000),
    chapter: Math.floor((key % 1_000_000) / 1_000),
    verse: key % 1_000,
  };
}

/** Bundled refs back to the per-run refs the citations are built from. */
export function expandRefs(
  refs: readonly CompactRef[] | undefined,
  books: Book[]
): ScriptureRef[] {
  return (refs ?? []).flatMap((ref) => {
    const start = decodeKey(Array.isArray(ref) ? ref[0] : ref);
    const book = books[start.book - 1];
    if (!book) return [];
    return [
      {
        book: book.id,
        chapter: start.chapter,
        verse: start.verse,
        ...(Array.isArray(ref) ? { verseEnd: decodeKey(ref[1]).verse } : {}),
      },
    ];
  });
}

/** How many verses bundled refs cover. */
export function countVerses(refs: readonly CompactRef[] | undefined): number {
  let count = 0;
  for (const ref of refs ?? []) {
    count += Array.isArray(ref) ? ref[1] - ref[0] + 1 : 1;
  }
  return count;
}

/** Every verse bundled refs cover. */
export function* eachVerse(
  refs: readonly CompactRef[] | undefined
): Generator<VerseKey> {
  for (const ref of refs ?? []) {
    if (Array.isArray(ref)) {
      for (let key = ref[0]; key <= ref[1]; key++) yield key;
    } else {
      yield ref;
    }
  }
}
