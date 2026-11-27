// The Biblia Chronos pane: search, what the reader's selected verses mention,
// the timeline, and record pages stacked over it as panels.
//
// It talks with the reader both ways:
// - reader → panel: the verses the user selects (`reading:selection`) are
//   matched against the people, events, places, and groups they mention,
//   which are listed at the top and highlighted on the timeline; the chapter
//   being read (`reading:position`) marks its references on record pages.
// - panel → reader: selecting a reference, in a record's list or in its
//   Easton's entry, moves the reader there (`reading:navigate`).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  useI18n,
  type SandboxContext,
  type SandboxViewProps,
} from "seed-bible/extensions";
import { loadChronos, type Chronos } from "../chronos/data";
import type { T } from "../chronos/format";
import { label } from "../chronos/format";
import { usfm } from "../chronos/scripture";
import type { SearchEntry } from "../chronos/search";
import type { Book, Entity, VerseKey } from "../chronos/types";
import { RecordView, type Here } from "./RecordView";
import { Search } from "./Search";
import { Timeline, type SavedView, type TimelineApi } from "./Timeline";
import { cx } from "./util";
import "../styles/chronos.css";
import "../styles/timeline.css";
import "../styles/record.css";

/**
 * Whether the pane is narrow, where the timeline's card is a sheet across
 * its bottom (the styles' breakpoint).
 */
function isNarrow(): boolean {
  return (
    typeof matchMedia === "function" && matchMedia("(max-width: 700px)").matches
  );
}

/** Where the timeline's view is kept between visits (`sb.storage`). */
export const VIEW_KEY = "timeline-view";
/** The about page's id in the panel stack (no record has it). */
const ABOUT = "@about";
/** Panels kept on screen: the top one and the two peeking out behind it. */
const LIVE = 3;

