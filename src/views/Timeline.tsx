// The timeline, Creation to the early church. Ported from Biblia Chronos'
// Timeline island (src/components/Timeline.svelte, jamers99/biblia-chronos,
// MIT). Era names sit large in the background; events rise above a gold time
// axis and people's lives run below it. Click anyone to light up their
// connections. An overview strip at the bottom shows where you are in the
// whole story. Just under the axis, the kingdoms track shows who sat on each
// throne: the united monarchy forking into Israel and Judah, each king
// coloured by his ruling house.
//
// In Seed Bible it also follows the reader: whoever and whatever the selected
// verses mention is highlighted, always given a lane, and brought into view.
//
// d3-scale does the math, d3-zoom handles wheel/drag/pinch (d3-transition
// animates jumps), Preact renders the SVG. Lanes are re-packed on every zoom
// (not on pan), heaviest first, so zooming in reveals more.
import type { MutableRef } from "preact/hooks";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { scaleLinear } from "d3-scale";
import {
  zoom,
  zoomIdentity,
  type ZoomBehavior,
  type ZoomTransform,
} from "d3-zoom";
import { select } from "d3-selection";
import "d3-transition";
import type { Chronos } from "../chronos/data";
import {
  dynasties,
  placeLabels,
  type KingdomRow,
  type Reign,
} from "../chronos/kingdoms";
import { formatSpan, formatYear, labelWidth, type T } from "../chronos/format";
import {
  packLanes,
  type TimelineItem,
  type TimelinePeriod,
} from "../chronos/timeline";
import { addInertia, ms } from "../chronos/motion";
import { cx, reignNote } from "./util";

/** Where you were: the years in view and what was selected. */
export type SavedView = { span: [number, number]; selected?: string };

/** What the rest of the panel can ask of the timeline. */
export interface TimelineApi {
  /**
   * Selects an item or era and brings it into view; false if it isn't on the
   * timeline. `minimize` shows its card minimized, so its links can be seen.
   */
  choose: (id: string, options?: { minimize?: boolean }) => boolean;
}

interface Props {
  chronos: Chronos;
  t: T;
  /** Ids of what the reader's selected verses mention. */
  mentioned: ReadonlySet<string>;
  apiRef: MutableRef<TimelineApi | null>;
  /** Opens a record's page. */
  onOpen: (id: string) => void;
  saved: SavedView | null;
  onSave: (view: SavedView) => void;
  /** Record pages are open over the timeline. */
  covered?: boolean;
}

/** A saved view as stored, if it's one this version can use. */
function validSpan(saved: unknown): [number, number] | undefined {
  const span = (saved as { span?: unknown } | null)?.span;
  if (
    Array.isArray(span) &&
    span.length === 2 &&
    span.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    span[1] > span[0]
  ) {
    return span as [number, number];
  }
  return undefined;
}

// Layout, in px. Vertical positions follow the pane's height.
const ERA_TOP = 40; // baseline area for the large era names
const FIRST_LANE_TOP = 140; // nothing above this but era names
const EVENT_GAP = 32;
const PERSON_GAP = 30;
const STRIP = 64; // overview strip area at the bottom
const CARD_W = 340;
const CARD_TOP = 12;
const TRACK_GAP = 40; // axis to the kingdoms track, below the tick labels
const TRACK_LABEL = 14; // a row's label line: the kingdom, then its houses
const TRACK_BLOCK = 18;
const TRACK_ROW = TRACK_LABEL + TRACK_BLOCK + 6;
// Attested people's traces fade out past their first and last sighting.
const FADE = 16;

type Selection = TimelineItem | TimelinePeriod;
const isItem = (s: Selection | undefined): s is TimelineItem =>
  !!s && "kind" in s;

