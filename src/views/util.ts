import type { T } from "../chronos/format";
import type { Reign } from "../chronos/kingdoms";

/** Class names, leaving out the falsy ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

// What to say about an unusual reign: the editors' note, or else, for a reign
// drawn under another, that the overlap is only in the dates. Scripture may
// not say they reigned together (Ahaziah and Joram of Israel).
export const reignNote = (t: T, r: Reign): string | undefined =>
  r.note ??
  (r.alongside ? t("overlaps-reign", { king: r.alongside }) : undefined);
