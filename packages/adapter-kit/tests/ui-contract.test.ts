import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { pngSize, readUiRequest, requestPath, sha256Digest, writeJson, writeMedia } from "../src/index.ts";

const root = mkdtempSync(path.join(tmpdir(), "adapter-kit-ui-"));
after(() => {
  rmSync(root, { recursive: true, force: true });
});

function request(value: object): string {
  const file = path.join(root, `request-${String(Math.random()).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(value));
  return file;
}

test("finds the request Stele passes", () => {
  assert.equal(requestPath(["--request", "r.json"], {}), "r.json");
  assert.equal(requestPath([], { STELE_UI_REQUEST: "s.json" }), "s.json");
  assert.throws(() => requestPath([], {}), /usage/);
});

// @verifies scn.adapterkit.1b93617ca5ae.unit
test("refuses a request it cannot answer", () => {
  assert.throws(() => readUiRequest(root, request({ schemaVersion: 2, operation: "discover", scopes: [] })), /schemaVersion 2/);
  assert.throws(() => readUiRequest(root, request({ schemaVersion: 1, operation: "render", scopes: [] })), /unknown/);
  assert.throws(
    () => readUiRequest(root, request({ schemaVersion: 1, operation: "discover", scopes: [{ id: "ui.a.000000000000" }] })),
    /no inventory path/,
  );
  assert.throws(() => readUiRequest(root, request({ schemaVersion: 1, operation: "capture", scopes: [] })), /no outputDir/);
});

test("writes media references relative to the root with PNG dimensions", () => {
  const png = Buffer.alloc(24);
  png.write("\x89PNG", 0, "latin1");
  png.writeUInt32BE(390, 16);
  png.writeUInt32BE(844, 20);
  assert.deepEqual(pngSize(png), { width: 390, height: 844 });
  assert.throws(() => pngSize(Buffer.from("GIF89a")), /not a PNG/);
  const reference = writeMedia(root, "artifacts/ui/a/expected.png", png, "image/png", { metric: "m" });
  assert.deepEqual(reference, {
    ref: "artifacts/ui/a/expected.png",
    digest: sha256Digest(png),
    mediaType: "image/png",
    bytes: 24,
    width: 390,
    height: 844,
    metric: "m",
  });
  const recording = writeMedia(root, "artifacts/ui/a/flow.webm", Buffer.from([1, 2]), "video/webm", { durationMs: 5 });
  assert.equal(recording.width, undefined);
  writeJson(root, "artifacts/ui/a/result.json", { ok: true });
});
