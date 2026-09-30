#!/usr/bin/env node
// stele-ui-paper: Stele's UI adapter command (`ui.adapter.command` in
// stele.config.json). Stele runs it from the project root as
// `stele-ui-paper --request <path>`, with the same path in STELE_UI_REQUEST.
//
// `stele-ui-paper digest <Paper file URL> <mapping.json>` prints the design
// digest a plan records for a scope.
// `stele-ui-paper status` exits 0 when Paper answers and 3 when it does not.
// `stele-ui-paper audit <mapping.json> <Paper file URL> <variant>=<w>x<h>,… <output dir>`
// runs the same captures for every member of a mapping outside Stele, for an
// audit before a mapping is approved.
import path from "node:path";
import { requestPath, UNAVAILABLE, writeJson } from "@stele/adapter-kit";
import { Renderer, ServiceUnavailableError } from "@stele/web-capture";
import { capture, connect, currentDesignDigest, runRequest, status } from "./adapter.ts";
import { configFileName, loadPaperAdapterConfig } from "./config.ts";
import { PaperUnavailableError } from "./endpoint.ts";
import { memberPaperNodes, readMapping } from "./mapping.ts";

const log = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

async function digest(argv: string[]): Promise<number> {
  const [locator, mappingRef] = argv;
  if (locator === undefined || mappingRef === undefined) {
    log("usage: stele-ui-paper digest <Paper file URL> <mapping.json>");
    return 2;
  }
  const root = process.cwd();
  const paper = await connect(root, loadPaperAdapterConfig(root), process.env);
  try {
    process.stdout.write(`${await currentDesignDigest(paper, locator, readMapping(root, mappingRef))}\n`);
    return 0;
  } finally {
    await paper.close();
  }
}

async function audit(argv: string[]): Promise<number> {
  const [mappingRef, locator, variantList, outputDir] = argv;
  if (mappingRef === undefined || locator === undefined || variantList === undefined || outputDir === undefined) {
    log("usage: stele-ui-paper audit <mapping.json> <Paper file URL> <variant>=<w>x<h>,… <output dir>");
    return 2;
  }
  const root = process.cwd();
  const config = loadPaperAdapterConfig(root);
  const variants = variantList.split(",").map((entry) => {
    const [key = "", size = ""] = entry.split("=");
    const [width, height] = size.split("x").map(Number);
    return { key, environment: width !== undefined && height !== undefined && width > 0 && height > 0 ? { viewport: { width, height } } : {} };
  });
  const mapping = readMapping(root, mappingRef);
  const paper = await connect(root, config, process.env);
  const renderer = new Renderer({ hide: config.hide, busy: config.busy, configFile: configFileName, ...(config.signIn === undefined ? {} : { signIn: config.signIn }) });
  try {
    const designDigest = await currentDesignDigest(paper, locator, mapping);
    const scopeId = "ui.audit.000000000000";
    const captures = mapping.members.flatMap((member) => {
      const nodes = memberPaperNodes(mapping, member);
      return variants
        .filter((variant) => "*" in nodes || variant.key in nodes)
        .map((variant) => ({
          id: `${scopeId}.${member.key}.${variant.key}.render`,
          scope: scopeId,
          member: member.key,
          variant: variant.key,
          kind: "render" as const,
          environment: variant.environment,
          designDigest,
          inventoryDigest: "audit",
          inputDigest: "audit",
        }));
    });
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
            design: { provider: "paper", locator, digest: designDigest },
            entrypoint: { kind: mapping.kind === "components" ? "storybook" : "web-app", ref: mappingRef },
            variants,
            inputDigest: "audit",
          },
        ],
        captures,
      },
      { root, paper, renderer, config, log },
    );
    writeJson(root, path.join(outputDir, "results.json"), { captures: entries });
    return entries.every((entry) => entry.status === "matched") ? 0 : 1;
  } finally {
    await renderer.close();
    await paper.close();
  }
}

try {
  const [command, ...rest] = process.argv.slice(2);
  process.exitCode =
    command === "audit"
      ? await audit(rest)
      : command === "digest"
        ? await digest(rest)
        : command === "status"
          ? await status(process.cwd(), log)
          : await runRequest(requestPath(process.argv.slice(2), process.env), process.cwd(), log);
} catch (error) {
  log((error as Error).stack ?? (error as Error).message);
  process.exitCode = error instanceof PaperUnavailableError || error instanceof ServiceUnavailableError ? UNAVAILABLE : 1;
}
