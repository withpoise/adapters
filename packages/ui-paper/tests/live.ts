// The on-demand live check: the real Paper Desktop, the real pinned Stele,
// the adapter command, and a browser, on a small fixture file the maintainer
// owns and that this check only reads. Paper's free plan allows a weekly
// number of MCP calls, shared with the maintainer's own use of Paper, so this
// is not Stele evidence and never runs in `pnpm test` or `pnpm verify`. Run
// it with `pnpm --filter @jensvansteen/stele-ui-paper test:live`, or in CI with
// `gh workflow run paper-live.yml`. It skips unless STELE_UI_PAPER_LIVE_FILE
// names the file. With STELE_UI_PAPER_LIVE_REQUIRED=1, as the workflow sets
// once Paper answers, an unavailable Paper fails it instead of skipping it.
//
// The fixture file's first artboard should be a plain, text-free background;
// the check serves a page of the same size and background as the app screen.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { connect, currentDesignDigest } from "../src/adapter.ts";
import { parsePaperAdapterConfig } from "../src/config.ts";
import { parsePaperLocator } from "../src/paper.ts";
import { cli, run, schemas, stele, steleProject } from "./stele-project.ts";

const named = process.env["STELE_UI_PAPER_LIVE_FILE"];
const required = process.env["STELE_UI_PAPER_LIVE_REQUIRED"] === "1";
const skip =
  named === undefined || named === ""
    ? "set STELE_UI_PAPER_LIVE_FILE to the Paper fixture file's ID to run the live check"
    : existsSync(schemas)
      ? false
      : "the pinned Stele is not installed; run pnpm stele:install";

function payload(items: { type: string; text?: string }[]): unknown {
  return JSON.parse(items.find((item) => item.type === "text")?.text ?? "null") as unknown;
}

function inventories(root: string): { members: { key: string; sourceDigest: string }[] }[] {
  const directory = path.join(root, "artifacts/ui/inventories");
  return readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(path.join(directory, file), "utf8")) as { members: { key: string; sourceDigest: string }[] });
}

test("discovers and captures a live Paper design through Stele", { skip, timeout: 300_000 }, async (context) => {
  const fileId = (named ?? "").startsWith("https://") ? parsePaperLocator(named ?? "").fileId : (named ?? "");
  const root = mkdtempSync(path.join(tmpdir(), "ui-paper-live-"));
  const available = await run("node", [cli, "status"], process.env);
  if (available.code !== 0) {
    assert.ok(!required, `Paper is unavailable: ${available.stderr}`);
    context.skip(`Paper Desktop is unavailable: ${available.stderr.trim()}`);
    return;
  }
  const locator = `https://app.paper.design/file/${fileId}`;
  const paper = await connect(root, parsePaperAdapterConfig({}, process.env), process.env);
  let artboard: string;
  let size: { width: number; height: number };
  let background: string;
  let digest: string;
  let mapping: object;
  try {
    const info = payload((await paper.call("get_basic_info", { fileId })).items) as { artboards?: { id?: string; nodeId?: string }[] };
    const first = info.artboards?.[0];
    const id = first?.id ?? first?.nodeId;
    assert.ok(id !== undefined, `the fixture file ${fileId} has no artboard: ${JSON.stringify(info.artboards)}`);
    artboard = id;
    const content = (await paper.nodes(fileId, [artboard])).get(artboard);
    assert.ok(content !== undefined);
    size = { width: Math.round(content.width), height: Math.round(content.height) };
    const styles = content.styles as { backgroundColor?: string; background?: string };
    background = styles.backgroundColor ?? styles.background ?? "#ffffff";
    mapping = { kind: "screens", members: [{ key: "fixture", title: "Paper live fixture", route: "/fixture", paper: { desktop: artboard } }] };
    digest = await currentDesignDigest(paper, locator, mapping as never);
  } finally {
    await paper.close();
  }
  const page = `<!doctype html><html><body style="margin:0;background:${background}"><div style="width:${String(size.width)}px;height:${String(size.height)}px;background:${background}"></div></body></html>`;
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" }).end(page);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const appUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const scopeId = steleProject(root, {
      kind: "surface-set",
      locator,
      digest,
      mapping,
      variants: [{ key: "desktop", viewport: { width: size.width, height: size.height } }],
      allowedPrefix: locator,
      appUrl,
    });
    const discoveries: string[][] = [];
    for (let round = 0; round < 2; round += 1) {
      const discovered = await run(stele, ["ui", "discover", "--root", root, "--json"], process.env);
      assert.equal(discovered.code, 0, discovered.stdout + discovered.stderr);
      assert.deepEqual((JSON.parse(discovered.stdout) as { outcomes: unknown[] }).outcomes, [{ id: scopeId, state: "current" }]);
      discoveries.push(inventories(root).flatMap((inventory) => inventory.members.map((member) => member.sourceDigest)));
    }
    assert.deepEqual(discoveries[1], discoveries[0], "Paper's answers digest the same twice");
    const captured = await run(stele, ["ui", "capture", "--preview", "--root", root, "--json"], process.env);
    assert.equal(captured.code, 0, captured.stdout + captured.stderr);
    const results = JSON.parse(readFileSync(path.join(root, "artifacts/ui/preview/results.json"), "utf8")) as { captures?: { status: string }[] };
    assert.ok(JSON.stringify(results).includes('"matched"'), JSON.stringify(results));
  } finally {
    server.close();
  }
});
