import assert from "node:assert/strict";
import { test } from "node:test";
import { onlyConfigFields, parseWebCaptureConfig } from "../src/config.ts";

test("reads the implementation side with its defaults and the service addresses from the environment", () => {
  const config = parseWebCaptureConfig(
    { storybookUrl: "http://localhost:6006/", signIn: { path: "/sign-in", body: { email: "{user}" }, passwordVariable: "DEMO_PASSWORD" }, tolerances: { screen: 0.1 } },
    { STELE_UI_APP_URL: "http://localhost:4200" },
    "adapter.json",
  );
  assert.equal(config.storybookUrl, "http://localhost:6006");
  assert.equal(config.appUrl, "http://localhost:4200");
  assert.deepEqual(config.tolerances, { component: 0.04, screen: 0.1, screenStructure: 0.35 });
  assert.deepEqual(config.hide, []);
  assert.equal(config.signIn?.passwordVariable, "DEMO_PASSWORD");
});

test("rejects fields it cannot use, naming the adapter's file", () => {
  assert.throws(() => parseWebCaptureConfig({ tolerances: { edges: 1 } }, {}, "adapter.json"), /tolerances: edges is not a field of adapter.json/);
  assert.throws(() => parseWebCaptureConfig({ hide: [""] }, {}, "adapter.json"), /hide must list CSS selectors/);
  assert.throws(() => parseWebCaptureConfig({ appUrl: "localhost" }, {}, "adapter.json"), /http or https URL/);
  assert.throws(() => onlyConfigFields({ token: "x" }, "configuration", ["hide"], "adapter.json"), /configuration: token is not a field of adapter.json/);
});