export function Timeline(props: Props) {
  const { chronos, t, mentioned } = props;
  const items = chronos.items;
  const periods = chronos.timelinePeriods;
  const kingdoms = chronos.track;

  const domain = useMemo<[number, number]>(
    () => [periods[0]?.start ?? -4004, periods[periods.length - 1]?.end ?? 100],
    [periods]
  );
  // A first visit opens on Abraham onward, where most of the story is; the
  // eras before him are a pan (or a click on the overview strip) away.
  const opening =
    periods.find((p) => p.id === "patriarchs")?.start ?? domain[0];
  const byId = chronos.itemById;
  const maxWeight = useMemo(
    () => Math.max(1, ...items.map((i) => i.weight)),
    [items]
  );

  const [size, setSize] = useState({ width: 1200, height: 800 });
  const { width, height } = size;
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [selected, setSelected] = useState<Selection | undefined>();
  // The card folded down to its title, so the timeline and the selection's
  // links show behind it (a narrow pane has no room beside it). It stays
  // folded from one selection to the next until it's unfolded.
  const [folded, setFolded] = useState(false);
  const [hovered, setHovered] = useState<{
    item: TimelineItem;
    x: number;
    y: number;
    note?: string;
  }>();
  // Hidden until the first real view (this pane's size, where you left off)
  // is in place, then faded in, so opening doesn't flash.
  const [ready, setReady] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown>>();

  const axisY = Math.max(
    FIRST_LANE_TOP + 2 * EVENT_GAP + 40,
    Math.round(height * 0.47)
  );
  const eventLanes = Math.floor((axisY - 40 - FIRST_LANE_TOP) / EVENT_GAP) + 1;
  const trackTop = axisY + TRACK_GAP;
  const peopleTop = kingdoms.kingdoms.length
    ? trackTop + kingdoms.rows * TRACK_ROW + 24
    : axisY + 50;
  const peopleLanes = Math.max(
    1,
    Math.floor((height - STRIP - 30 - peopleTop) / PERSON_GAP) + 1
  );
  const eventY = (lane: number) => axisY - 40 - lane * EVENT_GAP;
  const personY = (lane: number) => peopleTop + lane * PERSON_GAP;

  const base = useMemo(
    () => scaleLinear().domain(domain).range([0, width]),
    [domain, width]
  );
  const x = useMemo(() => transform.rescaleX(base), [transform, base]);
  const ticks = x
    .ticks(Math.max(2, Math.floor(width / 130)))
    .filter(Number.isInteger);

  const focus = isItem(selected) ? selected : undefined;

  // Reigns and kingdoms are drawn in their own track, not in the event lanes.
  const onTrack = useMemo(
    () =>
      new Map(
        kingdoms.kingdoms.flatMap((k) => [
          [
            k.event,
            { kingdom: k, reign: undefined as Reign | undefined },
          ] as const,
          ...k.reigns.map((r) => [r.id, { kingdom: k, reign: r }] as const),
        ])
      ),
    [kingdoms]
  );
  // A selected kingdom also lights up its own line of kings.
  const related = useMemo(() => {
    if (!focus) return new Set<string>();
    const at = onTrack.get(focus.id);
    const own = at && !at.reign ? at.kingdom.reigns.map((r) => r.id) : [];
    return new Set([...focus.related, ...own]);
  }, [focus, onTrack]);
  // What the reader's selection mentions lights up while nothing is selected.
  const lit = useMemo(
    () => [...mentioned].some((id) => byId.has(id)),
    [mentioned, byId]
  );
  // Anything on the timeline (an item, a reign, a kingdom) by its id.
  const dimmed = (id: string) =>
    focus ? id !== focus.id && !related.has(id) : lit && !mentioned.has(id);

  // Lanes are packed in "world" pixels: the whole timeline at the current zoom
  // with no pan applied, not just what's in view. Dragging only pans, so
  // nothing changes lane mid-drag; lanes change only when the zoom does.
  const k = transform.k;
  const layout = useMemo(() => {
    const world = scaleLinear()
      .domain(domain)
      .range([0, width * k]);
    // An item's footprint: its mark plus its label, which starts at the mark.
    const pad = (i: TimelineItem) =>
      i.kind === "person" && !i.lifetime ? FADE : 6;
    const extent = (i: TimelineItem): [number, number] => {
      const left = world(i.start) - pad(i);
      return [left, Math.max(world(i.end) + pad(i), left + labelWidth(i.name))];
    };
    // The selection, what the reader's verses mention, and the selection's
    // connections jump the queue, so they're always shown.
    const priority = (i: TimelineItem) =>
      i === focus
        ? 2e9
        : mentioned.has(i.id)
          ? 1.5e9 + i.weight
          : related.has(i.id)
            ? 1e9 + i.weight
            : i.weight;
    const lanes = (kind: TimelineItem["kind"], maxLanes: number) =>
      packLanes(
        items.filter((i) => i.kind === kind && !onTrack.has(i.id)),
        priority,
        extent,
        maxLanes,
        12
      ).placed;
    return [lanes("event", eventLanes), lanes("person", peopleLanes)] as const;
  }, [
    domain,
    width,
    k,
    focus,
    mentioned,
    related,
    items,
    onTrack,
    eventLanes,
    peopleLanes,
  ]);
  // World to screen is a shift by the pan, so culling is cheap.
  const visible = layout.map((placed) =>
    placed.filter(
      ({ x0, x1 }) => x1 + transform.x > 0 && x0 + transform.x < width
    )
  );

  // --- Kingdoms track --------------------------------------------------------

  // A kingdom's box: its label line, and the top and bottom of its blocks. The
  // united monarchy spans every row, so the track forks where the kingdom split.
  const rowBox = (k: KingdomRow) => {
    const [first, last] =
      k.row === "all" ? [0, kingdoms.rows - 1] : [k.row, k.row];
    const top = trackTop + first * TRACK_ROW;
    return {
      label: top + 10,
      y0: top + TRACK_LABEL,
      y1: trackTop + last * TRACK_ROW + TRACK_LABEL + TRACK_BLOCK,
    };
  };
  type Box = ReturnType<typeof rowBox>;
  const kingdomLabel = (k: KingdomRow) =>
    (k.region ? `${k.name} · ${k.region}` : k.name).toUpperCase();
  // Rough widths of the track's text, like labelWidth: spaced caps, italic serif.
  const capsWidth = (text: string) => text.length * 8;
  const houseWidth = (text: string) => text.length * 6;

  const trackView = kingdoms.kingdoms
    .filter((k) => x(k.end) > 0 && x(k.start) < width)
    .map((k) => {
      const box = rowBox(k);
      const reigns = k.reigns.filter(
        (r) => x(r.end) > -4 && x(r.start) < width + 4
      );
      const labels = placeLabels([
        {
          text: kingdomLabel(k),
          start: x(k.start),
          end: x(k.end),
          width: capsWidth(kingdomLabel(k)),
          tone: -1,
        },
        ...k.houses
          .filter((h) => h.named)
          .map((h) => ({
            text: h.name,
            start: x(h.start),
            end: x(h.end),
            width: houseWidth(h.name),
            tone: h.tone,
          })),
      ]);
      return { k, box, reigns, labels };
    });
  // Where a reign's block is drawn. The main line is a segmented bar: a hairline
  // between kings, a wider gap where the house changes. A co-regent or rival
  // is a thin stripe just under the row.
  const reignBox = (r: Reign, box: Box) => {
    if (r.sub) {
      const x0 = x(r.start);
      return {
        x0,
        w: Math.max(3, x(r.end) - x0),
        y: box.y1 + 2 + (r.sub - 1) * 4,
        h: 3,
      };
    }
    const x0 = x(r.start) + (r.opens ? 1.5 : 0.5);
    const x1 = x(r.end) - (r.closes ? 1.5 : 0.5);
    return { x0, w: Math.max(3, x1 - x0), y: box.y0, h: box.y1 - box.y0 };
  };
  const tall = (k: KingdomRow) => k.row === "all" && kingdoms.rows > 1;
  const kingWidth = (r: Reign, k: KingdomRow) =>
    r.king.length * (tall(k) ? 7.6 : 6.4);

  const pickTrack = (id: string) => {
    const item = byId.get(id);
    if (item) setSelected(item);
  };
  const trackKind = (id: string) => {
    const at = onTrack.get(id);
    return at ? (at.reign ? "reign" : "kingdom") : "event";
  };
  // What the card and tooltip say about a reign or kingdom.
  const trackNote = (id: string) => {
    const at = onTrack.get(id);
    if (!at) return undefined;
    const { kingdom: k, reign } = at;
    const name = k.region ? `${k.name} (${k.region.toLowerCase()})` : k.name;
    if (reign) {
      const note = reignNote(t, reign);
      return [name, reign.house, note].filter(Boolean).join(" · ");
    }
    return [
      t("track-kings", { count: k.reigns.length }),
      t("track-houses", { count: dynasties(k).length }),
      k.fate,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  // Where each placed item is drawn: [left, right, y], for links and the card.
  const anchors = new Map<string, [number, number, number]>([
    ...visible.flatMap((placed) =>
      placed.map(({ item, lane }) => {
        const y = item.kind === "event" ? eventY(lane) : personY(lane);
        return [item.id, [x(item.start), x(item.end), y]] as [
          string,
          [number, number, number],
        ];
      })
    ),
    ...trackView.flatMap(({ box, reigns }) =>
      reigns.map((r) => {
        const b = reignBox(r, box);
        return [r.id, [b.x0, b.x0 + b.w, b.y + b.h / 2]] as [
          string,
          [number, number, number],
        ];
      })
    ),
  ]);
  // A label sticks to the left edge while its item runs off-screen, but never
  // slides out of the item's footprint (where it could hit a neighbour).
  const labelX = (i: TimelineItem, xs: number, xe: number) =>
    Math.max(xs, Math.min(6, xe + 6 - labelWidth(i.name)));

  // When an item is: a person we only see at a few dated moments says so, so
  // the span doesn't read as a lifetime.
  const when = (i: TimelineItem) => {
    const span = formatSpan(t, i.start, i.end);
    if (i.kind !== "person" || i.lifetime) return span;
    return t("mentioned-span", { span, count: (i.marks ?? [i.start]).length });
  };

  const dotRadius = (i: TimelineItem) =>
    3 + 2.5 * Math.sqrt(i.weight / maxWeight);
  const ribbon = (i: TimelineItem) => 4 + 4 * Math.sqrt(i.weight / maxWeight);
  const strong = (i: TimelineItem) => i.weight > maxWeight * 0.12;

  // Large era names, sized to their band and clipped to it.
  const eraTitles = periods.flatMap((p, n) => {
    const a = Math.max(0, x(p.start));
    const b = Math.min(width, x(p.end));
    const left = Math.max(x(p.start), 0) + 20;
    const size = Math.min(72, (b - left - 24) / (p.name.length * 0.85));
    return b > a ? [{ p, n, a, b, left, size }] : [];
  });
  const tickLabel = (year: number) =>
    year === 0 ? t("bc-ad") : formatYear(t, year);

  // --- Overview strip --------------------------------------------------------

  const stripW = Math.max(200, Math.min(820, width - (width < 700 ? 32 : 380)));
  const stripX = (width - stripW) / 2;
  const stripY = height - 44;
  const sx = useMemo(
    () =>
      scaleLinear()
        .domain(domain)
        .range([stripX, stripX + stripW]),
    [domain, stripX, stripW]
  );
  const density = useMemo(() => {
    const bins = new Map<number, number>();
    for (const i of items) {
      if (i.start < domain[0]) continue; // starts before the first era
      const b = Math.floor(sx(i.start) / 4) * 4;
      bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    return [...bins];
  }, [items, domain, sx]);
  const onStrip = (e: PointerEvent) => {
    if (e.type === "pointerdown") {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } else if (!(e.buttons & 1)) return;
    if (svg.current && behavior.current) {
      behavior.current.translateTo(
        select(svg.current),
        base(sx.invert(e.offsetX)),
        height / 2
      );
    }
  };

  // --- Zoom and navigation ---------------------------------------------------

  // The latest of everything the zoom's handlers read, as they're set up once.
  const covered = !!props.covered;
  const live = useRef({ width, height, base, transform, selected, covered });
  live.current = { width, height, base, transform, selected, covered };

  // The view that shows exactly [start, end].
  const spanView = (start: number, end: number) => {
    const { width, base } = live.current;
    const scale = width / (base(end) - base(start));
    return zoomIdentity.scale(scale).translate(-base(start), 0);
  };
  // Glide to show [start, end] with some room around it (or jump there).
  const flyTo = (start: number, end: number, glide = true) => {
    if (!svg.current || !behavior.current) return;
    const pad = Math.max(8, (end - start) * 0.08);
    const view = spanView(start - pad, end + pad);
    if (glide) {
      select(svg.current)
        .transition()
        .duration(ms(750))
        .call(behavior.current.transform, view);
    } else {
      behavior.current.transform(select(svg.current), view);
    }
  };
  const zoomBy = (factor: number) => {
    if (!svg.current || !behavior.current) return;
    select(svg.current)
      .transition()
      .duration(ms(250))
      .call(behavior.current.scaleBy, factor);
  };
  const pickPeriod = (p: TimelinePeriod, glide = true) => {
    flyTo(p.start, p.end, glide);
    setSelected(p);
  };
  // Select an item and bring it into view, with enough context around it.
  const choose = (target: Selection, glide = true) => {
    if (!isItem(target)) return pickPeriod(target, glide);
    setSelected(target);
    const mid = (target.start + target.end) / 2;
    const half = Math.max(45, (target.end - target.start) * 0.75);
    flyTo(mid - half, mid + half, glide);
  };
  const lookup = (id: string): Selection | undefined =>
    byId.get(id) ?? periods.find((p) => p.id === id);

  props.apiRef.current = {
    choose: (id, options) => {
      const target = lookup(id);
      if (!target) return false;
      if (options?.minimize) setFolded(true);
      choose(target);
      return true;
    },
  };

  useEffect(() => {
    const el = root.current;
    const surface = svg.current;
    if (!el || !surface) return undefined;
    // Measure now rather than waiting for the resize observer, so the first
    // view is laid out at the real size.
    const measure = () => ({
      width: el.clientWidth || 1200,
      height: el.clientHeight || 800,
    });
    const first = measure();
    live.current = { ...live.current, ...first };
    live.current.base = scaleLinear().domain(domain).range([0, first.width]);
    setSize(first);
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => setSize(measure()))
        : undefined;
    observer?.observe(el);

    const zoomer = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 800])
      // Sideways wheel (trackpads) pans instead (below); the strip handles its own drags.
      .filter(
        (e) =>
          !e.button &&
          !(e.target as Element).closest?.(".strip") &&
          (e.type !== "wheel" || Math.abs(e.deltaY) >= Math.abs(e.deltaX))
      )
      .on("zoom", (e) => setTransform(e.transform));
    behavior.current = zoomer;
    select(surface).call(zoomer);
    const stopInertia = addInertia(zoomer, surface, "x");

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      zoomer.translateBy(
        select(surface),
        -e.deltaX / live.current.transform.k,
        0
      );
    };
    surface.addEventListener("wheel", onWheel, { passive: false });

    // Come back to where you were, or open on Abraham onward. What's stored may
    // come from another version (storage syncs across devices), so it's checked.
    const saved = props.saved;
    const span = validSpan(saved);
    if (span) {
      zoomer.transform(select(surface), spanView(span[0], span[1]));
      const id = saved?.selected;
      setSelected(typeof id === "string" ? lookup(id) : undefined);
    } else {
      zoomer.transform(select(surface), spanView(opening, domain[1]));
    }
    // Show it once that view is drawn (two frames: past this update and its
    // layout), so nothing slides or fades into place on the way in.
    const raf =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : (f: FrameRequestCallback) =>
            setTimeout(() => f(0), 16) as unknown as number;
    const caf =
      typeof cancelAnimationFrame === "function"
        ? cancelAnimationFrame
        : clearTimeout;
    let frame = raf(() => (frame = raf(() => setReady(true))));

    return () => {
      caf(frame);
      stopInertia();
      observer?.disconnect();
      surface.removeEventListener("wheel", onWheel);
      select(surface).on(".zoom", null);
    };
    // Set up once: the handlers read the latest values through `live`.
  }, []);

  // Keep zoom bounds in step with the pane.
  useEffect(() => {
    behavior.current
      ?.extent([
        [0, 0],
        [width, height],
      ])
      .translateExtent([
        [0, 0],
        [width, height],
      ]);
  }, [width, height]);

  // Remember where you are, a moment after you stop moving.
  const { onSave } = props;
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setTimeout(() => {
      const [start, end] = x.domain() as [number, number];
      onSave({
        span: [Math.round(start), Math.round(end)],
        ...(selected ? { selected: selected.id } : {}),
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [x, selected, ready, onSave]);

  // When the reader selects verses and nothing they mention is in view, bring
  // the busiest one into view (without selecting it).
  const mentionKey = [...mentioned].join(",");
  useEffect(() => {
    if (!ready || !mentioned.size) return;
    const shown = items.filter((i) => mentioned.has(i.id));
    if (!shown.length) return;
    const [start, end] = live.current.transform
      .rescaleX(live.current.base)
      .domain() as [number, number];
    if (shown.some((i) => i.end >= start && i.start <= end)) return;
    const target = shown[0]!; // items are heaviest first
    const mid = (target.start + target.end) / 2;
    const half = Math.max(45, (target.end - target.start) * 0.75);
    flyTo(mid - half, mid + half);
    // Only when the selection changes.
  }, [mentionKey, ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        !svg.current ||
        !behavior.current
      ) {
        return;
      }
      // With pages open over it, the keys are the page's (to scroll, say),
      // unless the timeline itself has focus.
      if (
        live.current.covered &&
        !(e.target instanceof Node && root.current?.contains(e.target))
      ) {
        return;
      }
      const step = live.current.width / 8 / live.current.transform.k;
      if (e.key === "Escape" && live.current.selected) setSelected(undefined);
      else if (e.key === "ArrowLeft")
        behavior.current.translateBy(select(svg.current), step, 0);
      else if (e.key === "ArrowRight")
        behavior.current.translateBy(select(svg.current), -step, 0);
      else if (e.key === "+" || e.key === "=") zoomBy(1.6);
      else if (e.key === "-") zoomBy(1 / 1.6);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // --- Selection card ----------------------------------------------------------

  const card = (() => {
    if (!selected) return undefined;
    const fallback = { left: width - CARD_W - 24, top: CARD_TOP };
    if (!focus) return fallback;
    const a = anchors.get(focus.id);
    if (!a) return fallback;
    // Beside the mark if there's room on either side; otherwise (a bar wider
    // than the pane) tucked into the top right.
    const [x0, x1, y] = a;
    const top = Math.max(CARD_TOP, Math.min(y - 120, height - STRIP - 290));
    if (x1 + 28 + CARD_W < width - 16) return { left: x1 + 28, top };
    if (x0 - 28 - CARD_W > 16) return { left: x0 - 28 - CARD_W, top };
    return fallback;
  })();
  const relatedPeople = (focus?.related ?? [])
    .map((id) => byId.get(id))
    .filter((i): i is TimelineItem => i?.kind === "person")
    .sort((a, b) => b.weight - a.weight);
  const relatedEvents = (focus?.related ?? []).filter(
    (id) => byId.get(id)?.kind === "event"
  ).length;

  const [viewStart, viewEnd] = x.domain() as [number, number];

  return (
    <div class={cx("timeline", "reveal", ready && "ready")} ref={root}>
      <svg
        class="veiled"
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        role="application"
        aria-label={t("timeline-label")}
        onClick={(e) => {
          const target = e.target as Element;
          if (target === svg.current || target.classList.contains("band")) {
            setSelected(undefined);
          }
        }}
      >
        <defs>
          <linearGradient
            id="tl-axis"
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2={width}
            y1="0"
            y2="0"
          >
            <stop offset="0" style="stop-color: var(--gold); stop-opacity: 0" />
            <stop offset="0.12" style="stop-color: var(--gold)" />
            <stop offset="0.88" style="stop-color: var(--gold)" />
            <stop offset="1" style="stop-color: var(--gold); stop-opacity: 0" />
          </linearGradient>
          {[
            ["tl-person", "--people"],
            ["tl-focus", "--accent"],
          ].map(([id, color]) => (
            <linearGradient id={id} key={id}>
              <stop
                offset="0"
                style={`stop-color: var(${color}); stop-opacity: 0.35`}
              />
              <stop offset="0.15" style={`stop-color: var(${color})`} />
              <stop offset="0.85" style={`stop-color: var(${color})`} />
              <stop
                offset="1"
                style={`stop-color: var(${color}); stop-opacity: 0.35`}
              />
            </linearGradient>
          ))}
          {/* An attested person's trace: no hard ends, since we don't know when they lived */}
          {[
            ["tl-trace", "--people"],
            ["tl-trace-focus", "--accent"],
          ].map(([id, color]) => (
            <linearGradient id={id} key={id}>
              <stop
                offset="0"
                style={`stop-color: var(${color}); stop-opacity: 0`}
              />
              <stop
                offset="0.3"
                style={`stop-color: var(${color}); stop-opacity: 0.7`}
              />
              <stop
                offset="0.7"
                style={`stop-color: var(${color}); stop-opacity: 0.7`}
              />
              <stop
                offset="1"
                style={`stop-color: var(${color}); stop-opacity: 0`}
              />
            </linearGradient>
          ))}
          <filter id="tl-glow" x="-20%" y="-300%" width="140%" height="700%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="tl-vignette" cx="0.5" cy="0.45" r="0.8">
            <stop
              offset="0.55"
              style="stop-color: var(--edge); stop-opacity: 0"
            />
            <stop offset="1" style="stop-color: var(--edge)" />
          </radialGradient>
          {eraTitles.map(({ p, a, b }) => (
            <clipPath id={`tl-clip-${p.id}`} key={p.id}>
              <rect x={a} y="0" width={b - a} height={height} />
            </clipPath>
          ))}
          <clipPath id="tl-above-axis">
            <rect x="0" y="0" width={width} height={axisY} />
          </clipPath>
        </defs>

        {/* Eras: alternating bands, a dotted edge, and the era's name writ large */}
        {eraTitles.map(({ p, n, a, b, left, size }) => (
          <g key={p.id}>
            <rect
              class={cx("band", n % 2 === 1 && "alt")}
              x={a}
              y="0"
              width={b - a}
              height={height}
            />
            <line
              class="era-edge"
              x1={x(p.start)}
              x2={x(p.start)}
              y1="16"
              y2={height - STRIP - 10}
            />
            {size >= 14 && (
              <g class="era" onClick={() => pickPeriod(p)}>
                <text
                  class="era-name"
                  clip-path={`url(#tl-clip-${p.id})`}
                  x={left - 4}
                  y={ERA_TOP + size * 0.55}
                  style={`font-size: ${size}px`}
                >
                  {p.name.toUpperCase()}
                </text>
                <text class="era-dates" x={left} y={ERA_TOP + size * 0.55 + 24}>
                  {formatSpan(t, p.start, p.end)}
                </text>
              </g>
            )}
          </g>
        ))}

        {/* The time axis */}
        <line
          x1="0"
          x2={width}
          y1={axisY}
          y2={axisY}
          stroke="url(#tl-axis)"
          stroke-width="1.5"
        />
        {ticks.map((year) => (
          <g key={year}>
            <line
              class="tick-mark"
              x1={x(year)}
              x2={x(year)}
              y1={axisY - 5}
              y2={axisY + 5}
            />
            <text class="tick" x={x(year)} y={axisY + 22} text-anchor="middle">
              {tickLabel(year)}
            </text>
          </g>
        ))}

        {/* Kingdoms: who sat on each throne, each king coloured by his house */}
        {trackView.map(({ k, box, reigns, labels }) => (
          <g class="kingdom" key={k.id}>
            {reigns.map((r) => {
              const b = reignBox(r, box);
              const w = kingWidth(r, k);
              return (
                <g
                  key={r.id}
                  class={cx(
                    "reign",
                    `tone-${r.tone}`,
                    r.sub > 0 && "sub",
                    tall(k) && "tall",
                    dimmed(r.id) && "dim",
                    focus?.id === r.id && "focus",
                    mentioned.has(r.id) && "mentioned"
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    pickTrack(r.id);
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "mouse") return;
                    const item = byId.get(r.id);
                    if (item) {
                      setHovered({
                        item,
                        x: e.offsetX,
                        y: b.y + b.h,
                        note: `${r.king} · ${r.note ?? r.house}`,
                      });
                    }
                  }}
                  onPointerLeave={() => setHovered(undefined)}
                >
                  {r.sub > 0 && (
                    <rect
                      class="hit"
                      x={b.x0}
                      y={b.y - 3}
                      width={b.w}
                      height={b.h + 6}
                    />
                  )}
                  <rect
                    class="block"
                    x={b.x0}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx={r.sub ? 1.5 : 2.5}
                  />
                  {!r.sub && b.w > w + 10 && (
                    <text
                      x={Math.max(b.x0 + 5, Math.min(6, b.x0 + b.w - 5 - w))}
                      y={b.y + b.h / 2 + (tall(k) ? 5 : 4)}
                    >
                      {r.king}
                    </text>
                  )}
                </g>
              );
            })}
            {labels.map((l) =>
              l.tone === -1 ? (
                <text
                  key={l.text + l.start}
                  class={cx("kingdom-name", dimmed(k.event) && "dim")}
                  x={l.x}
                  y={box.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    pickTrack(k.event);
                  }}
                >
                  {l.text}
                </text>
              ) : (
                <text
                  key={l.text + l.start}
                  class={cx("house", `tone-${l.tone}`, !!focus && "dim")}
                  x={l.x}
                  y={box.label}
                >
                  {l.text}
                </text>
              )
            )}
            {k.fate && x(k.end) + 8 < width && (
              <text class="fate" x={x(k.end) + 8} y={(box.y0 + box.y1) / 2 + 4}>
                {k.fate}
              </text>
            )}
          </g>
        ))}

        {/* Links from the selection to its connections */}
        {focus &&
          anchors.has(focus.id) &&
          (() => {
            const [fx0, fx1, fy] = anchors.get(focus.id)!;
            const fx = (Math.max(fx0, 0) + Math.min(fx1, width)) / 2;
            return focus.related.map((id) => {
              const anchor = anchors.get(id);
              if (!anchor) return null;
              const [tx0, , ty] = anchor;
              const tx =
                (Math.max(tx0, 0) + Math.min(anchor[1], tx0 + 60, width)) / 2;
              return (
                <path
                  key={id}
                  pathLength={1}
                  class={cx(
                    "link",
                    byId.get(id)?.kind === "event" && "to-event"
                  )}
                  d={`M${fx},${fy} C${fx},${(fy + ty) / 2} ${tx},${(fy + ty) / 2} ${tx},${ty}`}
                />
              );
            });
          })()}

        {/* Events above the axis, people below. Each item sits at its lane via a
            CSS transform, so a lane change on zoom glides rather than jumps.
            Events are clipped at the axis, so their stems can simply run long. */}
        {visible.map((placed, section) => (
          <g
            key={section}
            clip-path={section === 0 ? "url(#tl-above-axis)" : undefined}
          >
            {placed.map(({ item }) => {
              const [xs, xe, y] = anchors.get(item.id)!;
              const span = item.end > item.start;
              const isFocus = item === focus;
              return (
                <g
                  key={item.id}
                  class={cx(
                    "item",
                    item.kind,
                    dimmed(item.id) && "dim",
                    isFocus && "focus",
                    mentioned.has(item.id) && "mentioned"
                  )}
                  data-id={item.id}
                  style={`transform: translateY(${y}px)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelected(item);
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") {
                      setHovered({ item, x: e.offsetX, y });
                    }
                  }}
                  onPointerLeave={() => setHovered(undefined)}
                >
                  {item.kind === "event" ? (
                    <>
                      <line class="stem" x1={xs} x2={xs} y1="0" y2={axisY} />
                      <rect
                        class="hit"
                        x={xs - 8}
                        y="-22"
                        width={Math.max(xe - xs, labelWidth(item.name)) + 16}
                        height="30"
                      />
                      {span && (
                        <rect
                          class="bar"
                          x={xs}
                          y="-2.5"
                          width={xe - xs}
                          height="5"
                          rx="2.5"
                        />
                      )}
                      <circle class="dot" cx={xs} cy="0" r={dotRadius(item)} />
                      <text
                        class={cx(strong(item) && "strong")}
                        x={
                          span ? labelX(item, xs, xe) : xs + dotRadius(item) + 5
                        }
                        y={span ? -9 : 4}
                      >
                        {item.name}
                      </text>
                    </>
                  ) : !item.lifetime ? (
                    <>
                      {/* Lifespan unknown: a dot for each dated sighting on a faded trace */}
                      <rect
                        class="hit"
                        x={xs - FADE}
                        y="-20"
                        width={Math.max(
                          xe - xs + 2 * FADE,
                          labelWidth(item.name) + FADE
                        )}
                        height="30"
                      />
                      <rect
                        class="trace"
                        x={xs - FADE}
                        y="-1"
                        width={xe - xs + 2 * FADE}
                        height="2"
                        fill={`url(#${isFocus ? "tl-trace-focus" : "tl-trace"})`}
                      />
                      {(item.marks ?? [item.start]).map((year) => (
                        <circle
                          key={year}
                          class="sighting"
                          cx={x(year)}
                          cy="0"
                          r={dotRadius(item) - 0.5}
                        />
                      ))}
                      <text
                        class={cx(strong(item) && "strong")}
                        x={labelX(item, xs, xe)}
                        y="-9"
                      >
                        {item.name}
                      </text>
                    </>
                  ) : (
                    (() => {
                      const h = ribbon(item);
                      return (
                        <>
                          <rect
                            class="hit"
                            x={xs - 6}
                            y="-20"
                            width={
                              Math.max(xe - xs, labelWidth(item.name)) + 12
                            }
                            height="30"
                          />
                          <rect
                            class="ribbon"
                            x={xs}
                            y={-h / 2}
                            width={Math.max(6, xe - xs)}
                            height={h}
                            rx={h / 2}
                            style={
                              xe - xs > 40
                                ? `fill: url(#${isFocus ? "tl-focus" : "tl-person"})`
                                : ""
                            }
                            filter={isFocus ? "url(#tl-glow)" : undefined}
                          />
                          <text
                            class={cx(strong(item) && "strong")}
                            x={labelX(item, xs, xe)}
                            y={-h / 2 - 5}
                          >
                            {item.name}
                          </text>
                        </>
                      );
                    })()
                  )}
                </g>
              );
            })}
          </g>
        ))}

        {/* Overview strip: the whole story, with a window on what's in view */}
        <g
          class="strip"
          onPointerDown={onStrip}
          onPointerMove={onStrip}
          role="slider"
          aria-label={t("overview")}
          aria-valuenow={Math.round((viewStart + viewEnd) / 2)}
          tabIndex={-1}
        >
          <rect
            class="strip-hit"
            x={stripX - 8}
            y={stripY - 10}
            width={stripW + 16}
            height="40"
          />
          {periods.map((p, n) => (
            <rect
              key={p.id}
              class={cx("strip-era", n % 2 === 1 && "alt")}
              x={sx(p.start)}
              y={stripY}
              width={Math.max(0, sx(p.end) - sx(p.start) - 1.5)}
              height="18"
              rx="2"
            />
          ))}
          {density.map(([bx, count]) => (
            <rect
              key={bx}
              class="strip-bin"
              x={bx}
              y={stripY + 18 - Math.min(14, count * 1.3)}
              width="3"
              height={Math.min(14, count * 1.3)}
            />
          ))}
          <rect
            class="strip-window"
            x={Math.max(stripX, sx(viewStart))}
            y={stripY - 4}
            width={Math.max(
              4,
              Math.min(stripX + stripW, sx(viewEnd)) -
                Math.max(stripX, sx(viewStart))
            )}
            height="26"
            rx="4"
          />
          <text class="strip-label" x={stripX} y={stripY + 36}>
            {t("strip-start")}
          </text>
          <text
            class="strip-label"
            x={stripX + stripW}
            y={stripY + 36}
            text-anchor="end"
          >
            {t("strip-end")}
          </text>
        </g>

        <rect
          class="vignette"
          width={width}
          height={height}
          fill="url(#tl-vignette)"
        />
      </svg>

      {hovered && hovered.item !== focus && (
        <div
          class="tooltip"
          style={`left: ${hovered.x + 14}px; top: ${hovered.y + 10}px`}
        >
          <strong>{when(hovered.item)}</strong>
          <span>{hovered.note ?? hovered.item.name}</span>
        </div>
      )}

      {selected && card && (
        <div
          class={cx("card", folded && "folded")}
          key={selected.id}
          style={`left: ${card.left}px; top: ${card.top}px`}
          aria-live="polite"
        >
          <div class="card-buttons">
            <button
              type="button"
              class="fold"
              aria-label={t(folded ? "card-unfold" : "card-fold")}
              title={t(folded ? "card-unfold" : "card-fold")}
              aria-expanded={!folded}
              onClick={() => setFolded(!folded)}
            >
              <span class="material-symbols-outlined">keyboard_arrow_down</span>
            </button>
            <button
              type="button"
              class="close"
              aria-label={t("close")}
              onClick={() => setSelected(undefined)}
            >
              ×
            </button>
          </div>
          {folded ? (
            <button
              type="button"
              class="folded-title"
              onClick={() => setFolded(false)}
            >
              <strong>{selected.name}</strong>
              <span>
                {isItem(selected)
                  ? when(selected)
                  : formatSpan(t, selected.start, selected.end)}
              </span>
            </button>
          ) : isItem(selected) ? (
            <>
              <p class="kind">
                {selected.kind === "person"
                  ? t(selected.lifetime ? "kind-person" : "kind-person-unknown")
                  : t(`kind-${trackKind(selected.id)}`)}
              </p>
              <h2>{selected.name}</h2>
              <p class="when">
                {when(selected)}
                {selected.eras ? ` · ${selected.eras}` : ""}
              </p>
              {trackNote(selected.id) && (
                <p class="when throne">{trackNote(selected.id)}</p>
              )}
              {selected.summary && <p class="summary">{selected.summary}</p>}
              {relatedPeople.length > 0 && (
                <div class="chips">
                  <span class="label">
                    {t(
                      selected.kind === "person"
                        ? "chip-family"
                        : onTrack.get(selected.id)?.reign
                          ? "chip-king"
                          : "chip-people"
                    )}
                  </span>
                  {relatedPeople.slice(0, 5).map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      class="chip"
                      onClick={() => choose(p)}
                    >
                      {p.name}
                    </button>
                  ))}
                  {relatedPeople.length > 5 && (
                    <span class="more">
                      {t("more", { count: relatedPeople.length - 5 })}
                    </span>
                  )}
                </div>
              )}
              {relatedEvents > 0 && (
                <p class="events">
                  {t("events-on-timeline", { count: relatedEvents })}
                </p>
              )}
              <button
                type="button"
                class="open"
                onClick={() => props.onOpen(selected.id)}
              >
                {t(
                  selected.kind === "person"
                    ? "open-person"
                    : `open-${trackKind(selected.id)}`
                )}
              </button>
            </>
          ) : (
            <>
              <p class="kind">{t("kind-era")}</p>
              <h2>{selected.name}</h2>
              <p class="when">{formatSpan(t, selected.start, selected.end)}</p>
              {selected.summary && <p class="summary">{selected.summary}</p>}
            </>
          )}
        </div>
      )}

      <div class="corner">
        <p>{t("hint")}</p>
      </div>
      <div class="zoom-buttons" role="group" aria-label={t("zoom")}>
        <button
          type="button"
          class="icon-button"
          aria-label={t("zoom-out")}
          onClick={() => zoomBy(1 / 1.6)}
        >
          −
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label={t("zoom-in")}
          onClick={() => zoomBy(1.6)}
        >
          +
        </button>
      </div>
    </div>
  );
}
