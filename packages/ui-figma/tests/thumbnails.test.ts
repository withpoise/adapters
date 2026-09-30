// Thumbnails of declared designs: fetched only when configured, no wider than
// asked, and never part of a digest.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { discover } from "../src/adapter.ts";
import { designFixture, desktop, frameNode, mobile, scope, solid } from "./fixtures.ts";

const mapping = { kind: "screens", members: [{ key: "login", title: "Login", route: "/login", figma: { desktop: "2:2", mobile: "2:3" } }] };
const documents = [
  { ...frameNode("2:2", "Login desktop", 0, 0), absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 1000 } },
  { ...frameNode("2:3", "Login mobile", 0, 0), absoluteBoundingBox: { x: 0, y: 0, width: 375, height: 812 } },
];
const renders = { "2:2": solid(130, 90, [245, 246, 247]), "2:3": solid(34, 70, [0, 0, 0]) };

function withoutThumbnails(inventory: { members: { designs?: Record<string, { thumbnail?: unknown }> }[] }) {
  return {
    ...inventory,
    members: inventory.members.map((member) => ({
      ...member,
      designs: Object.fromEntries(Object.entries(member.designs ?? {}).map(([variant, design]) => [variant, { ...design, thumbnail: undefined }])),
    })),
  };
}

// @verifies scn.designcoveragedata.f945efbc05c2.unit
test("attaches thumbnails no wider than configured only when configured, outside every digest", async () => {
  const request = { schemaVersion: 1 as const, operation: "discover" as const, revision: "r", scopes: [scope("surface-set", [desktop, mobile])] };
  const withThumbnails = designFixture(mapping, documents, renders, { thumbnails: { width: 64 } });
  await discover(request, withThumbnails.options);
  const plain = designFixture(mapping, documents, renders);
  await discover(request, plain.options);
  const thumbnailed = JSON.parse(readFileSync(path.join(withThumbnails.root, "artifacts/ui/inventories/scope.json"), "utf8"));
  const bare = JSON.parse(readFileSync(path.join(plain.root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.deepEqual(
    withThumbnails.figmaCalls.filter((call) => call.kind === "renders").map((call) => [call.ids, call.scale]),
    [
      [["2:2"], 0.04],
      [["2:3"], 0.17],
    ],
  );
  assert.deepEqual(
    plain.figmaCalls.filter((call) => call.kind === "renders"),
    [],
  );
  for (const variant of ["desktop", "mobile"]) {
    const thumbnail = thumbnailed.members[0].designs[variant].thumbnail;
    assert.match(thumbnail.ref, /^artifacts\/ui\/thumbnails\/ui\.designsystem\.0a1b2c3d4e5f\/login\.(desktop|mobile)\.png$/);
    assert.equal(thumbnail.mediaType, "image/png");
    const image = PNG.sync.read(readFileSync(path.join(withThumbnails.root, thumbnail.ref)));
    assert.ok(image.width <= 64);
    assert.deepEqual([thumbnail.width, thumbnail.height], [image.width, image.height]);
    assert.equal(bare.members[0].designs[variant].thumbnail, undefined);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(withoutThumbnails(thumbnailed))), JSON.parse(JSON.stringify(withoutThumbnails(bare))));
});