export function ChronosPanel({ sb }: SandboxViewProps) {
  const { t, language } = useI18n(sb.extensionId) as {
    t: T;
    language: string;
  };
  const [loaded, setLoaded] = useState<{
    chronos: Chronos;
    saved: SavedView | null;
  }>();
  const [failed, setFailed] = useState(false);
  const theme = useTheme();

  useEffect(() => {
    let live = true;
    // Where you left off, if storage answers promptly; otherwise start fresh.
    const saved = Promise.race([
      sb.storage.get<SavedView>(VIEW_KEY).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    Promise.all([loadChronos(), saved])
      .then(([chronos, view]) => live && setLoaded({ chronos, saved: view }))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [sb]);

  return (
    <div class="chronos" ref={theme}>
      {loaded ? (
        <Explorer sb={sb} t={t} language={language} {...loaded} />
      ) : (
        <p class="chronos-status">{t(failed ? "load-failed" : "loading")}</p>
      )}
    </div>
  );
}

function Explorer(props: {
  sb: SandboxContext;
  t: T;
  /** The app's language, which search results are written in. */
  language: string;
  chronos: Chronos;
  saved: SavedView | null;
}) {
  const { sb, t, chronos } = props;
  const position = sb.reading.position.value;
  const selection = sb.reading.selection.value;
  const timeline = useRef<TimelineApi | null>(null);
  const [layers, setLayers] = useState<string[]>([]);

  // Reader → panel: what the selected verses mention.
  const keys = useMemo(
    () =>
      selection
        .map((v) => chronos.keyOf(v.bookId, v.chapterNumber, v.verse))
        .filter((k): k is VerseKey => k !== undefined),
    [chronos, selection]
  );
  const mentions = useMemo(() => chronos.mentionedIn(keys), [chronos, keys]);
  const mentioned = useMemo(
    () => new Set(mentions.map((m) => m.id)),
    [mentions]
  );

  const here: Here = useMemo(() => {
    const book = position?.bookId ? chronos.bookOf(position.bookId) : undefined;
    return book && position?.chapterNumber
      ? { bookId: book.osis, chapter: position.chapterNumber }
      : null;
  }, [chronos, position?.bookId, position?.chapterNumber]);

  // Panel → reader.
  const read = async (book: Book, chapter: number, verse?: number) => {
    try {
      await sb.reading.open({
        bookId: usfm(book),
        chapter,
        ...(verse !== undefined ? { verse } : {}),
      });
    } catch {
      void sb.app.toast(t("navigate-failed"));
    }
  };

  const open = (id: string) => setLayers((stack) => [...stack, id]);
  const back = () => setLayers((stack) => stack.slice(0, -1));
  const closeAll = () => setLayers([]);
  // Shows something on the timeline if it's there (closing the panels so it
  // can be seen), and otherwise opens its page.
  const show = (id: string) => {
    if (timeline.current?.choose(id)) closeAll();
    else open(id);
  };
  // "Show on the timeline" from a page. In a narrow pane the card would cover
  // what it's showing, so it comes minimized there.
  const showFromPage = (id: string) => {
    if (timeline.current?.choose(id, { minimize: isNarrow() })) closeAll();
  };

  const save = useMemo(
    () => (view: SavedView) => {
      sb.storage.set(VIEW_KEY, view).catch(() => {
        // Storage full or unavailable: the next visit just starts fresh.
      });
    },
    [sb]
  );

  // Esc closes the top panel before the timeline sees it.
  useEffect(() => {
    if (!layers.length) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target instanceof HTMLInputElement) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      back();
    };
    addEventListener("keydown", onKey, { capture: true });
    return () => removeEventListener("keydown", onKey, { capture: true });
  }, [layers.length]);

  return (
    <>
      <header class="chronos-bar">
        <Search
          chronos={chronos}
          t={t}
          language={props.language}
          onPick={(entry: SearchEntry) => show(entry.id)}
        />
        <button
          type="button"
          class="icon-button"
          aria-label={t("about")}
          title={t("about")}
          onClick={() => setLayers([ABOUT])}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v6M12 7.5v.01" />
          </svg>
        </button>
      </header>
      {selection.length > 0 && (
        <Mentions
          t={t}
          chronos={chronos}
          selection={selection}
          mentions={mentions}
          onShow={show}
        />
      )}
      <main class="chronos-stage">
        <Timeline
          chronos={chronos}
          t={t}
          mentioned={mentioned}
          apiRef={timeline}
          onOpen={open}
          saved={props.saved}
          onSave={save}
          covered={layers.length > 0}
        />
        {layers.length > 0 && (
          <div class="layers">
            {layers.map((id, index) => {
              const depth = layers.length - 1 - index;
              if (depth >= LIVE) return null;
              return (
                <section
                  key={`${index}:${id}`}
                  class="layer"
                  role="dialog"
                  aria-label={
                    id === ABOUT ? t("about") : titleOf(chronos.record(id))
                  }
                  style={`--depth: ${depth}`}
                  inert={depth > 0}
                >
                  <header class="layer-bar">
                    <button
                      type="button"
                      class="icon-button"
                      aria-label={t(index === 0 ? "close" : "back")}
                      onClick={back}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path
                          d={
                            index === 0
                              ? "M6 6l12 12M18 6L6 18"
                              : "M15 5l-7 7 7 7"
                          }
                        />
                      </svg>
                    </button>
                    <span class="layer-end">
                      {chronos.itemById.has(id) && (
                        <button
                          type="button"
                          class="layer-open"
                          onClick={() => showFromPage(id)}
                        >
                          {t("show-on-timeline")}
                        </button>
                      )}
                      {index > 0 && (
                        <button
                          type="button"
                          class="icon-button"
                          aria-label={t("close-all")}
                          onClick={closeAll}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          >
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      )}
                    </span>
                  </header>
                  <div class="layer-body">
                    {id === ABOUT ? (
                      <About t={t} chronos={chronos} />
                    ) : (
                      <RecordView
                        chronos={chronos}
                        t={t}
                        id={id}
                        here={here}
                        onOpen={open}
                        onRead={read}
                      />
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}

const titleOf = (record: Entity | undefined) =>
  record ? label(record as { name: string; displayTitle?: string }) : "";

/** Who and what the selected verses mention, at the top of the pane. */
function Mentions(props: {
  t: T;
  chronos: Chronos;
  selection: readonly {
    bookId: string;
    chapterNumber: number;
    verse: number;
  }[];
  mentions: Entity[];
  onShow: (id: string) => void;
}) {
  const { t, chronos, selection, mentions, onShow } = props;
  const where =
    selectionLabel(chronos, selection) ??
    t("selected-verses", { count: selection.length });
  return (
    <section class="mentions" aria-live="polite">
      {mentions.length === 0 ? (
        <p class="mentions-title">{t("selection-empty", { where })}</p>
      ) : (
        <>
          <p class="mentions-title">{t("selection-title", { where })}</p>
          <div class="mentions-chips">
            {mentions.map((m) => (
              <button
                type="button"
                key={m.id}
                class={cx("mention", `is-${m.kind}`)}
                title={t(`kind-${m.kind === "peopleGroup" ? "group" : m.kind}`)}
                onClick={() => onShow(m.id)}
              >
                {titleOf(m)}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * "John 3:16", "John 3:16–18", or "John 3:16, 18" for the selection, when
 * it's one chapter: only consecutive verses make a range.
 */
export function selectionLabel(
  chronos: Chronos,
  verses: readonly { bookId: string; chapterNumber: number; verse: number }[]
): string | null {
  const first = verses[0];
  if (!first) return null;
  const sameChapter = verses.every(
    (v) => v.bookId === first.bookId && v.chapterNumber === first.chapterNumber
  );
  if (!sameChapter) return null;
  const numbers = [...new Set(verses.map((v) => v.verse))].sort(
    (a, b) => a - b
  );
  const runs: [number, number][] = [];
  for (const n of numbers) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  const book = chronos.bookOf(first.bookId)?.name ?? first.bookId;
  const list = runs
    .map(([a, b]) => (b > a ? `${a}–${b}` : `${a}`))
    .join(", ");
  return `${book} ${first.chapterNumber}:${list}`;
}

const APP_URL = "https://github.com/jamers99/biblia-chronos";

/** What Biblia Chronos is, where it comes from, and how far to trust its dates. */
function About({ t, chronos }: { t: T; chronos: Chronos }) {
  return (
    <article>
      <header class="record-header">
        <p class="kind">{t("about")}</p>
        <h1>{t("title")}</h1>
        <p class="lede">{t("about-lede")}</p>
      </header>
      <h2>{t("about-dates-heading")}</h2>
      <p class="prose">{t("about-dates")}</p>
      <h2>{t("about-credits-heading")}</h2>
      {/* The pane's frame can't open other pages, so the addresses are shown
          for copying rather than linked. */}
      <ul class="credits">
        <li>
          {t("credit-app")}
          <span class="url">{APP_URL}</span>
        </li>
        <li>
          {t("credit-data")}
          <span class="url">{chronos.source}</span>
        </li>
        <li>{t("credit-eastons")}</li>
      </ul>
    </article>
  );
}

/**
 * Follows Seed Bible's theme: the palette's light or dark variant, by how
 * dark the app's background is, re-checked whenever the host restyles the
 * frame.
 */
function useTheme() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const check = () => {
      const background = getComputedStyle(el).backgroundColor;
      el.dataset.theme = isDark(background) ? "dark" : "light";
    };
    check();
    const observer =
      typeof MutationObserver === "function"
        ? new MutationObserver(check)
        : undefined;
    // The host's theme arrives as styles in the head or on the root element,
    // never in the pane's own content, which changes on every frame of a zoom.
    observer?.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    observer?.observe(document.documentElement, { attributes: true });
    observer?.observe(document.body, { attributes: true });
    return () => observer?.disconnect();
  }, []);
  return ref;
}

function isDark(color: string): boolean {
  const [r = 255, g = 255, b = 255, a = 1] = (color.match(/[\d.]+/g) ?? []).map(
    Number
  );
  if (a === 0) {
    return typeof matchMedia === "function"
      ? matchMedia("(prefers-color-scheme: dark)").matches
      : false;
  }
  // Relative luminance, roughly.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}
