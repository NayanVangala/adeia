import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Copies the site into the Next.js app's public directory.
 *
 * `dashboard/page.ts` does `@import url("/styles/tokens.css")` so that the
 * dashboard cannot drift from the rest of Adeia — one file decides every
 * ground, mark and ink, and a contrast ratio verified once stays verified.
 * That worked when one process served both the marketing pages and the
 * dashboard. It no longer does: the ten static pages are on a CDN and the
 * deployed function never sees a request for a stylesheet.
 *
 * So the file is copied rather than duplicated. `src/frontend/styles/tokens.css`
 * stays the only version anybody edits; this runs before `next dev` and
 * `next build`, and the copy under `public/` is generated and gitignored.
 *
 * The alternative — pointing the import at https://adeia.xyz — would make the
 * dashboard's appearance depend on a second origin being up, and would render
 * it unstyled while developing offline.
 */

const root = new URL("../", import.meta.url);

/* The whole site now, not just what the dashboard borrows: app.adeia.xyz
   answers its own root with the landing desk, so a visitor only meets the
   sign-in screen when they open the dashboard. One source, copied at build.
   Dot-folders, local databases and the CDN's redirect files stay behind. */
const SKIP = /(^|\/)(\.[^/]*|[^/]*\.db|_headers|_redirects)$/;
const from = fileURLToPath(new URL("src/frontend/", root));
cpSync(from, fileURLToPath(new URL("src/web/public/", root)), {
  recursive: true,
  filter: (src) => !SKIP.test(src.slice(from.length - 1)),
});

console.log(`[adeia] synced the site into src/web/public/`);
