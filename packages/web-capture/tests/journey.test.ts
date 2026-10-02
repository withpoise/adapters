import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { type ImplementationRenderer, JourneyError, type JourneyStep, recordJourney } from "../src/capture.ts";
import { parseWebCaptureConfig } from "../src/config.ts";
import { Renderer } from "../src/render.ts";

const steps: JourneyStep[] = [
  { key: "cart", route: "/cart", ready: "main" },
  { key: "payment", route: "/pay", ready: "#paid" },
  { key: "receipt", route: "/receipt", ready: "main" },
];
const environment = { viewport: { width: 400, height: 300 } };
const config = parseWebCaptureConfig({ appUrl: "http://app" }, {}, "adapter.json");

function fakeJourney(walk: (steps: readonly JourneyStep[]) => Promise<{ video: Buffer; durationMs: number }>): ImplementationRenderer {
  return {
    story: () => Promise.reject(new Error("no stories")),
    screen: () => Promise.reject(new Error("no screens")),
    journey: (options) => walk(options.steps),
    close: () => Promise.resolve(),
  };
}

// @verifies scn.designflows.f7bd8635ea92.unit
test("reports a journey that stops at a checkpoint as an error naming it, with no video", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "journey-"));
  const result = await recordJourney({
    root,
    directory: "artifacts/ui/captures/run/journey",
    captureId: "ui.checkout.0a1b2c3d4e5f.receipt.desktop.recording",
    steps,
    environment,
    variant: "desktop",
    config,
    renderer: fakeJourney(async (walked) => {
      const stuck = walked[1];
      throw new JourneyError(stuck?.key ?? "", "waiting for #paid failed: Timeout 30000ms exceeded");
    }),
  });
  assert.equal(result.status, "error");
  assert.match(result.reason ?? "", /did not reach checkpoint payment/);
  assert.equal(result.recording, undefined);
  const long = await recordJourney({
    root,
    directory: "artifacts/ui/captures/run/journey",
    captureId: "x",
    steps,
    environment,
    variant: "desktop",
    config,
    limitMs: 10,
    renderer: fakeJourney(() => Promise.resolve({ video: Buffer.from("webm"), durationMs: 11 })),
  });
  assert.equal(long.status, "error");
  assert.match(long.reason ?? "", /longer than the recording limit of 10 ms/);
});

// @verifies scn.designflows.99d23eb8b34e.integration
test("records a journey through a served app as a WebM video with its duration, in real Chromium", async () => {
  const visited: string[] = [];
  const server = createServer((request, response) => {
    visited.push(request.url ?? "");
    const ready = request.url === "/pay" ? '<p id="paid">Paid</p>' : "";
    response.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>${request.url ?? ""}</title><main style="background:#208ca0;height:200px">${request.url ?? ""}${ready}</main>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const renderer = new Renderer({ hide: [], busy: "[aria-busy=true]" });
  try {
    const root = mkdtempSync(path.join(tmpdir(), "journey-"));
    const appUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const result = await recordJourney({
      root,
      directory: "artifacts/ui/captures/run/journey",
      captureId: "ui.checkout.0a1b2c3d4e5f.receipt.desktop.recording",
      steps,
      environment,
      variant: "desktop",
      config: parseWebCaptureConfig({ appUrl }, {}, "adapter.json"),
      renderer,
    });
    assert.equal(result.status, "matched", result.reason);
    const recording = result.recording;
    assert.ok(recording !== undefined);
    assert.equal(recording.mediaType, "video/webm");
    assert.ok(recording.durationMs !== undefined && Number.isInteger(recording.durationMs) && recording.durationMs > 0);
    const video = readFileSync(path.join(root, recording.ref));
    assert.equal(video.readUInt32BE(0), 0x1a45dfa3, "a WebM (EBML) file");
    assert.equal(recording.bytes, video.length);
    assert.deepEqual(
      visited.filter((url) => url !== "/favicon.ico"),
      ["/cart", "/pay", "/receipt"],
    );
  } finally {
    await renderer.close();
    server.close();
  }
});
