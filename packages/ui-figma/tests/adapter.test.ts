// The adapter's side of Stele's UI contract, with Figma and the browser
// replaced by fakes: what a discovery writes, what a capture renders and
// reports, and when the adapter refuses or reports the provider unavailable.
// Ported from a pilot project's adapter tests.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { UNAVAILABLE } from "@jensvansteen/stele-adapter-kit";
import { capture, discover, figmaDesignDigest, runRequest } from "../src/adapter.ts";
import { designSourceDigest } from "../src/figma.ts";
import { captureOf, componentMapping, fixture, LOCATOR, scope, screenMapping, solid } from "./fixtures.ts";

// @verifies scn.uifigma.146111ca1682.unit
test("writes one member per mapping entry, listing every planned variant with a render", async () => {
  const { root, options } = fixture(screenMapping, {});
  const variants = [
    { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } },
    { key: "mobile", environment: { viewport: { width: 375, height: 812 } } },
  ];
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", variants)] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.equal(inventory.provider, "figma");
  assert.equal(inventory.revision, "42");
  assert.deepEqual(
    inventory.members.map((member: { key: string; kind: string; variants: object }) => [member.key, member.kind, member.variants]),
    [
      ["orders", "screen", { desktop: ["render"], mobile: ["render"] }],
      ["login", "screen", { desktop: ["render"], mobile: ["render"] }],
    ],
  );
  assert.deepEqual(Object.keys(inventory.members[0].designs), ["desktop"]);
  assert.deepEqual(Object.keys(inventory.members[1].designs), ["desktop", "mobile"]);
  for (const member of inventory.members) {
    assert.match(member.sourceDigest, /^sha256:[0-9a-f]{64}$/);
  }
});

// @verifies scn.uifigma.1747d794a359.unit
test("renders each mapped story, judges it against its Figma variant, and writes the three images", async () => {
  const { root, options, calls } = fixture(componentMapping, {
    "1:1": solid(20, 10, [250, 196, 46]),
    "1:2": solid(46, 36, [32, 140, 160]),
  });
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }])],
      captures: [captureOf("button-primary-md", "storybook"), captureOf("switch-on", "storybook")],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.member, entry.status]),
    [
      ["button-primary-md", "matched"],
      ["switch-on", "mismatched"],
    ],
  );
  const mismatched = entries[1];
  assert.ok(mismatched?.diff !== undefined && mismatched.expected !== undefined && mismatched.actual !== undefined);
  assert.equal(mismatched.designDigest, figmaDesignDigest(LOCATOR));
  assert.match(mismatched.reason ?? "", /content pixels differ/);
  assert.ok(readFileSync(path.join(root, mismatched.diff.ref)).length > 0);
  const stories = calls.filter((call) => "story" in (call as object)) as { story: unknown[] }[];
  assert.equal(stories.length, 2);
  assert.deepEqual(stories[0]?.story.slice(0, 3), ["http://sb", "atoms-button--playground", { variant: "primary" }]);
});

// @verifies scn.uifigma.1747d794a359.unit
test("opens each mapped screen as its user at the variant viewport and judges it against its frame", async () => {
  const { options, calls } = fixture(screenMapping, {
    "2:1": solid(40, 30, [242, 244, 246]),
    "2:3": solid(40, 30, [0, 0, 0]),
  });
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [
        scope("surface-set", [
          { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } },
          { key: "mobile", environment: { viewport: { width: 375, height: 812 } } },
        ]),
      ],
      captures: [
        captureOf("orders", "desktop", { viewport: { width: 1440, height: 1000 } }),
        captureOf("login", "mobile", { viewport: { width: 375, height: 812 } }),
      ],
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
  const screens = calls.filter((call) => "screen" in (call as object)).map((call) => (call as { screen: { route: string; viewport: object; user?: string } }).screen);
  assert.deepEqual(
    screens.map(({ route, viewport, user }) => ({ route, viewport, user })),
    [
      { route: "/orders", viewport: { width: 1440, height: 1000 }, user: "shopper@example.com" },
      { route: "/login", viewport: { width: 375, height: 812 }, user: undefined },
    ],
  );
});

