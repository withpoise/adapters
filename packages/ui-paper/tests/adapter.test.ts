// The adapter's side of Stele's UI contract, with Paper and the browser
// replaced by fakes: what a discovery writes, what a capture renders and
// reports, and when the adapter refuses or reports Paper unavailable.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pngSize, UNAVAILABLE } from "@jensvansteen/stele-adapter-kit";
import { capture, currentDesignDigest, type DesignState, discover, expectedImage, runRequest, status } from "../src/adapter.ts";
import { readMapping } from "../src/mapping.ts";
import { nodeDigest } from "../src/digest.ts";
import {
  artboard,
  captureOf,
  componentMapping,
  componentNodes,
  FakePaper,
  fakeRenderer,
  FILE_ID,
  fixture,
  LOCATOR,
  png,
  relayEnvironment,
  scope,
  screenMapping,
  shot,
  screenNodes,
  solid,
} from "./fixtures.ts";

const desktop = { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } };
const mobile = { key: "mobile", environment: { viewport: { width: 375, height: 812 } } };

// @verifies scn.uipaper.fb6cc6a13893.unit
test("writes one member per mapping entry, listing every planned variant with a render", async () => {
  const { root, options, paper } = fixture(screenMapping, screenNodes());
  const digest = paper.digest(["3-0", "4-0", "5-0"]);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", [desktop, mobile], digest)] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.equal(inventory.provider, "paper");
  assert.equal(inventory.revision, digest);
  assert.deepEqual(
    inventory.members.map((member: { key: string; kind: string; variants: object }) => [member.key, member.kind, member.variants]),
    [
      ["orders", "screen", { desktop: ["render"], mobile: ["render"] }],
      ["login", "screen", { desktop: ["render"], mobile: ["render"] }],
    ],
  );
  assert.deepEqual(Object.keys(inventory.members[0].designs), ["desktop"]);
  for (const member of inventory.members) {
    assert.match(member.sourceDigest, /^sha256:[0-9a-f]{64}$/);
  }
  assert.notEqual(inventory.members[0].sourceDigest, inventory.members[1].sourceDigest);
});

// @verifies scn.uipaper.0257bba2d31f.unit
test("refuses a scope of another provider or with a locator that is not a Paper file", async () => {
  const { options, paper } = fixture(componentMapping, componentNodes());
  const digest = paper.digest(["1-0", "2-0"]);
  const figma = { ...scope("component-set", [], digest), design: { provider: "figma", locator: LOCATOR, digest } };
  await assert.rejects(discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [figma] }, options), /uses provider figma, not paper/);
  const elsewhere = { ...scope("component-set", [], digest), design: { provider: "paper", locator: "https://www.figma.com/design/SteleExampleDesignKey1/X", digest } };
  await assert.rejects(discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [elsewhere] }, options), /not a Paper file URL/);
  const [entry] = await capture(
    { schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", scopes: [elsewhere], captures: [captureOf("switch-on", "storybook", digest)] },
    options,
  );
  assert.equal(entry?.status, "error");
  assert.match(entry?.reason ?? "", /not a Paper file URL/);
});

// @verifies scn.uipaper.56f2e8e48746.unit
test("reports a design edited after the plan recorded its digest, with the new digest", async () => {
  const { root, options, paper, calls } = fixture(componentMapping, componentNodes());
  const planned = paper.digest(["1-0", "2-0"]);
  const edited = paper.nodesById["2-0"];
  assert.ok(edited !== undefined);
  paper.nodesById["2-0"] = artboard(46, 36, "#208ca0", edited.image, "Renamed");
  const current = paper.digest(["1-0", "2-0"]);
  assert.notEqual(current, planned);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "out",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }], planned)],
      captures: [captureOf("button-primary", "storybook", planned), captureOf("switch-on", "storybook", planned)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.status, entry.designDigest]),
    [
      ["error", current],
      ["error", current],
    ],
  );
  assert.match(entries[0]?.reason ?? "", new RegExp(`it is ${current}, the plan records ${planned}`));
  assert.equal(calls.length, 0, "nothing is rendered against a changed design");
  assert.equal(await currentDesignDigest(paper, LOCATOR, readMapping(root, "mappings/map.json")), current);
  const lines: string[] = [];
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [], planned)] }, { ...options, log: (line) => lines.push(line) });
  assert.ok(existsSync(path.join(root, "artifacts/ui/inventories/scope.json")));
  assert.match(lines.join("\n"), new RegExp(`is ${current}; the plan records ${planned}`));
});

