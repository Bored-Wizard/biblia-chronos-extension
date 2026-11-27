import { afterEach, describe, expect, it } from "vitest";
import { createTestHost, type TestHost } from "seed-bible/extensions/testing";
import extension, { PANE_ID } from "./init";
import { VIEW_KEY } from "./views/ChronosPanel";
import { citeReference } from "./views/RecordView";
import manifest from "../extension.json";

const READING = [
  "reading:position",
  "reading:selection",
  "reading:navigate",
] as const;
const JOHN_3 = { translationId: "BSB", bookId: "JHN", chapterNumber: 3 };

function click(element: Element | null | undefined) {
  if (!element) throw new Error("Nothing to click");
  (element as HTMLElement).click();
}

function buttonWithText(root: Element, text: string) {
  return [...root.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text
  );
}

/** Lets Preact re-render after a state change or a click. */
async function settle(host: TestHost) {
  await host.flush();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Waits for something to show up, as the data loads asynchronously. */
async function waitFor<T>(
  host: TestHost,
  find: () => T | null | undefined,
  timeout = 10_000
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() - start > timeout) throw new Error("Timed out waiting");
    await settle(host);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function openPanel(state: Parameters<typeof createTestHost>[1] = {}) {
  const host = await createTestHost(extension, {
    granted: [...READING],
    state: { position: JOHN_3 },
    translations: manifest.translations,
    ...state,
  });
  const pane = await host.renderView("panel");
  // Shown once its first real view is laid out.
  await waitFor(host, () => pane.querySelector(".timeline.ready"));
  return { host, pane };
}

const recordTitle = (pane: Element) =>
  [...pane.querySelectorAll(".layer h1")].at(-1)?.textContent;

describe("biblia-chronos", () => {
  let host: TestHost;
  afterEach(() => host.dispose());

  it("opens its panel from a toolbar tool, reusing one pane", async () => {
    host = await createTestHost(extension, { granted: [...READING] });
    await host.ready;

    expect(host.tools.get("open")).toBeDefined();
    await host.selectTool("open");
    await host.selectTool("open");

    expect([...host.panes.values()]).toEqual([
      expect.objectContaining({
        paneId: expect.stringContaining(PANE_ID),
        view: "panel",
        options: expect.objectContaining({ placement: "side" }),
      }),
    ]);
  });

  it("draws the timeline: eras, the kingdoms track, people and events", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());

    const text = pane.querySelector(".timeline")!.textContent ?? "";
    // It opens on Abraham onward.
    expect(text).toContain("PATRIARCHS");
    expect(text).toContain("Abraham");
    expect(text).toContain("JUDAH");
    expect(
      pane.querySelectorAll(".timeline .item.event").length
    ).toBeGreaterThan(0);
    expect(
      pane.querySelectorAll(".timeline .item.person").length
    ).toBeGreaterThan(0);
    // Data names aren't escaped.
    expect(text).not.toContain("&amp;");
  });

  it("lists and highlights who and what the selected verses mention", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    expect(pane.querySelector(".mentions")).toBeNull();

    await host.setState({ selection: [{ ...JOHN_3, verse: 1 }] });
    const mentions = await waitFor(host, () => pane.querySelector(".mentions"));
    expect(mentions.textContent).toContain("Mentioned in John 3:1");
    expect(buttonWithText(mentions, "Nicodemus")).toBeDefined();
    expect(buttonWithText(mentions, "Jesus and Nicodemus")).toBeDefined();
    // On the timeline, they're always given a lane and marked.
    const marked = [...pane.querySelectorAll(".timeline .mentioned")].map(
      (el) => el.getAttribute("data-id")
    );
    expect(marked).toContain("nicodemus_2204");
    expect(marked).toContain("jesus-and-nicodemus");

    // Picking one shows it on the timeline.
    click(buttonWithText(mentions, "Nicodemus"));
    const card = await waitFor(host, () =>
      pane.querySelector(".timeline .card")
    );
    expect(card.querySelector("h2")?.textContent).toBe("Nicodemus");
  });

  it("minimizes the card to its title, and keeps it so between selections", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    await host.setState({ selection: [{ ...JOHN_3, verse: 1 }] });
    const mentions = await waitFor(host, () => pane.querySelector(".mentions"));
    click(buttonWithText(mentions, "Nicodemus"));
    const card = () => pane.querySelector(".timeline .card")!;
    await waitFor(host, () => card());

    click(card().querySelector('[aria-label="Minimize"]'));
    await settle(host);
    expect(card().classList).toContain("folded");
    expect(card().querySelector(".summary, .open")).toBeNull();
    expect(card().querySelector(".folded-title")?.textContent).toContain(
      "Nicodemus"
    );

    // Choosing something else keeps it small.
    click(buttonWithText(mentions, "Jesus and Nicodemus"));
    await waitFor(host, () =>
      card().querySelector(".folded-title")?.textContent?.includes(
        "Jesus and Nicodemus"
      )
    );

    // Its title, or the button, brings it back.
    click(card().querySelector(".folded-title"));
    await settle(host);
    expect(card().classList).not.toContain("folded");
    expect(card().querySelector("h2")?.textContent).toBe("Jesus and Nicodemus");
    expect(card().querySelector('[aria-label="Minimize"]')).not.toBeNull();
  });

  it("opens a record from the timeline and takes the reader to its references", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    await host.setState({ selection: [{ ...JOHN_3, verse: 1 }] });
    click(
      await waitFor(host, () =>
        buttonWithText(pane.querySelector(".mentions")!, "Nicodemus")
      )
    );
    click(
      await waitFor(host, () => pane.querySelector(".timeline .card .open"))
    );

    await waitFor(host, () => recordTitle(pane) === "Nicodemus");
    // His verses in the chapter being read are marked.
    expect(pane.querySelector('[data-ref="John 3:1"]')?.classList).toContain(
      "here"
    );

    click(pane.querySelector('[data-ref="John 19:39"]'));
    await settle(host);
    expect(host.opened).toEqual([{ bookId: "JHN", chapter: 19, verse: 39 }]);
  });

  it("stacks record pages, and goes back", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());

    const search = pane.querySelector<HTMLInputElement>(".search-field input")!;
    search.value = "abraham";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    click(await waitFor(host, () => pane.querySelector(".suggestions li")));
    // Abraham is on the timeline, so search shows him there.
    const card = await waitFor(host, () =>
      pane.querySelector(".timeline .card")
    );
    expect(card.querySelector("h2")?.textContent).toBe("Abraham");

    click(card.querySelector(".open"));
    await waitFor(host, () => recordTitle(pane) === "Abraham");
    click(buttonWithText(pane.querySelector(".layer .relations")!, "Isaac"));
    await waitFor(host, () => recordTitle(pane) === "Isaac");
    expect(pane.textContent).toContain("Line of descent");

    click(pane.querySelector('.layer:last-child [aria-label="Back"]'));
    await waitFor(host, () => recordTitle(pane) === "Abraham");
  });

  it("opens places from search as pages, with Easton's citations going to the reader", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());

    const search = pane.querySelector<HTMLInputElement>(".search-field input")!;
    search.value = "jerusalem";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(host, () => pane.querySelector(".suggestions li"));
    search.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );

    await waitFor(host, () => recordTitle(pane) === "Jerusalem");
    expect(pane.textContent).toContain("Easton's Bible Dictionary");
    click(pane.querySelector(".layer .prose .cite"));
    await settle(host);
    expect(host.opened).toHaveLength(1);
    expect(host.opened[0]).toMatchObject({
      bookId: expect.any(String),
      chapter: expect.any(Number),
    });
  });

  it("remembers where you were, and comes back to it", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    // Kept a moment after the view settles: the years in view.
    const saved = await waitFor(host, () => host.storage.get(VIEW_KEY));
    expect(saved).toEqual({ span: [expect.any(Number), expect.any(Number)] });
    host.dispose();

    host = await createTestHost(extension, {
      granted: [...READING],
      state: { position: JOHN_3 },
      translations: manifest.translations,
    });
    host.storage.set(VIEW_KEY, { span: [-1060, -960], selected: "david_994" });
    pane = await host.renderView("panel");
    await waitFor(host, () => pane.querySelector(".timeline.ready"));
    const card = await waitFor(host, () =>
      pane.querySelector(".timeline .card")
    );
    expect(card.querySelector("h2")?.textContent).toBe("David");
    expect(pane.querySelector(".timeline")?.textContent).toContain("Solomon");
  });

  it("opens on Abraham onward when the saved view isn't one it can use", async () => {
    host = await createTestHost(extension, {
      granted: [...READING],
      state: { position: JOHN_3 },
      translations: manifest.translations,
    });
    host.storage.set(VIEW_KEY, { selected: "abraham_58" });
    const pane = await host.renderView("panel");
    await waitFor(host, () => pane.querySelector(".timeline.ready"));
    expect(pane.querySelector(".timeline")?.textContent).toContain(
      "PATRIARCHS"
    );
  });

  it("leaves the timeline where it is while a page over it has the keys", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    const span = () => (host.storage.get(VIEW_KEY) as { span: number[] }).span;
    const start = (await waitFor(host, () => host.storage.get(VIEW_KEY)))
      ? span()
      : [];
    const press = () =>
      pane.ownerDocument.body.dispatchEvent(
        // It opens at the end of the timeline, so this way it can move.
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })
      );

    click(pane.querySelector('.chronos-bar [aria-label="About"]'));
    await waitFor(host, () => pane.querySelector(".layer"));
    press();
    await new Promise((resolve) => setTimeout(resolve, 900));
    await settle(host);
    expect(span()).toEqual(start);

    // With the page closed, the same key moves it.
    click(pane.querySelector('.layer [aria-label="Close"]'));
    await waitFor(host, () => !pane.querySelector(".layer"));
    press();
    await waitFor(host, () => span()[0] !== start[0]);
  }, 15_000);

  it("shows a page's record on the timeline, its card minimized in a narrow pane", async () => {
    const original = globalThis.matchMedia;
    let narrow = true;
    globalThis.matchMedia = ((query: string) => ({
      matches: query.includes("max-width") && narrow,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof matchMedia;
    try {
      let pane: HTMLElement;
      ({ host, pane } = await openPanel());
      const card = () => pane.querySelector(".timeline .card");
      const fromPage = async () => {
        const search = pane.querySelector<HTMLInputElement>(
          ".search-field input"
        )!;
        search.value = "abraham";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        click(await waitFor(host, () => pane.querySelector(".suggestions li")));
        click(await waitFor(host, () => card()?.querySelector(".open")));
        await waitFor(host, () => recordTitle(pane) === "Abraham");
        click(buttonWithText(pane, "Show on the timeline"));
        await waitFor(host, () => !pane.querySelector(".layer"));
      };

      await fromPage();
      expect(card()?.classList).toContain("folded");
      expect(card()?.textContent).toContain("Abraham");

      // Wide, the card has room beside it and stays as it is.
      click(card()?.querySelector(".folded-title"));
      narrow = false;
      await fromPage();
      expect(card()?.classList).not.toContain("folded");
    } finally {
      globalThis.matchMedia = original;
    }
  }, 15_000);

  it("names a selection of separate verses without making them a range", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    await host.setState({
      selection: [
        { ...JOHN_3, verse: 18 },
        { ...JOHN_3, verse: 16 },
        { ...JOHN_3, verse: 1 },
        { ...JOHN_3, verse: 2 },
      ],
    });
    const mentions = await waitFor(host, () => pane.querySelector(".mentions"));
    expect(mentions.textContent).toContain("John 3:1–2, 16, 18");
  });

  it("credits its sources with their addresses on the About page", async () => {
    let pane: HTMLElement;
    ({ host, pane } = await openPanel());
    click(pane.querySelector('.chronos-bar [aria-label="About"]'));
    const credits = await waitFor(host, () => pane.querySelector(".credits"));
    // The frame can't open other pages, so nothing is a link.
    expect(credits.querySelector("a")).toBeNull();
    const urls = [...credits.querySelectorAll(".url")].map((u) => u.textContent);
    expect(urls).toEqual([
      "https://github.com/jamers99/biblia-chronos",
      expect.stringContaining("github.com/jamers99/biblia-chronos/tree/"),
    ]);
  });
});

describe("citeReference", () => {
  const exodus = { name: "Exodus" };
  it("names a citation by what it points at", () => {
    expect(citeReference({ book: exodus, chapter: 4, start: 14 })).toBe(
      "Exodus 4:14"
    );
    expect(
      citeReference({ book: exodus, chapter: 4, start: 27, end: 30 })
    ).toBe("Exodus 4:27–30");
    expect(citeReference({ book: exodus, chapter: 20 })).toBe("Exodus 20");
  });
});
