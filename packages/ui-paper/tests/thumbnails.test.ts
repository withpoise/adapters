// Thumbnails of declared Paper designs: screenshots only when configured,
// reduced with the box filter, and never part of a digest.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { discover } from "../src/adapter.ts";
import { parsePaperAdapterConfig } from "../src/config.ts";
import { artboard, desktop, fixture, mobile, scope, shot } from "./fixtures.ts";

const mapping = { kind: "screens", members: [{ key: "login", title: "Login", route: "/login", paper: { desktop: "4-0", mobile: "5-0" } }] };
const nodes = () => ({
  "4-0": artboard(130, 90, "#f2f4f6", shot(130, 90, [242, 244, 246], 1)),
  "5-0": artboard(34, 70, "#000000", shot(34, 70, [0, 0, 0], 1)),
});

function withoutThumbnails(inventory: { members: { designs: Record<string, { thumbnail?: unknown }> }[] }) {
  return JSON.parse(
    JSON.stringify({
      ...inventory,
      members: inventory.members.map((member) => ({ ...member, designs: Object.fromEntries(Object.entries(member.designs).map(([variant, design]) => [variant, { ...design, thumbnail: undefined }])) })),
    }),
  );
}

// @verifies scn.designcoveragedata.f945efbc05c2.unit.2
test("attaches thumbnails from Paper's screenshots only when configured, outside every digest", async () => {
  const thumbnailed = fixture(mapping, nodes());
  thumbnailed.options.config = parsePaperAdapterConfig({ thumbnails: { width: 64 } }, {});
  const digest = thumbnailed.paper.digest(["4-0", "5-0"]);
  const request = { schemaVersion: 1 as const, operation: "discover" as const, revision: "r", scopes: [scope("surface-set", [desktop, mobile], digest)] };
  await discover(request, thumbnailed.options);
  const plain = fixture(mapping, nodes());
  await discover(request, plain.options);
  assert.deepEqual(
    thumbnailed.paper.calls.filter((call) => call.startsWith("screenshot")),
    ["screenshot 01FAKEPAPERFILE00000000000 4-0 @1", "screenshot 01FAKEPAPERFILE00000000000 5-0 @1"],
  );
  assert.deepEqual(
    plain.paper.calls.filter((call) => call.startsWith("screenshot")),
    [],
  );
  const withThumbnails = JSON.parse(readFileSync(path.join(thumbnailed.root, "artifacts/ui/inventories/scope.json"), "utf8"));
  const bare = JSON.parse(readFileSync(path.join(plain.root, "artifacts/ui/inventories/scope.json"), "utf8"));
  for (const variant of ["desktop", "mobile"]) {
    const thumbnail = withThumbnails.members[0].designs[variant].thumbnail;
    assert.match(thumbnail.ref, /^artifacts\/ui\/thumbnails\//);
    const image = PNG.sync.read(readFileSync(path.join(thumbnailed.root, thumbnail.ref)));
    assert.ok(image.width <= 64);
    assert.deepEqual([thumbnail.width, thumbnail.height], [image.width, image.height]);
  }
  assert.deepEqual(withoutThumbnails(withThumbnails), withoutThumbnails(bare));
});
