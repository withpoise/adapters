import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFigmaAdapterConfig } from "../src/config.ts";

test("reads the configuration with its defaults and the service addresses from the environment", () => {
  const config = parseFigmaAdapterConfig(
    { storybookUrl: "http://localhost:6006/", signIn: { path: "/api/auth/sign-in/email", body: { email: "{user}", password: "{password}" }, passwordVariable: "DEMO_PASSWORD" }, hide: [".devtools"], tolerances: { screen: 0.1 } },
    { STELE_UI_APP_URL: "http://localhost:4200" },
  );
  assert.equal(config.storybookUrl, "http://localhost:6006");
  assert.equal(config.appUrl, "http://localhost:4200");
  assert.deepEqual(config.tolerances, { component: 0.04, screen: 0.1, screenStructure: 0.35 });
  assert.equal(config.cache, "artifacts/ui/cache/figma");
  assert.equal(parseFigmaAdapterConfig({}, { STELE_UI_STORYBOOK_URL: "http://sb" }).storybookUrl, "http://sb");
});

test("rejects a configuration it cannot use", () => {
  for (const [value, message] of [
    [[], /must be an object/],
    [{ figmaToken: "x" }, /figmaToken is not a field/],
    [{ appUrl: "localhost:4200" }, /http or https URL/],
    [{ signIn: { path: "api", body: {}, passwordVariable: "P" } }, /must start with \//],
    [{ signIn: { path: "/a", body: { a: 1 }, passwordVariable: "P" } }, /map fields to strings/],
    [{ signIn: { path: "/a", body: {}, passwordVariable: "p" } }, /environment variable name/],
    [{ hide: [""] }, /hide must list CSS selectors/],
    [{ busy: "" }, /busy must be a CSS selector/],
    [{ tolerances: { screen: 2 } }, /from 0 to 1/],
    [{ tolerances: { edges: 1 } }, /edges is not a field/],
    [{ cache: "/tmp" }, /relative to the project/],
  ] as const) {
    assert.throws(() => parseFigmaAdapterConfig(value, {}), message);
  }
});
