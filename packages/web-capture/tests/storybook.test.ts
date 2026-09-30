import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ServiceUnavailableError } from "../src/capture.ts";
import {
  designLinks,
  parseStorybookIndex,
  readParametersFile,
  readStorybookIndex,
  selectStories,
  type StoryOverride,
  storyMembers,
  titleMatches,
} from "../src/storybook.ts";

const fixtures = path.join(import.meta.dirname, "fixtures");
const indexText = readFileSync(path.join(fixtures, "storybook-index.json"), "utf8");

// @verifies scn.storybookinventory.54ba0a7e87cb.unit
test("selects one story per index entry the patterns keep, docs left out, ordered by story ID", async () => {
  const stories = parseStorybookIndex(indexText, "fixture");
  assert.equal(stories.length, 4);
  const selected = selectStories(stories, ["Atoms/**", "Molecules/*"], ["Atoms/Button/Playground"]);
  assert.deepEqual(
    selected.map((story) => story.id),
    ["atoms-badge--default", "atoms-button--primary", "molecules-card--default"],
  );
  const members = storyMembers(selected, () => ({}));
  assert.deepEqual(
    members.map((member) => [member.key, member.kind, member.title]),
    [
      ["atoms-badge--default", "story", "Atoms/Badge / Default"],
      ["atoms-button--primary", "story", "Atoms/Button / Primary"],
      ["molecules-card--default", "story", "Molecules/Card / Default"],
    ],
  );
  const root = mkdtempSync(path.join(tmpdir(), "storybook-"));
  writeFileSync(path.join(root, "index.json"), indexText);
  assert.equal((await readStorybookIndex(root, { dir: "." }, {})).length, 4);
  const served = (async (url: string | URL) => {
    assert.equal(String(url), "http://sb.test/index.json");
    return new Response(indexText);
  }) as typeof fetch;
  assert.equal((await readStorybookIndex(root, { url: true }, { storybookUrl: "http://sb.test" }, served)).length, 4);
  assert.equal(titleMatches("Atoms/*", "Atoms/Button/Playground"), false);
  assert.equal(titleMatches("Atoms/**", "Atoms/Button/Playground"), true);
});

// @verifies scn.storybookinventory.0d502f24ba7b.unit
test("refuses an index in another version or that is not JSON, and reports a missing Storybook as unavailable", async () => {
  assert.throws(() => parseStorybookIndex(JSON.stringify({ v: 3, entries: {} }), "http://sb.test/index.json"), /index at http:\/\/sb.test\/index.json is version 3; only versions 4 and 5/);
  assert.throws(() => parseStorybookIndex("<html>", "storybook-static/index.json"), /index at storybook-static\/index.json is not JSON/);
  assert.throws(() => parseStorybookIndex(JSON.stringify({ v: 5 }), "x"), /not an index.json/);
  const root = mkdtempSync(path.join(tmpdir(), "storybook-"));
  await assert.rejects(readStorybookIndex(root, { dir: "storybook-static" }, {}), ServiceUnavailableError);
  const refused = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(readStorybookIndex(root, { url: true }, { storybookUrl: "http://127.0.0.1:9" }, refused), /storybook is unavailable at http:\/\/127.0.0.1:9/);
});

// @verifies scn.storybookinventory.918cac3fec6c.unit
test("overrides a derived story's design and args, skips one, and refuses an unknown story", () => {
  const stories = selectStories(parseStorybookIndex(indexText, "fixture"));
  interface Override extends StoryOverride {
    figma?: { node: string };
  }
  const overrides: Record<string, Override> = {
    "atoms-badge--default": { figma: { node: "20:1" }, args: { tone: "info" }, tolerance: 0.1 },
    "atoms-button--playground": { skip: true },
  };
  const members = storyMembers(stories, () => ({ "*": "10:1" }), overrides, (override) => (override.figma === undefined ? undefined : { "*": override.figma.node }));
  assert.deepEqual(
    members.map((member) => member.key),
    ["atoms-badge--default", "atoms-button--primary", "molecules-card--default"],
  );
  assert.deepEqual(members[0]?.nodes, { "*": "20:1" });
  assert.deepEqual(members[0]?.implementation, { kind: "component", implementation: { story: { id: "atoms-badge--default", args: { tone: "info" } }, tolerance: 0.1 } });
  assert.deepEqual(members[1]?.nodes, { "*": "10:1" });
  assert.throws(() => storyMembers(stories, () => ({}), { "atoms-missing--story": {} }), /name atoms-missing--story, which the index does not select/);
});

test("reads design links per variant from a parameters file", () => {
  const designs = readParametersFile(fixtures, "storybook-parameters.json");
  assert.deepEqual([...designs.keys()].sort(), ["atoms-badge--default", "atoms-button--primary"]);
  assert.deepEqual(Object.keys(designLinks(designs.get("atoms-badge--default"), ["light", "dark"])), ["*"]);
  assert.deepEqual(Object.keys(designLinks(designs.get("atoms-button--primary"), ["light", "dark"])), ["light", "dark"]);
  assert.deepEqual(designLinks(undefined, ["light"]), {});
});