// @verifies scn.uifigma.9ae3a6ff0875.unit
test("exits with code 3 and writes no result when no Figma token is configured", async () => {
  const { root } = fixture(componentMapping, {});
  writeFileSync(
    path.join(root, "request.json"),
    JSON.stringify({ schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", result: "result.json", scopes: [scope("component-set", [])], captures: [] }),
  );
  const lines: string[] = [];
  assert.equal(await runRequest("request.json", root, (line) => lines.push(line), { FIGMA_ENV_FILE: path.join(root, "missing.env") }), UNAVAILABLE);
  assert.match(lines.join("\n"), /Figma is unavailable/);
  assert.throws(() => readFileSync(path.join(root, "result.json")));
});

// @verifies scn.uifigma.9ae3a6ff0875.unit
test("exits with code 3 when Storybook is not reachable for a capture", async () => {
  const { root } = fixture(componentMapping, {});
  writeFileSync(
    path.join(root, "request.json"),
    JSON.stringify({ schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", result: "result.json", scopes: [scope("component-set", [])], captures: [] }),
  );
  const lines: string[] = [];
  const code = await runRequest("request.json", root, (line) => lines.push(line), { FIGMA_TOKEN: "t", STELE_UI_STORYBOOK_URL: "http://127.0.0.1:9" });
  assert.equal(code, UNAVAILABLE);
  assert.match(lines.join("\n"), /storybook is unavailable at http:\/\/127.0.0.1:9/);
});

// @verifies scn.uifigma.02a717ad530f.unit
test("refuses a design locator without a pinned version, or with a digest that is not its own", async () => {
  const { options } = fixture(componentMapping, {});
  const unpinned = "https://www.figma.com/design/SteleExampleDesignKey1/Example-kit";
  const moving = { ...scope("component-set", []), design: { provider: "figma", locator: unpinned, digest: figmaDesignDigest(unpinned) } };
  await assert.rejects(discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [moving] }, options), /must pin a version-id/);
  const forged = { ...scope("component-set", []), design: { provider: "figma", locator: LOCATOR, digest: `sha256:${"0".repeat(64)}` } };
  const [entry] = await capture(
    { schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", scopes: [forged], captures: [captureOf("switch-on", "storybook")] },
    options,
  );
  assert.equal(entry?.status, "error");
  assert.match(entry?.reason ?? "", /not the SHA-256 of its locator/);
});

// @verifies scn.designcoveragedata.c836dd37079b.unit
test("declares a present, a not-applicable, and a missing design, and judges each variant accordingly", async () => {
  const mapping = {
    kind: "screens",
    members: [{ key: "login", title: "Login", route: "/login", figma: { desktop: "2-2" }, notApplicable: { mobile: "The login is the same card on every width." } }],
  };
  const { root, options, calls } = fixture(mapping, { "2:2": solid(40, 30, [242, 244, 246]) });
  const tablet = { key: "tablet", environment: { viewport: { width: 800, height: 1000 } } };
  const planned = [
    { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } },
    tablet,
    { key: "mobile", environment: { viewport: { width: 375, height: 812 } } },
  ];
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", planned)] }, options);
  const [login] = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8")).members;
  assert.deepEqual(login.variants, { desktop: ["render"], tablet: ["render"], mobile: ["render"] });
  assert.equal(login.designs.desktop.locator, `${LOCATOR}&node-id=2-2`);
  assert.ok(login.designs.desktop.locator.startsWith(LOCATOR));
  assert.equal(login.designs.desktop.selector, "2:2");
  assert.equal(login.designs.desktop.digest, designSourceDigest([{ id: "2:2", name: "node 2:2", type: "COMPONENT" }]));
  assert.deepEqual(login.designs.mobile, { notApplicable: "The login is the same card on every width." });
  assert.equal(login.designs.tablet, undefined);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [scope("surface-set", planned)],
      captures: [captureOf("login", "mobile", planned[2]?.environment), captureOf("login", "tablet", tablet.environment)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.status, entry.reason?.startsWith("no figma") === true ? entry.reason : ""]),
    [
      ["matched", ""],
      ["unavailable", "no figma design for variant tablet"],
    ],
  );
  const renders = calls.filter((call) => "figma" in (call as object)) as { ids: string[] }[];
  assert.deepEqual(renders.map((call) => call.ids), [["2:2"]]);
});

// @verifies scn.nativecapture.3d38a6d16e83.unit
test("preserves planned platforms in native and web results and retains the legacy chromium fallback", async () => {
  for (const platform of ["ios", "android", "web", undefined] as const) {
    const { root, options, calls } = fixture(screenMapping, { "2:1": solid(40, 30, [242, 244, 246]) });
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
      scopes: [scope("surface-set", [{ key: "desktop", environment }])], captures: [captureOf("orders", "desktop", environment)],
    }, options);
    assert.equal(entry?.status, "matched", entry?.reason);
    assert.equal(entry.environment.platform, platform ?? "chromium");
    assert.equal(calls.filter((call) => "screen" in (call as object)).length, native ? 0 : 1);
    if (native) {
      delete options.config.nativeCapture;
      const [failed] = await capture({
        schemaVersion: 1, operation: "capture", revision: "r", outputDir: "artifacts/ui/captures/failure",
        scopes: [scope("surface-set", [{ key: "desktop", environment }])], captures: [captureOf("orders", "desktop", environment)],
      }, options);
      assert.equal(failed?.status, "error");
      assert.equal(failed.environment.platform, platform);
    }
  }
});

// @verifies scn.plannedscreens.3b0a79544564.unit
test("discovers planned screens without any Figma frame", async () => {
 const mapping = { kind: "screens" as const, members: [{ key: "planned", title: "Still to design", route: "/planned", figma: {}, ready: "main" }] };
 const { root, options } = fixture(mapping, {});
 const variants = [{ key: "desktop", environment: {} }, { key: "mobile", environment: {} }];
 await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", variants)] }, options);
 const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
 assert.equal(inventory.members.length, 1);
 assert.equal(inventory.members[0].key, "planned");
 assert.deepEqual(inventory.members[0].variants, { desktop: ["render"], mobile: ["render"] });
 assert.equal(inventory.members[0].designs, undefined);
 assert.match(inventory.members[0].sourceDigest, /^sha256:[0-9a-f]{64}$/);
});
