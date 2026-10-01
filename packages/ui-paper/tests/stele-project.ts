// Running the pinned Stele on a scratch project whose one UI scope is a Paper
// design, for the conformance and live tests.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const repository = path.resolve(import.meta.dirname, "..", "..", "..");
// Core's package under the name stele-artifact.json pins.
const steleSpec = (JSON.parse(readFileSync(path.join(repository, "stele-artifact.json"), "utf8")) as { package: string }).package;
export const stele = path.join(repository, ".stele", "node_modules", ".bin", "stele");
export const schemas = path.join(repository, ".stele", "node_modules", steleSpec, "fixtures", "ui-adapter", "v1");
export const cli = path.resolve(import.meta.dirname, "..", "src", "cli.ts");

export function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/** A project whose one UI scope is a Paper design the adapter command discovers. */
export function steleProject(root: string, options: { kind: "component-set" | "surface-set" | "flow"; locator: string; digest: string; mapping: object; variants: object[]; allowedPrefix: string; appUrl?: string }): string {
  const scopeId = "ui.design.0a1b2c3d4e5f";
  const files: Record<string, string> = {
    "stele.config.json": JSON.stringify({
      schemaVersion: 1,
      adapter: "openspec",
      change: "design",
      ui: { providers: { paper: { allowedPrefixes: [options.allowedPrefix] } }, adapter: { command: ["node", cli] } },
    }),
    "openspec/changes/design/specs/design/spec.md":
      "## ADDED Requirements\n\n### Requirement: Show the design\nVerification-ID: req.design.000000000000\n\nThe app SHALL look as designed.\n\n" +
      "#### Scenario: Show it\nVerification-ID: scn.design.000000000001\n\n- **WHEN** it is shown\n- **THEN** it looks as designed\n",
    "openspec/changes/design/ui-verification-plan.json": JSON.stringify({
      schemaVersion: 1,
      changeId: "design",
      scopes: [
        {
          id: scopeId,
          kind: options.kind,
          links: { scenarios: ["scn.design.000000000001"] },
          design: { provider: "paper", locator: options.locator, digest: options.digest },
          entrypoint: { kind: options.kind === "component-set" ? "storybook" : options.kind === "flow" ? "web-flow" : "web-app", ref: "mappings/map.json" },
          variants: options.variants,
        },
      ],
    }),
    "mappings/map.json": JSON.stringify(options.mapping),
    ...(options.appUrl === undefined ? {} : { "stele-ui-paper.json": JSON.stringify({ appUrl: options.appUrl }) }),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return scopeId;
}

