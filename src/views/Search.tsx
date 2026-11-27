// Search: people, places, events, groups, and eras. Ported from Biblia
// Chronos' site search (src/components/SiteSearch.astro and
// src/lib/combobox.ts, jamers99/biblia-chronos, MIT): a box that suggests
// records as you type, the arrow keys, Enter to pick, and what a screen
// reader needs. "/" focuses it.
import { useEffect, useRef, useState } from "preact/hooks";
import type { Chronos } from "../chronos/data";
import type { T } from "../chronos/format";
import { search, type SearchEntry, type SearchKind } from "../chronos/search";

const KIND_KEY: Record<SearchKind, string> = {
  person: "kind-person",
  place: "kind-place",
  event: "kind-event",
  peopleGroup: "kind-group",
  period: "kind-era",
};

export function Search(props: {
  chronos: Chronos;
  t: T;
  language: string;
  onPick: (entry: SearchEntry) => void;
}) {
  const { chronos, t, language, onPick } = props;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchEntry[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // "/" from anywhere but a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.key !== "/" ||
        e.metaKey ||
        e.ctrlKey ||
        target.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const update = (value: string) => {
    setQuery(value);
    const found = value.trim() ? search(chronos.search(t, language), value, 8) : [];
    setResults(found);
    setActive(0);
    setOpen(value.trim().length > 0);
  };

  const choose = (entry: SearchEntry) => {
    setQuery("");
    setResults([]);
    setOpen(false);
    input.current?.blur();
    onPick(entry);
  };

  const highlight = (i: number) => {
    if (!results.length) return;
    const next = (i + results.length) % results.length;
    setActive(next);
    list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
  };

  const hint = (e: SearchEntry) =>
    [t(KIND_KEY[e.kind]), e.hint].filter(Boolean).join(" · ");
  const showEmpty = open && query.trim().length > 1 && !results.length;

  return (
    <div class="search-field">
      <svg
        class="glass"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <input
        ref={input}
        type="search"
        value={query}
        placeholder={t("search-placeholder")}
        aria-label={t("search-label")}
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="chronos-search-results"
        aria-autocomplete="list"
        aria-activedescendant={
          open && results.length
            ? `chronos-search-results-${active}`
            : undefined
        }
        autocomplete="off"
        spellcheck={false}
        onInput={(e) => update((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && results.length) highlight(active + 1);
          else if (e.key === "ArrowUp" && results.length) highlight(active - 1);
          else if (e.key === "Enter" && results[active])
            choose(results[active]);
          else if (e.key === "Escape") {
            if (query) update("");
            else input.current?.blur();
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
        // Leaving the box puts the list away; coming back brings it back.
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(query.trim().length > 0)}
      />
      <kbd aria-hidden="true">/</kbd>
      <ul
        ref={list}
        id="chronos-search-results"
        class="suggestions"
        role="listbox"
        aria-label={t("results")}
        hidden={!open || (!results.length && !showEmpty)}
      >
        {results.map((r, i) => (
          <li
            key={`${r.kind}:${r.id}`}
            id={`chronos-search-results-${i}`}
            role="option"
            aria-selected={i === active}
            // Keep focus in the box while pressing (so it doesn't blur and
            // close the list mid-tap), and pick on click.
            onPointerDown={(e) => e.preventDefault()}
            onPointerMove={() => setActive(i)}
            onClick={() => choose(r)}
          >
            <span class="name">{r.name}</span>
            <small>{hint(r)}</small>
          </li>
        ))}
        {showEmpty && <li class="empty">{t("nothing-found")}</li>}
      </ul>
    </div>
  );
}
