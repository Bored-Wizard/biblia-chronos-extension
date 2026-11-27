# Biblia Chronos for Seed Bible

A Seed Bible extension that brings
[Biblia Chronos](https://github.com/jamers99/biblia-chronos) (its
[site](https://biblia-chronos-vertical.netlify.app/)) into a pane beside the
reader: the story of Scripture on a zoomable timeline, with a page for every
person, place, and event. (HelloAOLab/seed-bible#2238)

## What it does

A **Biblia Chronos** tool in the reader's toolbar (on a phone, under
**More**) opens a side pane with:

- **The timeline**, Creation to the early church: era names writ large,
  events above a gold axis and people's lives below it, and the kingdoms
  track (the united monarchy forking into Israel and Judah, each king
  coloured by his ruling house). Scroll or pinch to zoom, drag to move, and
  use the overview strip at the bottom to jump. Select anyone to light up
  their family and events and see a summary card; minimize the card to its
  title to see those links behind it (in a narrow pane it covers them).
- **Record pages** for people, events (including reigns and kingdoms),
  places, and groups: dates and eras, family and connections, the line of
  descent and descendants, a kingdom's line of kings, the Easton's Bible
  Dictionary entry, and every verse about them. Links stack pages as panels
  over the timeline; Back or Esc closes the top one.
- **Search** across people, places, events, groups, and eras ("/" focuses
  it). Anything on the timeline is shown there; anything else opens its page.

The pane and the reader talk to each other both ways:

- **Reader → pane.** Select verses and the pane lists who and what they
  mention (people, events, places, groups), highlights them on the timeline
  (always giving them a lane), and brings them into view if none is.
  References in the chapter you're reading are marked on record pages.
- **Pane → reader.** Select a reference, in a page's "In Scripture" list or
  in its Easton's entry, and the reader goes there.

The timeline remembers where you were (`sb.storage`), and follows Seed
Bible's light or dark theme.

### Permissions

All three are required, since the pane is built around them:

| Permission          | Used for                                               |
| ------------------- | ------------------------------------------------------ |
| `reading:position`  | Marking references in the chapter being read.          |
| `reading:selection` | Highlighting who and what the selected verses mention. |
| `reading:navigate`  | Going to a reference selected in the pane.             |

It contacts no servers: the data is bundled (the bundle is about 780 KB
gzipped, nearly all of it data). It's bundled as text and parsed only when
the pane opens, so the extension's background frame doesn't pay for it.

### How it's ported

Biblia Chronos is an Astro site with Svelte islands; the extension build is
Preact-only, so its UI is ported to Preact and its logic to TypeScript
modules, each crediting the file it comes from:

| Here                     | From Biblia Chronos                                     |
| ------------------------ | ------------------------------------------------------- |
| `src/chronos/`           | `src/lib/` (chronology, format, timeline, kingdoms, scripture, citations, search, inertia) |
| `src/views/Timeline.tsx` | `src/components/Timeline.svelte`                        |
| `src/views/RecordView.tsx` | `src/pages/*/[id].astro` and the components they use  |
| `src/views/Search.tsx`   | `src/components/SiteSearch.astro`, `src/lib/combobox.ts` |
| `src/views/ChronosPanel.tsx` | `src/components/Layers.astro` (the panel stack)     |
| `src/styles/`            | `src/styles/global.css` and the components' styles      |

Not ported (yet): the story map, the kings list page, Connections, and the
"how we know" evidence and review tools. Links that went to Bible.com open
in the reader instead, and the UI's words go through `extension.json`'s
translations.

### The data

`src/data/chronos.json` is built from Biblia Chronos' data (its seed data
imported from Theographic, with its hand-authored eras, kingdoms, and
corrections layered on top) by `scripts/build-data.mjs`, at a pinned commit,
and checked in so building doesn't need it:

```sh
node scripts/build-data.mjs                     # downloads the pinned commit
node scripts/build-data.mjs path/to/biblia-chronos   # a local checkout
```

Each verse is stored as one number (`book * 1_000_000 + chapter * 1_000 +
verse`), runs of verses as `[first, last]`, and the links between records as
one flat list of numbers. `src/chronos/data.ts` indexes it when the pane
opens. To take a newer Biblia Chronos, change `COMMIT` in the script and
re-run it.

Biblia Chronos' code is by James Esh (MIT). Its data derives from
[Theographic Bible Metadata](https://github.com/robertrouse/theographic-bible-metadata)
by Robert Rouse, with additions by the Biblia Chronos editors, licensed
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/);
descriptions quote Easton's Bible Dictionary (1897, public domain). The
pane credits them on its About page.

## How it's built

`create-seed-bible-extension` scaffolded this project.

It's a **sandboxed** extension: Seed Bible runs it in its own iframe,
isolated from the app, and it reaches the app only through the `sb` object
in `src/init.tsx`. Every call is checked against the permissions in
`extension.json`, which the user approves when they install it.

## Commands

- `npm run dev`: builds the extension, serves it locally, and runs a real
  Seed Bible that offers to install it. Changes are rebuilt as you save;
  reload the page to pick them up. It runs the newest Seed Bible release
  matching the `seed-bible` version in `package.json`. The first run of each
  version clones and installs it into a local cache (this can take a few
  minutes); later runs reuse it. Pass `--seed-bible-version <version|branch>`
  (e.g. `develop`) to run a different one, or `--repo <path>` to use an
  existing seed-bible checkout.
- `npm run check`: type-checks the code, and checks `extension.json`: that
  Seed Bible would install it, that it declares every permission the code
  uses, and (as warnings) that it doesn't ask for any it doesn't use.
- `npm run lint` / `npm run lint:fix`: lint with ESLint.
- `npm run test`: runs the tests with Vitest. `src/init.test.tsx` shows how
  to use `createTestHost` from `seed-bible/extensions/testing`, which runs
  the extension against a stand-in for Seed Bible.
- `npm run build`: checks, tests, and builds the single-file bundle Seed
  Bible loads, in `dist/standalone/`.
- `npm run package`: checks, tests, builds, and writes `dist/site/`: the
  files to host yourself (see "Hosting it" below).
- `npm run publish`: builds, uploads the bundle and a small manifest
  describing it (an `ExtensionSet`), and prints that manifest's link. Anyone
  can paste the link into Seed Bible's Settings > Extensions > "Add
  extensions from a link" to install it. The link stays the same each time
  you publish, so people who installed it get new versions automatically.
  The first run prompts you to log in
  once (an email and the code it sends you) and prints a
  `SEED_BIBLE_RECORD_KEY` to save for non-interactive publishes after that
  (e.g. in CI); treat it like a password. Pass `--dry-run` to see the
  manifest without uploading anything.

Replace `npm run` with `pnpm run` or `yarn run` if you use a different
package manager; every command works the same way with any of them.

## Hosting it

`npm run package` writes `dist/site/`, a folder of static files that works
from any static host, at any address:

- the bundle, named by its hash, so browsers can cache it for good;
- `extension-set.json`, the link Seed Bible installs from;
- `index.html`, a page with an "Install in Seed Bible" button;
- `_headers` and `.nojekyll`, so each host serves the files the way Seed
  Bible needs.

Then pick a host:

- **GitHub Pages**: push this project to GitHub, and in the repository's
  Settings > Pages set "Source" to "GitHub Actions". The workflow in
  `.github/workflows/deploy-pages.yml` packages and publishes the extension
  on every push to `main`, at `https://<user>.github.io/<repository>/`.
- **Cloudflare Pages**: `npm run deploy:cloudflare-pages`. The first run asks
  you to log in to Cloudflare and creates a project named after the
  extension.
- **Cloudflare Workers**: `npm run deploy:cloudflare-workers`, which uses
  `wrangler.jsonc`.
- **Anywhere else**: upload `dist/site/` as it is. The host has to let other
  sites fetch the files (send `Access-Control-Allow-Origin: *`); `_headers`
  takes care of that on Cloudflare and Netlify, and GitHub Pages does it
  already.

Share the hosted page, or its `extension-set.json` link. People who
installed the extension get each new upload the next time they open Seed
Bible.

## Permissions

List what the extension can't work without under `permissions`, and what
only some features need under `optionalPermissions`, then ask for those with
`sb.permissions.request(...)` when the feature is used. Some permissions,
such as writing the user's highlights, can only ever be optional. `npm run
check` tells you if one is in the wrong list. List every host the extension
contacts under `network`.

Bump `version` in `extension.json` when you publish a new release. Users
are asked again only if a new version needs more than they already allowed.

## Learn more

See `docs/extension-api.md` in the
[seed-bible repository](https://github.com/HelloAOLab/seed-bible) for the
reference to every `sb` call, `docs/developer-guide.md` for how extensions
work and a tour of the API by example, and `docs/extension-security.md` for how the sandbox works.
