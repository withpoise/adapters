// Paper's side: the relay endpoint over real stdio with the fake relay, the
// read-only client, locators, relay resolution, the configuration, and
// mappings.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { nodeDigest } from "../src/digest.ts";
import type { PaperEndpoint } from "../src/endpoint.ts";
import path from "node:path";
import { test } from "node:test";
import { capture, discover } from "../src/adapter.ts";
import { parsePaperAdapterConfig } from "../src/config.ts";
import { APP_BUNDLE_RELAY, INSTALLED_RELAY, PaperUnavailableError, resolveRelay, StdioRelayEndpoint } from "../src/endpoint.ts";
import { type Mapping, mappingProblems } from "../src/mapping.ts";
import { PaperClient, parsePaperLocator, READ_TOOLS, RETIRED_TOOLS } from "../src/paper.ts";
import { captureOf, componentMapping, componentNodes, fakeRenderer, FILE_ID, fixture, LOCATOR, RELAY, relayEnvironment, scope } from "./fixtures.ts";

function relayLog(root: string): { method: string; name?: string; arguments?: Record<string, unknown> }[] {
  return readFileSync(path.join(root, "relay.log"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { method: string; name?: string });
}

// @verifies scn.papermcptools.0b1f3c0de9bf.unit
test("preserves the 0.1.2 node digest with Paper's current inline JSX arguments", async () => {
  const { root, paper } = fixture(componentMapping, componentNodes());
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, relayEnvironment(root, paper.nodesById)));
  try {
    const node = (await client.nodes(FILE_ID, ["1-0"])).get("1-0");
    assert.ok(node);
    assert.equal(node.jsx, paper.nodesById["1-0"]?.jsx);
    assert.equal(nodeDigest(node), "sha256:f7696a614549bed9dab357de8577d6781386d7d974239d61e258ce1c0cb825b5");
    assert.deepEqual(relayLog(root).find((entry) => entry.name === "get_jsx")?.arguments, { fileId: FILE_ID, nodeId: "1-0", styles: "inline" });
    await assert.rejects(client.call("get_jsx", { fileId: FILE_ID, nodeId: "1-0", format: "inline-styles" }), /Unrecognized key.*format/);
  } finally {
    await client.close();
  }
});

// @verifies scn.uipaper.065c5b0bdb25.unit
test("starts the configured relay with mcp, initializes the session, and reads the file's nodes through it", async () => {
  const { root, paper: fake, options } = fixture(componentMapping, componentNodes());
  const env = relayEnvironment(root, fake.nodesById);
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, env));
  try {
    const nodes = await client.nodes(FILE_ID, ["1-0", "2-0"]);
    assert.deepEqual([...nodes.keys()], ["1-0", "2-0"]);
    assert.equal(nodes.get("2-0")?.width, 46);
    assert.match(nodes.get("1-0")?.jsx ?? "", /backgroundColor: "#fac42e"/);
    assert.equal(nodes.get("1-0")?.styles["backgroundColor"], "#fac42e");
    const shot = await client.screenshot(FILE_ID, "1-0");
    assert.equal(shot.mimeType, "image/jpeg");
    await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [], fake.digest(["1-0", "2-0"]))] }, { ...options, paper: client });
  } finally {
    await client.close();
  }
  const log = relayLog(root);
  assert.deepEqual(
    log.slice(0, 2).map((entry) => entry.method),
    ["initialize", "notifications/initialized"],
  );
  assert.ok(log.slice(2).every((entry) => entry.method === "tools/call"));
  assert.ok(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8").includes('"provider": "paper"'));
});

// @verifies scn.uipaper.f0295eaa623b.unit
test("sends Paper only its read tools and opens a file that is not open, and refuses a write tool before sending it", async () => {
  const { root, paper: fake, options } = fixture(componentMapping, componentNodes());
  const env = relayEnvironment(root, fake.nodesById, { open: false });
  const digest = fake.digest(["1-0", "2-0"]);
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, env));
  try {
    const used = { ...options, paper: client, renderer: fakeRenderer([]) };
    await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)] }, used);
    const entries = await capture(
      { schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)], captures: [captureOf("button-primary", "storybook", digest)] },
      used,
    );
    assert.equal(entries[0]?.status, "matched");
    await assert.rejects(client.call("write_html", { fileId: FILE_ID, html: "<div/>" }), /refusing to call Paper's write_html/);
    await assert.rejects(client.call("delete_nodes", { fileId: FILE_ID }), /only Paper's read tools/);
  } finally {
    await client.close();
  }
  const tools = relayLog(root)
    .filter((entry) => entry.method === "tools/call")
    .map((entry) => entry.name ?? "");
  assert.ok(tools.every((tool) => READ_TOOLS.has(tool)), tools.join(", "));
  assert.equal(tools.filter((tool) => tool === "open_file").length, 1);
  assert.ok(!tools.includes("write_html") && !tools.includes("delete_nodes"));
});

