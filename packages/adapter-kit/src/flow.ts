// What a flow's design says about its order, for any design provider: the
// frames of a canvas in reading order, and one checkpoint order for a flow
// whose variants each have their own board.

/** A frame on a canvas: its ID and its absolute box. */
export interface CanvasBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function byId(a: CanvasBox, b: CanvasBox): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The boxes in reading order: sorted by top edge, then left edge, then ID,
 * grouped into rows (a box joins the current row while its top edge is above
 * the vertical centre of the row's first box), rows top to bottom, and each
 * row left to right, then top to bottom, then by ID.
 *
 * @implements req.designflows.e090fe6590c6
 */
export function readingOrder<T extends CanvasBox>(boxes: readonly T[]): T[] {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x || byId(a, b));
  const rows: T[][] = [];
  for (const box of sorted) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row !== undefined && first !== undefined && box.y < first.y + first.height / 2) {
      row.push(box);
    } else {
      rows.push([box]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x || a.y - b.y || byId(a, b)));
}

/** One variant's checkpoints, in the order its design shows them. */
export interface VariantOrder {
  variant: string;
  keys: readonly string[];
}

/**
 * One order for a flow whose variants order their checkpoints separately.
 * The first variant sets the order; each later one inserts the checkpoints
 * it adds right after their predecessor in that variant, or first when they
 * have none. Two variants that order shared checkpoints differently throw,
 * naming both variants and both checkpoints.
 *
 * @implements req.designflows.aa4e2736cff6
 */
export function alignFlow(orders: readonly VariantOrder[]): string[] {
  const result: string[] = [];
  const placedBy = new Map<string, string>();
  for (const { variant, keys } of orders) {
    const shared = keys.filter((key) => placedBy.has(key));
    for (let index = 1; index < shared.length; index += 1) {
      const before = shared[index - 1] ?? "";
      const after = shared[index] ?? "";
      if (result.indexOf(before) > result.indexOf(after)) {
        const other = placedBy.get(before) === variant ? (placedBy.get(after) ?? "") : (placedBy.get(before) ?? "");
        throw new Error(`variants ${other} and ${variant} order checkpoints ${before} and ${after} differently`);
      }
    }
    let previous: string | undefined;
    for (const key of keys) {
      if (!placedBy.has(key)) {
        result.splice(previous === undefined ? 0 : result.indexOf(previous) + 1, 0, key);
        placedBy.set(key, variant);
      }
      previous = key;
    }
  }
  return result;
}
