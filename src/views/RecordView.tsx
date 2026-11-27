// A page for each person, event, place, and group. Ported from Biblia
// Chronos' record pages (src/pages/{people,events,places,groups}/[id].astro
// and the components they use, jamers99/biblia-chronos, MIT). Links to other
// records open them on top (see Layers in ChronosPanel), and every reference
// to Scripture, in the list or in Easton's prose, opens in the reader.
import { useState } from "preact/hooks";
import type { Chronos } from "../chronos/data";
import type {
  Book,
  Entity,
  Event,
  Person,
  Place,
  PeopleGroup,
} from "../chronos/types";
import { personSpan, periodsOverlapping, spanOf } from "../chronos/chronology";
import { linkCitations } from "../chronos/citations";
import {
  formatEstimate,
  formatSpan,
  formatYear,
  label,
  summarize,
  type T,
} from "../chronos/format";
import {
  dynasties,
  reignContext,
  type KingdomRow,
  type Reign,
} from "../chronos/kingdoms";
import { citeRefs } from "../chronos/scripture";
import { cx, reignNote } from "./util";

/** The chapter open in the reader, to mark the references in it. */
export type Here = { bookId: string; chapter: number } | null;

export interface RecordContext {
  chronos: Chronos;
  t: T;
  here: Here;
  /** Opens another record on top of this one. */
  onOpen: (id: string) => void;
  /** Takes the reader to a passage. */
  onRead: (book: Book, chapter: number, verse?: number) => void;
}

export function RecordView(props: RecordContext & { id: string }) {
  const record = props.chronos.record(props.id);
  if (!record) return <p class="muted">{props.t("not-found")}</p>;
  switch (record.kind) {
    case "person":
      return <PersonPage {...props} person={record} />;
    case "event":
      return <EventPage {...props} event={record} />;
    case "place":
      return <PlacePage {...props} place={record} />;
    case "peopleGroup":
      return <GroupPage {...props} group={record} />;
  }
}

// --- Pages ------------------------------------------------------------------

