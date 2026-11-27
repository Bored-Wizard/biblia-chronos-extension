import { defineExtension } from "seed-bible/extensions";
import { ChronosPanel } from "./views/ChronosPanel";

/** One pane, reused each time the tool is selected. */
export const PANE_ID = "chronos";

const TITLE = { key: "tool-title", defaultValue: "Biblia Chronos" };

// Biblia Chronos (https://github.com/jamers99/biblia-chronos) in a pane beside
// the reader: the story of Scripture on a zoomable timeline, with a page for
// every person, place, and event.
//
// It talks with the reader both ways:
// - reader → panel: the verses the user selects (`reading:selection`) are
//   matched against who and what they mention, which the panel lists and
//   highlights on the timeline; the chapter being read (`reading:position`)
//   marks its references on record pages.
// - panel → reader: selecting a reference moves the reader there
//   (`reading:navigate`).
export default defineExtension({
  main: async (sb) => {
    await sb.tools.registerToolbarTool({
      id: "open",
      title: TITLE,
      icon: { material: "timeline" },
      onSelect: async () => {
        await sb.panes.open({
          id: PANE_ID,
          view: "panel",
          placement: "side",
          title: TITLE,
          // Wide enough for the timeline's cards and panels beside it, where
          // the app has the room.
          width: 720,
        });
      },
    });
  },

  views: {
    panel: ChronosPanel,
  },
});
