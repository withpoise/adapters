#!/usr/bin/env node
// stele-ui-figma: Stele's UI adapter command (`ui.adapter.command` in
// stele.config.json). Stele runs it from the project root as
// `stele-ui-figma --request <path>`, with the same path in STELE_UI_REQUEST.
//
// `stele-ui-figma audit <mapping.json> <figma URL?version-id=…> <variant>=<w>x<h>,… <output dir>`
// runs the same captures for every member of a mapping outside Stele, for an
// audit before a mapping is approved.
import path from "node:path";
import { requestPath, UNAVAILABLE, writeJson } from "@stele/adapter-kit";
import { capture, figmaDesignDigest, runRequest } from "./adapter.ts";
import { configFileName, loadFigmaAdapterConfig } from "./config.ts";
import { FigmaClient, readFigmaToken } from "./figma.ts";
import { memberFigmaNodes, readMapping } from "./mapping.ts";
import { Renderer } from "./render.ts";

const log = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

async function audit(argv: string[]): Promise<number> {
  const [mappingRef, locator, variantList, outputDir] = argv;
  if (mappingRef === undefined || locator === undefined || variantList === undefined || outputDir === undefined) {
    log("usage: stele-ui-figma audit <mapping.json> <figma URL?version-id=…> <variant>=<w>x<h>,… <output dir>");
    return 2;
  }
  const root = process.cwd();
  const token = readFigmaToken();
  if (token === undefined) {
    log("no Figma token: set FIGMA_TOKEN or FIGMA_ENV_FILE");
    return UNAVAILABLE;
  }
  const config = loadFigmaAdapterConfig(root);
  const variants = variantList.split(",").map((entry) => {
    const [key = "", size = ""] = entry.split("=");
    const [width, height] = size.split("x").map(Number);
    return { key, environment: width !== undefined && height !== undefined && width > 0 && height > 0 ? { viewport: { width, height } } : {} };
  });
  const mapping = readMapping(root, mappingRef);
  const digest = figmaDesignDigest(locator);
  const scopeId = "ui.audit.000000000000";
  const captures = mapping.members.flatMap((member) => {
    const frames = memberFigmaNodes(mapping, member);
    return variants
      .filter((variant) => "*" in frames || variant.key in frames)
      .map((variant) => ({
        id: `${scopeId}.${member.key}.${variant.key}.render`,
        scope: scopeId,
        member: member.key,
        variant: variant.key,
        kind: "render" as const,
        environment: variant.environment,
        designDigest: digest,
        inventoryDigest: "audit",
        inputDigest: "audit",
      }));
  });
  const renderer = new Renderer({ hide: config.hide, busy: config.busy, configFile: configFileName, ...(config.signIn === undefined ? {} : { signIn: config.signIn }) });
  try {
    const entries = await capture(
      {
        schemaVersion: 1,
        operation: "capture",
        revision: "audit",
        outputDir,
        scopes: [
          {
            id: scopeId,
            kind: mapping.kind === "components" ? "component-set" : "surface-set",
            links: {},
            behavior: [],
            design: { provider: "figma", locator, digest },
            entrypoint: { kind: mapping.kind === "components" ? "storybook" : "web-app", ref: mappingRef },
            variants,
            inputDigest: "audit",
          },
        ],
        captures,
      },
      { root, figma: new FigmaClient(token, path.join(root, config.cache)), renderer, config, log },
    );
    writeJson(root, path.join(outputDir, "results.json"), { captures: entries });
    return entries.every((entry) => entry.status === "matched") ? 0 : 1;
  } finally {
    await renderer.close();
  }
}

try {
  const argv = process.argv.slice(2);
  process.exitCode = argv[0] === "audit" ? await audit(argv.slice(1)) : await runRequest(requestPath(argv, process.env), process.cwd(), log);
} catch (error) {
  log((error as Error).stack ?? (error as Error).message);
  process.exitCode = 1;
}