function PersonPage(props: RecordContext & { person: Person }) {
  const { chronos: c, t, person } = props;
  const id = person.id;
  const parentsOf = (pid: string) =>
    c.resolve(c.incoming(pid, "parent-of"), "person");
  const children = c.resolve(c.outgoing(id, "parent-of"), "person");
  const events = c.eventsOf(id);
  const span = personSpan(person, events);
  const eras = span ? periodsOverlapping(span, c.periods) : [];
  const line = lineage(person, parentsOf);
  const hasGrandchildren = children.some(
    (child) => c.outgoing(child.id, "parent-of").length > 0
  );

  return (
    <article>
      <Header
        {...props}
        entity={person}
        kind={t("kind-person")}
        subtitle={person.displayTitle}
        facts={[
          [t("born"), person.birth && formatEstimate(t, person.birth)],
          [t("died"), person.death && formatEstimate(t, person.death)],
          [
            t("mentioned"),
            span && !span.lifetime
              ? t("lifespan-unknown", {
                  span: formatSpan(t, span.start, span.end),
                })
              : undefined,
          ],
          [t("era"), eras.map((p) => p.name).join(", ") || undefined],
        ]}
      />

      <Relations
        {...props}
        heading={t("family-connections")}
        rows={[
          [t("parents"), parentsOf(id)],
          [t("partners"), c.resolve(c.either(id, "partner-of"), "person")],
          [t("siblings"), c.resolve(c.either(id, "sibling-of"), "person")],
          [
            t("half-siblings"),
            c.resolve(c.either(id, "half-sibling-of"), "person"),
          ],
          [t("children"), children],
          [
            t("member-of"),
            c.resolve(c.outgoing(id, "member-of"), "peopleGroup"),
          ],
          [t("visited"), c.resolve(c.outgoing(id, "visited"), "place")],
          [t("died-at"), c.resolve(c.outgoing(id, "died-at"), "place")],
        ]}
      />

      {line.length > 2 && (
        <section>
          <h2>{t("line-of-descent")}</h2>
          <p class="muted small">
            {t("line-note", { count: line.length - 1, name: line[0]!.name })}
          </p>
          <ol class="line">
            {line.map((p) => (
              <li key={p.id}>
                {p.id === id ? (
                  <strong>{label(p)}</strong>
                ) : (
                  <RecordLink {...props} entity={p} />
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {hasGrandchildren && (
        <section>
          <h2>{t("descendants")}</h2>
          <p class="muted small">{t("descendants-note")}</p>
          <DescendantTree {...props} person={person} depth={3} />
        </section>
      )}

      {events.length > 0 && (
        <section>
          <h2>{t("events-heading")}</h2>
          <EventList {...props} events={events} />
        </section>
      )}

      <Description {...props} text={person.description} />
      <Scripture {...props} record={person} />
      <Sources {...props} record={person} />
    </article>
  );
}

function EventPage(props: RecordContext & { event: Event }) {
  const { chronos: c, t, event } = props;
  const span = spanOf(event.date);
  const eras = span ? periodsOverlapping(span, c.periods) : [];

  // A kingdom's own page lists its kings; a reign's page places it in the line.
  const kingdom = c.track.kingdoms.find((k) => k.event === event.id);
  const reign = reignContext(c.track, event.id);
  const houses = kingdom ? dynasties(kingdom).length : 0;

  return (
    <article>
      <Header
        {...props}
        entity={event}
        kind={t(kingdom ? "kind-kingdom" : reign ? "kind-reign" : "kind-event")}
        facts={[
          [
            t("date"),
            event.date ? formatEstimate(t, event.date) : t("undated"),
          ],
          [t("era"), eras.map((p) => p.name).join(", ") || undefined],
          [t("kings"), kingdom && `${kingdom.reigns.length}`],
          [t("royal-houses"), houses ? `${houses}` : undefined],
          [t("end"), kingdom?.fate],
          [t("house"), reign?.reign.house],
          [t("note"), reign && reignNote(t, reign.reign)],
        ]}
      />

      {reign && (
        <Succession
          {...props}
          kingdom={reign.kingdom}
          current={event.id}
          list={false}
        />
      )}

      <Relations
        {...props}
        rows={[
          [
            t(reign ? "king" : "people"),
            c.resolve(c.incoming(event.id, "participated-in"), "person"),
          ],
          [
            t("kingdom"),
            reign ? c.resolve([reign.kingdom.event], "event") : [],
          ],
          [
            t("land"),
            kingdom?.place ? c.resolve([kingdom.place], "place") : [],
          ],
          [
            t("preceded-by"),
            reign ? c.resolve([reign.before?.id], "event") : [],
          ],
          [
            t("followed-by"),
            reign ? c.resolve([reign.after?.id], "event") : [],
          ],
          [
            t("places"),
            c.resolve(c.outgoing(event.id, "occurred-at"), "place"),
          ],
        ]}
      />

      {kingdom && (
        <section>
          <h2>{t("kings-of", { name: kingdom.name })}</h2>
          <Succession {...props} kingdom={kingdom} />
        </section>
      )}

      <Description {...props} text={event.description} />
      <Scripture {...props} record={event} />
      <Sources {...props} record={event} />
    </article>
  );
}

function PlacePage(props: RecordContext & { place: Place }) {
  const { chronos: c, t, place } = props;
  const otherNames = (place.altNames ?? []).filter((n) => n !== place.name);
  const type = [place.featureType, place.featureSubType]
    .filter(Boolean)
    .join(" · ");
  const coords = place.coordinates;
  const events = c.resolve(c.incoming(place.id, "occurred-at"), "event");
  const linked = (ids: string[]) => c.resolve(ids, "place");
  // A kingdom whose land this is. A dated place (Israel, 975–721 BC) is the
  // kingdom itself, so it shows the line of kings in brief.
  const kingdoms = c.track.kingdoms.filter((k) => k.place === place.id);

  return (
    <article>
      <Header
        {...props}
        entity={place}
        kind={t("kind-place")}
        facts={[
          [t("type"), type || undefined],
          [t("when"), place.date && formatEstimate(t, place.date)],
          [t("also-called"), otherNames.join(", ") || undefined],
          [t("modern-name"), place.modernName],
          [
            t("location"),
            coords && `${coords.lat.toFixed(3)}°, ${coords.lng.toFixed(3)}°`,
          ],
        ]}
      />

      {place.date &&
        kingdoms.map((k) => (
          <Succession {...props} key={k.id} kingdom={k} list={false} />
        ))}

      <Relations
        {...props}
        rows={[
          [
            t("kingdom"),
            c.resolve(
              kingdoms.map((k) => k.event),
              "event"
            ),
          ],
          [t("same-place-as"), linked(c.outgoing(place.id, "alias-of"))],
          [t("other-names"), linked(c.incoming(place.id, "alias-of"))],
          [t("part-of"), linked(c.outgoing(place.id, "part-of"))],
          [t("includes"), linked(c.incoming(place.id, "part-of"))],
          [t("near"), linked(c.either(place.id, "near"))],
          [
            t("visited-by"),
            c.resolve(c.incoming(place.id, "visited"), "person"),
          ],
          [
            t("died-here"),
            c.resolve(c.incoming(place.id, "died-at"), "person"),
          ],
        ]}
      />

      {events.length > 0 && (
        <section>
          <h2>{t("events-here")}</h2>
          <EventList {...props} events={events} />
        </section>
      )}

      <Description {...props} text={place.description} />
      <Scripture {...props} record={place} />
      <Sources {...props} record={place} />
    </article>
  );
}

function GroupPage(props: RecordContext & { group: PeopleGroup }) {
  const { chronos: c, t, group } = props;
  const members = c.resolve(c.incoming(group.id, "member-of"), "person");
  return (
    <article>
      <Header
        {...props}
        entity={group}
        kind={t("kind-group")}
        facts={[[t("members"), String(members.length)]]}
      />
      <h2>{t("members")}</h2>
      <EntityLinks {...props} items={members} />
      <Scripture {...props} record={group} />
      <Sources {...props} record={group} />
    </article>
  );
}

// --- Parts --------------------------------------------------------------------

// Title block shared by every record page: kind, name, the facts (a short
// definition list of [term, value] pairs), and a one-sentence lede from the
// description.
function Header(
  props: RecordContext & {
    entity: Entity;
    kind: string;
    subtitle?: string;
    facts: [string, string | undefined][];
  }
) {
  const { entity, kind, subtitle, facts } = props;
  const lede = summarize(entity.description);
  const shown = facts.filter(([, v]) => v);
  return (
    <header class="record-header">
      <p class="kind">{kind}</p>
      <h1>{entity.name}</h1>
      {subtitle && subtitle !== entity.name && (
        <p class="subtitle">{subtitle}</p>
      )}
      {shown.length > 0 && (
        <dl class="facts">
          {shown.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {lede && <p class="lede">{lede}</p>}
    </header>
  );
}

function RecordLink(props: RecordContext & { entity: Entity }) {
  return (
    <button
      type="button"
      class="record-link"
      onClick={() => props.onOpen(props.entity.id)}
    >
      {label(props.entity as { name: string; displayTitle?: string })}
    </button>
  );
}

// A comma-separated list of links to records, alphabetical by label.
function EntityLinks(props: RecordContext & { items: Entity[] }) {
  const items = [...props.items].sort((a, b) =>
    label(a as Person).localeCompare(label(b as Person))
  );
  return (
    <ul class="inline-list">
      {items.map((e) => (
        <li key={e.id}>
          <RecordLink {...props} entity={e} />
        </li>
      ))}
    </ul>
  );
}

// Labelled rows of related records ("Parents: Amram, Jochebed"). Rows with
// nothing in them are left out, and so is the whole list (with its heading)
// when none has anything.
function Relations(
  props: RecordContext & { rows: [string, Entity[]][]; heading?: string }
) {
  const rows = props.rows.filter(([, items]) => items.length > 0);
  if (!rows.length) return null;
  return (
    <>
      {props.heading && <h2>{props.heading}</h2>}
      <dl class="relations">
        {rows.map(([term, items]) => (
          <div class="relation" key={term}>
            <dt>{term}</dt>
            <dd>
              <EntityLinks {...props} items={items} />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

// Events in story order, each with its date.
function EventList(props: RecordContext & { events: Event[] }) {
  const { t } = props;
  const events = [...props.events].sort(
    (a, b) =>
      (spanOf(a.date)?.start ?? Infinity) -
        (spanOf(b.date)?.start ?? Infinity) || a.name.localeCompare(b.name)
  );
  return (
    <ul class="event-list">
      {events.map((e) => (
        <li key={e.id}>
          <span class="when">{e.date ? formatEstimate(t, e.date) : ""}</span>
          <span>
            <RecordLink {...props} entity={e} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// A person's descendants as a nested list, a few generations deep. A list
// rather than a drawn tree: it needs no layout code, reads well in a narrow
// pane, and screen readers already understand it.
function DescendantTree(
  props: RecordContext & { person: Person; depth: number }
) {
  const { chronos: c, person, depth } = props;
  const children = c
    .resolve(c.outgoing(person.id, "parent-of"), "person")
    .sort((a, b) => label(a).localeCompare(label(b)));
  if (depth <= 0 || !children.length) return null;
  return (
    <ul class="tree">
      {children.map((child) => (
        <li key={child.id}>
          <RecordLink {...props} entity={child} />
          <DescendantTree {...props} person={child} depth={depth - 1} />
        </li>
      ))}
    </ul>
  );
}

// The line of descent back to the earliest known ancestor: the father at each
// step (the mother where no father is recorded), oldest first, ending with the
// person themselves. Stops on a cycle, since upstream data isn't guaranteed
// acyclic. (src/lib/family.ts)
function lineage(
  person: Person,
  parentsOf: (id: string) => Person[]
): Person[] {
  const line = [person];
  const seen = new Set([person.id]);
  let current = person;
  for (;;) {
    const parents = parentsOf(current.id);
    const next = parents.find((p) => p.gender === "male") ?? parents[0];
    if (!next || seen.has(next.id)) break;
    line.unshift(next);
    seen.add(next.id);
    current = next;
  }
  return line;
}

/**
 * A citation's full reference, "Exodus 4:27–30", from what it points at
 * rather than its text, which after the first in a list is just "27-30".
 */
export function citeReference(cite: {
  book: { name: string };
  chapter: number;
  start?: number;
  end?: number;
}): string {
  const { book, chapter, start, end } = cite;
  if (start === undefined) return `${book.name} ${chapter}`;
  const range = end !== undefined && end > start ? `${start}–${end}` : `${start}`;
  return `${book.name} ${chapter}:${range}`;
}

// The record's Easton's Bible Dictionary entry (via Theographic), or the
// editors' own description, split into paragraphs. Its scripture citations
// open in the reader.
function Description(props: RecordContext & { text?: string }) {
  const { chronos, t, here, onRead } = props;
  const paragraphs = (props.text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return null;
  const linked = linkCitations(paragraphs, chronos.books);
  return (
    <section>
      <h2>{t("description-heading")}</h2>
      <div class="prose">
        {linked.map((segments, i) => (
          <p key={i}>
            {segments.map((s, j) =>
              s.cite ? (
                <button
                  type="button"
                  key={j}
                  class={cx(
                    "cite",
                    isHere(here, s.cite.book, s.cite.chapter) && "here"
                  )}
                  title={t("go-to", { reference: citeReference(s.cite) })}
                  onClick={() =>
                    onRead(s.cite!.book, s.cite!.chapter, s.cite!.start)
                  }
                >
                  {s.text}
                </button>
              ) : (
                s.text
              )
            )}
          </p>
        ))}
      </div>
    </section>
  );
}

// Where a record appears in Scripture, cited by book. Long lists (Jesus,
// David, Jerusalem) fold behind a summary so the page stays scannable. Each
// run of verses opens in the reader; those in the chapter being read are
// marked.
function Scripture(props: RecordContext & { record: Entity }) {
  const { chronos, t, here, onRead } = props;
  const cited = citeRefs(chronos.refsOf(props.record), chronos.books);
  const verses = cited.reduce((n, c) => n + c.count, 0);
  const [open, setOpen] = useState(verses <= 40);
  if (!cited.length) return null;
  return (
    <section>
      <h2>{t("in-scripture")}</h2>
      <details
        open={open}
        onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>
          {t("scripture-summary", {
            verses: t("verse-count", { count: verses }),
            books: t("book-count", { count: cited.length }),
          })}
        </summary>
        <ul class="refs">
          {cited.map((c) => (
            <li key={c.book.id}>
              <strong>{c.book.name}</strong>{" "}
              {c.chapters.map((runs, i) => (
                <span key={i}>
                  {i > 0 && "; "}
                  {runs.map((run, j) => (
                    <span key={j}>
                      {j > 0 && ", "}
                      <button
                        type="button"
                        class={cx(
                          "ref",
                          isHere(here, c.book, run.chapter) && "here"
                        )}
                        data-ref={`${c.book.osis} ${run.chapter}:${run.start}`}
                        title={t("go-to", {
                          reference: `${c.book.name} ${run.chapter}:${run.start === run.end ? run.start : `${run.start}–${run.end}`}`,
                        })}
                        onClick={() => onRead(c.book, run.chapter, run.start)}
                      >
                        {run.label}
                      </button>
                    </span>
                  ))}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function isHere(here: Here, book: Book, chapter: number) {
  return !!here && here.bookId === book.osis && here.chapter === chapter;
}

// Where a record comes from: the dataset or the project's editors, and
// Easton's for the description.
function Sources(props: RecordContext & { record: Entity }) {
  const { chronos, t, record } = props;
  const sourceId = record.source ?? "theographic";
  const source = chronos.sources.get(sourceId);
  const describedBy = record.descriptionSource
    ? chronos.sources.get(record.descriptionSource)
    : undefined;
  const eastons =
    record.description &&
    !record.descriptionSource &&
    sourceId === "theographic";
  return (
    <section class="sources">
      <h2>{t("sources")}</h2>
      <ul>
        {source && (
          <li>
            {t(sourceId === "editorial" ? "written-by" : "data-from", {
              title: source.title,
            })}
            {source.license && ` (${source.license})`}
          </li>
        )}
        {eastons && <li>{t("description-eastons")}</li>}
        {record.description && describedBy && (
          <li>{t("description-by", { title: describedBy.title })}</li>
        )}
      </ul>
    </section>
  );
}

// A kingdom's line of kings: a bar of the whole kingdom, each king a segment
// in his house's tone, then (optionally) the kings in order, grouped by house.
// Used on a kingdom's page, and on a reign's page with that reign marked.
function Succession(
  props: RecordContext & {
    kingdom: KingdomRow;
    current?: string;
    list?: boolean;
  }
) {
  const { t, kingdom: k, current, list = true, onOpen } = props;
  const span = Math.max(1, k.end - k.start);
  const pct = (year: number) => ((year - k.start) / span) * 100;
  const length = (r: Reign) => {
    const years = r.end - r.start;
    return years === 0 ? t("under-a-year") : t("years", { count: years });
  };
  const main = k.reigns.filter((r) => !r.sub);
  const sub = k.reigns.filter((r) => r.sub);
  const segment = (r: Reign, isSub: boolean) => (
    <button
      type="button"
      key={r.id}
      class={cx(
        "seg",
        `tone-${r.tone}`,
        isSub && "sub",
        !isSub && r.opens && "opens",
        r.id === current && "current"
      )}
      style={`left: ${pct(r.start)}%; width: max(3px, ${pct(r.end) - pct(r.start)}%)`}
      title={`${r.king} · ${formatSpan(t, r.start, r.end)} · ${(isSub && reignNote(t, r)) || r.house}`}
      aria-label={r.king}
      onClick={() => onOpen(r.id)}
    />
  );
  return (
    <>
      <figure class="succession">
        <div class="bar">
          {main.map((r) => segment(r, false))}
          {sub.map((r) => segment(r, true))}
        </div>
        <figcaption>
          <span>{formatYear(t, k.start)}</span>
          <span class="houses">
            {dynasties(k).map((h) => (
              <span key={h.name} class={cx("key", `tone-${h.tone}`)}>
                {h.name}
              </span>
            ))}
          </span>
          <span>{formatYear(t, k.end)}</span>
        </figcaption>
      </figure>

      {list && (
        <ol class="kings">
          {k.houses.map((h, i) => (
            <li key={`${h.name}-${i}`} class={cx("house", `tone-${h.tone}`)}>
              {h.named && <p class="house-name">{h.name}</p>}
              <ol>
                {h.reigns.map((r) => (
                  <li key={r.id} class={cx(r.id === current && "current")}>
                    <span class="when">{formatSpan(t, r.start, r.end)}</span>
                    <span class="who">
                      <button
                        type="button"
                        class="record-link"
                        onClick={() => onOpen(r.kingId ?? r.id)}
                      >
                        {r.king}
                      </button>
                      {reignNote(t, r) && (
                        <span class="note">{reignNote(t, r)}</span>
                      )}
                    </span>
                    <button
                      type="button"
                      class="length"
                      onClick={() => onOpen(r.id)}
                    >
                      {length(r)}
                    </button>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