// @verifies scn.uipaper.5f43791146ad.unit
test("renders each mapped story, judges it against its Paper node, and writes the three images", async () => {
  const { root, options, calls, paper } = fixture(componentMapping, componentNodes());
  const digest = paper.digest(["1-0", "2-0"]);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)],
      captures: [captureOf("button-primary", "storybook", digest), captureOf("switch-on", "storybook", digest)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.member, entry.status]),
    [
      ["button-primary", "matched"],
      ["switch-on", "mismatched"],
    ],
  );
  const mismatched = entries[1];
  assert.ok(mismatched?.diff !== undefined && mismatched.expected !== undefined && mismatched.actual !== undefined);
  assert.equal(mismatched.designDigest, digest);
  assert.match(mismatched.reason ?? "", /content pixels differ/);
  assert.ok(readFileSync(path.join(root, mismatched.diff.ref)).length > 0);
  const stories = calls.filter((call) => "story" in (call as object)) as { story: unknown[] }[];
  assert.deepEqual(stories[0]?.story.slice(0, 3), ["http://sb", "atoms-button--playground", { variant: "primary" }]);
  assert.ok(paper.calls.includes("screenshot 01FAKEPAPERFILE00000000000 1-0 @2"));
});

// @verifies scn.uipaper.5f43791146ad.unit
test("opens each mapped screen as its user at the variant viewport and judges it against its artboard", async () => {
  const { options, calls, paper } = fixture(screenMapping, screenNodes());
  const digest = paper.digest(["3-0", "4-0", "5-0"]);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [scope("surface-set", [desktop, mobile], digest)],
      captures: [captureOf("orders", "desktop", digest, desktop.environment), captureOf("login", "mobile", digest, mobile.environment)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.member, entry.status, entry.environment.platform]),
    [
      ["orders", "matched", "chromium"],
      ["login", "mismatched", "chromium"],
    ],
  );
  const screens = calls.map((call) => (call as { screen: { route: string; viewport: object; user?: string } }).screen);
  assert.deepEqual(
    screens.map(({ route, viewport, user }) => ({ route, viewport, user })),
    [
      { route: "/orders", viewport: { width: 1440, height: 1000 }, user: "shopper@example.com" },
      { route: "/login", viewport: { width: 375, height: 812 }, user: undefined },
    ],
  );
});

// @verifies scn.uipaper.7f79a718537b.unit
test("refuses to judge a screenshot Paper answered in another format than JPEG or capped even at scale 1", async () => {
  const nodes = componentNodes();
  nodes["1-0"] = artboard(20, 10, "#fac42e", png(solid(40, 20, [250, 196, 46])));
  nodes["2-0"] = artboard(460, 360, "#208ca0", shot(230, 180, [32, 140, 160], 1));
  const { options, calls, paper } = fixture(componentMapping, nodes);
  const digest = paper.digest(["1-0", "2-0"]);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "out",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)],
      captures: [captureOf("button-primary", "storybook", digest), captureOf("switch-on", "storybook", digest)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => entry.status),
    ["error", "error"],
  );
  assert.match(entries[0]?.reason ?? "", /as image\/png, not the JPEG it answers/);
  assert.match(entries[1]?.reason ?? "", /at scale 1 is 230×180, not 460×360; Paper capped it/);
  assert.equal(entries[1]?.diff, undefined);
  assert.equal(calls.length, 0);
});

function writeRequest(root: string, digest: string, operation: "discover" | "capture" = "capture"): void {
  writeFileSync(
    path.join(root, "request.json"),
    JSON.stringify({
      schemaVersion: 1,
      operation,
      revision: "r",
      outputDir: "out",
      result: "result.json",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)],
      captures: [captureOf("switch-on", "storybook", digest)],
    }),
  );
}

// @verifies scn.uipaper.b29fe12cfdf9.unit
test("exits with 3 and writes no result when the relay is missing or Paper Desktop is not running", async () => {
  const { root, paper } = fixture(componentMapping, componentNodes());
  writeRequest(root, paper.digest(["1-0", "2-0"]));
  const missing = { ...process.env, STELE_UI_PAPER_RELAY: path.join(root, "no-such-paper") };
  const lines: string[] = [];
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), missing, fakeRenderer([])), UNAVAILABLE);
  assert.match(lines.join("\n"), /unavailable: the Paper relay .*no-such-paper could not start \(ENOENT\)/);
  assert.equal(await status(root, (line) => lines.push(line), missing), UNAVAILABLE);
  const stopped = relayEnvironment(root, paper.nodesById, { notRunning: true });
  lines.length = 0;
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), stopped, fakeRenderer([])), UNAVAILABLE);
  assert.match(lines.join("\n"), /Paper Desktop isn't running/);
  assert.equal(await status(root, (line) => lines.push(line), stopped), UNAVAILABLE);
  const exhausted = relayEnvironment(root, paper.nodesById, { limitReached: true });
  lines.length = 0;
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), exhausted, fakeRenderer([])), UNAVAILABLE);
  assert.match(lines.join("\n"), /unavailable: Weekly MCP limit reached/);
  assert.equal(existsSync(path.join(root, "result.json")), false);
  assert.equal(await status(root, () => undefined, relayEnvironment(root, paper.nodesById)), 0);
});