test("reports the relay's Desktop-not-running answer and a missing relay as unavailable", async () => {
  const { root, paper: fake } = fixture(componentMapping, componentNodes());
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, relayEnvironment(root, fake.nodesById, { notRunning: true })));
  try {
    await assert.rejects(client.call("list_resources", { limit: 1 }), PaperUnavailableError);
  } finally {
    await client.close();
  }
  await assert.rejects(StdioRelayEndpoint.start(path.join(root, "missing")), PaperUnavailableError);
  const silent = path.join(root, "silent-relay");
  writeFileSync(silent, "#!/bin/sh\nexec sleep 5\n", { mode: 0o755 });
  await assert.rejects(StdioRelayEndpoint.start(silent, process.env, 300), /did not answer initialize within 0.3 s/);
});

test("refuses an answer about another file than the one asked for", async () => {
  const endpoint = {
    request: () => Promise.resolve({ content: [{ type: "text", text: '{"file":{"id":"OTHER"},"contentHash":{"tokens":"0"}}' }, { type: "text", text: "<div/>" }] }),
    close: () => Promise.resolve(),
  };
  await assert.rejects(new PaperClient(endpoint).call("get_jsx", { fileId: FILE_ID, nodeId: "1-0" }), /for file OTHER, not 01FAKE/);
});

test("resolves the relay from the environment, the configuration, the app bundle, then the installed CLI", () => {
  const all = () => true;
  assert.equal(resolveRelay({ STELE_UI_PAPER_RELAY: "/env/paper" }, "/config/paper", all), "/env/paper");
  assert.equal(resolveRelay({}, "/config/paper", all), "/config/paper");
  assert.equal(resolveRelay({}, undefined, all, "darwin"), APP_BUNDLE_RELAY);
  assert.equal(resolveRelay({}, undefined, (file) => file === INSTALLED_RELAY, "darwin"), INSTALLED_RELAY);
  assert.equal(resolveRelay({}, undefined, (file) => file === APP_BUNDLE_RELAY, "linux"), undefined);
});

test("reads Paper file URLs and nothing else", () => {
  assert.deepEqual(parsePaperLocator(LOCATOR), { fileId: FILE_ID, pageId: "p-1-0" });
  assert.deepEqual(parsePaperLocator(`https://app.paper.design/file/${FILE_ID}`), { fileId: FILE_ID });
  for (const locator of ["http://app.paper.design/file/01FAKE", "https://paper.design/file/01FAKEPAPER", "paper:01FAKEPAPER", "https://app.paper.design/files/01FAKEPAPER"]) {
    assert.throws(() => parsePaperLocator(locator), /not a Paper file URL/, locator);
  }
});

test("reads the configuration, refusing a remote endpoint until one exists", () => {
  const config = parsePaperAdapterConfig({ storybookUrl: "http://localhost:6006/", paper: { relay: "tools/paper" }, tolerances: { screen: 0.1 } }, {});
  assert.equal(config.relay, "tools/paper");
  assert.equal(config.storybookUrl, "http://localhost:6006");
  assert.deepEqual(config.tolerances, { component: 0.04, screen: 0.1, screenStructure: 0.35 });
  assert.throws(() => parsePaperAdapterConfig({ paper: { url: "https://mcp.paper.design" } }, {}), /only the local Paper relay is supported/);
  assert.throws(() => parsePaperAdapterConfig({ paper: { token: "x" } }, {}), /paper: token is not a field of stele-ui-paper.json/);
  assert.throws(() => parsePaperAdapterConfig({ cache: "x" }, {}), /cache is not a field/);
});

test("reports mapping problems Stele or Paper would refuse", () => {
  const screens: Mapping = {
    kind: "screens",
    members: [
      { key: "Orders", title: "Orders", route: "/orders", paper: { desktop: "1-0" } },
      { key: "login", title: "Login", route: "login", paper: {} },
      { key: "login", title: " ", route: "/login", paper: { mobile: "bad id" } },
    ],
  };
  assert.deepEqual(mappingProblems(screens), [
    "Orders: key must be lowercase letters, digits and hyphens",
    "login: route must start with /",
    "login: no Paper artboard",
    "login: duplicate key",
    "login: title is empty",
    "login: paper.mobile is not a Paper node ID",
  ]);
  const components: Mapping = { kind: "components", members: [{ key: "button", title: "Button", paper: { node: "" }, story: { id: "button" } }] };
  assert.deepEqual(mappingProblems(components), ["button: paper.node is not a Paper node ID", "button: story.id is not a Storybook story ID"]);
});

function recorded<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8")) as T;
}

/** A relay that records each tool it is asked for and answers the listing as given. */
function listingEndpoint(answers: Record<string, unknown>): { endpoint: PaperEndpoint; asked: string[] } {
  const asked: string[] = [];
  const endpoint: PaperEndpoint = {
    request: (_method, params) => {
      const name = String((params as { name?: unknown }).name);
      asked.push(name);
      const answer = answers[name];
      return Promise.resolve(
        answer === undefined
          ? { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true }
          : { content: [{ type: "text", text: JSON.stringify(answer) }] },
      );
    },
    close: () => Promise.resolve(),
  };
  return { endpoint, asked };
}

// @verifies scn.papermcptools.58711e2681ca.unit
test("opens a file only when the listing shows it closed, and takes a folder for no file", async () => {
  const opened: Record<string, number> = {};
  for (const [state, expected] of [["open", 0], ["closed", 1], ["folder", 1]] as const) {
    const { root, paper: fake } = fixture(componentMapping, componentNodes());
    const env = relayEnvironment(root, fake.nodesById, state === "open" ? {} : state === "closed" ? { open: false } : { open: true, listedAs: "folder" });
    const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, env));
    try {
      await client.nodes(FILE_ID, ["1-0"]);
      assert.deepEqual((await client.files()).map((file) => file.id), state === "folder" ? [] : [FILE_ID], state);
    } finally {
      await client.close();
    }
    opened[state] = relayLog(root).filter((entry) => entry.name === "open_file").length;
    assert.equal(opened[state], expected, state);
  }
});

// @verifies scn.papermcptools.58711e2681ca.unit
test("reads the shape Paper's list_resources answers, files and folders under resources", async () => {
  const { endpoint, asked } = listingEndpoint({ list_resources: recorded("list-resources.json") });
  const files = await new PaperClient(endpoint).files();
  assert.deepEqual(files, [{ id: "01EXAMPLEOPENFILE0000000A", open: true }, { id: "01EXAMPLEDRAFTFILE000000B" }]);
  assert.deepEqual(asked, ["list_resources"]);
});

// @verifies scn.papermcptools.d7d223b26f30.unit
test("serves a Paper that only has list_files, asking list_resources once first", async () => {
  const { root, paper: fake, options } = fixture(componentMapping, componentNodes());
  const env = relayEnvironment(root, fake.nodesById, { listing: "legacy", open: false });
  const digest = fake.digest(["1-0", "2-0"]);
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, env));
  try {
    const used = { ...options, paper: client, renderer: fakeRenderer([]) };
    const planned = scope("component-set", [{ key: "storybook", environment: {} }], digest);
    await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [planned] }, used);
    const entries = await capture({ schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", scopes: [planned], captures: [captureOf("button-primary", "storybook", digest)] }, used);
    assert.equal(entries[0]?.status, "matched");
  } finally {
    await client.close();
  }
  const tools = relayLog(root).filter((entry) => entry.method === "tools/call").map((entry) => entry.name);
  assert.equal(tools.filter((tool) => tool === "list_resources").length, 1);
  assert.equal(tools.filter((tool) => tool === "list_files").length, 1);
  assert.equal(tools.filter((tool) => tool === "open_file").length, 1);
  const legacy = listingEndpoint({ list_files: recorded("list-files-legacy.json") });
  assert.deepEqual(await new PaperClient(legacy.endpoint).files(), [
    { id: "01EXAMPLEOPENFILE0000000A", name: "Open file", open: true },
    { id: "01EXAMPLEDRAFTFILE000000B", name: "Draft file" },
  ]);
  assert.deepEqual(legacy.asked, ["list_resources", "list_files"]);
});

// @verifies scn.papermcptools.78770257007a.unit
test("names both listing tools when Paper knows neither, as a failure and not an unavailable Paper", async () => {
  const { root, paper: fake } = fixture(componentMapping, componentNodes());
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, relayEnvironment(root, fake.nodesById, { listing: "none" })));
  try {
    await assert.rejects(client.files(), (error: Error) => !(error instanceof PaperUnavailableError) && /list_resources/.test(error.message) && /list_files/.test(error.message));
  } finally {
    await client.close();
  }
  // Only an unknown tool moves the adapter on: other failures stop it as before.
  const stopped = listingEndpoint({});
  stopped.endpoint.request = () => Promise.resolve({ content: [{ type: "text", text: "Edit access is required to use MCP for this file" }], isError: true });
  await assert.rejects(new PaperClient(stopped.endpoint).files(), /Edit access is required/);
});

// @verifies scn.papermcptools.724394651b6a.unit
test("allows only tools that Paper's recorded tool list marks read-only, and not the ones that write", () => {
  const { tools } = recorded<{ tools: { name: string; annotations: { readOnlyHint?: boolean; destructiveHint?: boolean } }[] }>("paper-0.5.15-tools.json");
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  for (const name of READ_TOOLS) {
    if (RETIRED_TOOLS.has(name)) {
      assert.ok(!byName.has(name), `${name} is retired but Paper lists it`);
      continue;
    }
    assert.equal(byName.get(name)?.annotations.readOnlyHint, true, `${name} is not a read-only tool of Paper's`);
  }
  for (const tool of tools.filter((candidate) => candidate.annotations.destructiveHint === true)) {
    assert.ok(!READ_TOOLS.has(tool.name), `${tool.name} writes and must not be allowlisted`);
  }
  // Paper marks these read-only, but `export` saves files into the user's Downloads folder.
  for (const name of ["export", "export_combined_pdf", "finish_working_on_nodes"]) {
    assert.ok(byName.has(name) && !READ_TOOLS.has(name), name);
  }
});