// @verifies scn.uipaper.b29fe12cfdf9.unit
test("exits with 3 when Storybook is not reachable for a capture", async () => {
  const { root, paper } = fixture(componentMapping, componentNodes());
  writeRequest(root, paper.digest(["1-0", "2-0"]));
  const lines: string[] = [];
  const env = { ...relayEnvironment(root, paper.nodesById), STELE_UI_STORYBOOK_URL: "http://127.0.0.1:9" };
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), env, fakeRenderer([])), UNAVAILABLE);
  assert.match(lines.join("\n"), /storybook is unavailable at http:\/\/127.0.0.1:9/);
  assert.equal(existsSync(path.join(root, "result.json")), false);
});

// @verifies scn.designcoveragedata.c836dd37079b.unit.2
test("declares a present, a not-applicable, and a missing Paper design, and judges each variant accordingly", async () => {
  const mapping = { kind: "screens", members: [{ key: "login", title: "Login", route: "/login", paper: { desktop: "4-0" }, notApplicable: { mobile: "The login is the same card on every width." } }] };
  const nodes = { "4-0": artboard(40, 30, "#f2f4f6", shot(40, 30, [242, 244, 246])) };
  const { root, options, paper } = fixture(mapping, nodes);
  const digest = paper.digest(["4-0"]);
  const tablet = { key: "tablet", environment: { viewport: { width: 800, height: 1000 } } };
  const planned = scope("surface-set", [desktop, tablet, mobile], digest);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [planned] }, options);
  const [login] = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8")).members;
  assert.deepEqual(login.variants, { desktop: ["render"], tablet: ["render"], mobile: ["render"] });
  assert.deepEqual(login.designs.desktop, { locator: LOCATOR, selector: "4-0", digest: nodeDigest({ id: "4-0", ...nodes["4-0"] }) });
  assert.deepEqual(login.designs.mobile, { notApplicable: "The login is the same card on every width." });
  assert.equal(login.designs.tablet, undefined);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [planned],
      captures: [captureOf("login", "mobile", digest, mobile.environment), captureOf("login", "tablet", digest, tablet.environment)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.status, entry.status === "unavailable" ? entry.reason : ""]),
    [
      ["matched", ""],
      ["unavailable", "no paper design for variant tablet"],
    ],
  );
  assert.deepEqual(
    paper.calls.filter((call) => call.startsWith("screenshot")),
    ["screenshot 01FAKEPAPERFILE00000000000 4-0 @2"],
  );
});

// A 1920-wide TV screen is wider than Paper returns at scale 2, so it is taken
// at scale 1; a screenshot Paper capped at scale 2 anyway is taken again at 1.
// @verifies scn.uipaper.565f214cc13d.unit
test("takes the expected image of a wide screen at scale 1, and retries a capped scale-2 screenshot at 1", async () => {
  const tv = new FakePaper({ "9-0": artboard(1920, 1080, "#208ca0", shot(1920, 1080, [32, 140, 160], 1)) });
  const contents = new Map([["9-0", { id: "9-0", width: 1920, height: 1080, styles: {}, jsx: "" }]]);
  const design = { locator: { fileId: FILE_ID }, contents } as unknown as DesignState;
  assert.deepEqual(pngSize(await expectedImage(tv, design, "9-0")), { width: 1920, height: 1080 });
  assert.deepEqual(tv.calls, [`screenshot ${FILE_ID} 9-0 @1`]);

  const capped = new FakePaper({ "8-0": { ...artboard(900, 500, "#208ca0"), imagesByScale: {
    2: shot(450, 250, [32, 140, 160], 2), 1: shot(900, 500, [32, 140, 160], 1),
  } } });
  design.contents.set("8-0", { id: "8-0", width: 900, height: 500, styles: {}, jsx: "" } as never);
  assert.deepEqual(pngSize(await expectedImage(capped, design, "8-0")), { width: 900, height: 500 });
  assert.deepEqual(capped.calls, [`screenshot ${FILE_ID} 8-0 @2`, `screenshot ${FILE_ID} 8-0 @1`]);
});

// @verifies scn.nativecapture.3d38a6d16e83.unit
test("preserves planned platforms in native and web results and retains the legacy chromium fallback", async () => {
  for (const platform of ["ios", "android", "web", undefined] as const) {
    const { root, options, calls, paper } = fixture(screenMapping, screenNodes());
    const digest = paper.digest(["3-0", "4-0", "5-0"]);
    const native = platform === "ios" || platform === "android";
    const environment = { ...(platform === undefined ? {} : { platform }), ...(native ? {} : { viewport: { width: 1440, height: 1000 } }) };
    if (native) {
      const image = path.join(root, "native.png");
      writeFileSync(image, solid(40, 30, [242, 244, 246]));
      options.config.nativeCapture = { [platform]: {
        command: [process.execPath, "-e", "if (JSON.parse(process.env.STELE_CAPTURE_ENVIRONMENT).platform !== process.argv[2]) process.exit(11); require('node:fs').copyFileSync(process.argv[1], require('node:path').join(process.env.STELE_CAPTURE_OUTPUT, 'actual.png'))", image, platform],
        cwd: root, timeoutMs: 30000,
      } };
    }
    const [entry] = await capture({
      schemaVersion: 1, operation: "capture", revision: "r", outputDir: "artifacts/ui/captures/run",
      scopes: [scope("surface-set", [{ key: "desktop", environment }], digest)], captures: [captureOf("orders", "desktop", digest, environment)],
    }, options);
    assert.equal(entry?.status, "matched", entry?.reason);
    assert.equal(entry.environment.platform, platform ?? "chromium");
    assert.equal(calls.filter((call) => "screen" in (call as object)).length, native ? 0 : 1);
    if (native) {
      delete options.config.nativeCapture;
      const [failed] = await capture({
        schemaVersion: 1, operation: "capture", revision: "r", outputDir: "artifacts/ui/captures/failure",
        scopes: [scope("surface-set", [{ key: "desktop", environment }], digest)], captures: [captureOf("orders", "desktop", digest, environment)],
      }, options);
      assert.equal(failed?.status, "error");
      assert.equal(failed.environment.platform, platform);
    }
  }
});

test("the request entrypoint captures a selected native variant from a mixed scope without a reachable app", async () => {
  const { root, paper, calls } = fixture(screenMapping, screenNodes());
  const digest = paper.digest(["3-0", "4-0", "5-0"]);
  const image = path.join(root, "native.png");
  writeFileSync(image, solid(40, 30, [242, 244, 246]));
  writeFileSync(path.join(root, "stele-ui-paper.json"), JSON.stringify({
    nativeCapture: { ios: { command: [process.execPath, "-e", "require('node:fs').copyFileSync(process.argv[1], require('node:path').join(process.env.STELE_CAPTURE_OUTPUT, 'actual.png'))", image] } },
  }));
  writeFileSync(path.join(root, "request.json"), JSON.stringify({
    schemaVersion: 1, operation: "capture", revision: "r", outputDir: "artifacts/ui/captures/native", result: "artifacts/ui/results.json",
    scopes: [scope("surface-set", [{ key: "desktop", environment: { platform: "ios" } }, mobile], digest)],
    captures: [captureOf("orders", "desktop", digest, { platform: "ios" })],
  }));
  const lines: string[] = [];
  const env = { ...relayEnvironment(root, paper.nodesById), STELE_UI_APP_URL: "http://127.0.0.1:9" };
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), env, fakeRenderer(calls)), 0, lines.join("\n"));
  const result = JSON.parse(readFileSync(path.join(root, "artifacts/ui/results.json"), "utf8"));
  assert.equal(result.captures[0].status, "matched");
  assert.equal(result.captures[0].environment.platform, "ios");
  assert.equal(calls.length, 0, "the native request must not invoke the browser renderer");
});

// @verifies scn.plannedscreens.3b0a79544564.unit
test("discovers planned screens without any Paper artboard", async () => {
 const mapping = { kind: "screens" as const, members: [{ key: "planned", title: "Still to design", route: "/planned", paper: {}, ready: "main" }] };
 const { root, options, paper } = fixture(mapping, {});
 const digest = paper.digest([]);
 await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", [desktop, mobile], digest)] }, options);
 const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
 assert.equal(inventory.members.length, 1);
 assert.equal(inventory.members[0].key, "planned");
 assert.deepEqual(inventory.members[0].variants, { desktop: ["render"], mobile: ["render"] });
 assert.equal(inventory.members[0].designs, undefined);
 assert.match(inventory.members[0].sourceDigest, /^sha256:[0-9a-f]{64}$/);
});
