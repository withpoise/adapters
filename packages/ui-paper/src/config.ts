// The project's configuration of the adapter, `stele-ui-paper.json` in the
// project root, all of it optional: the implementation side that
// @jensvansteen/stele-web-capture reads (Storybook, the app, sign-in, hidden overlays,
// loading placeholders, tolerances) and where Paper's relay is.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isRecord, onlyConfigFields, parseWebCaptureConfig, type WebCaptureConfig, webCaptureFields } from "@jensvansteen/stele-web-capture";

export interface PaperAdapterConfig extends WebCaptureConfig {
  /** The Paper relay executable, started as `<relay> mcp`; `STELE_UI_PAPER_RELAY` overrides it. */
  relay?: string;
}

export const configFileName = "stele-ui-paper.json";

/**
 * Reads the configuration strictly. `paper.url` is reserved for a remote
 * Paper MCP endpoint and refused until one exists.
 */
export function parsePaperAdapterConfig(value: unknown, env: Readonly<Record<string, string | undefined>> = process.env): PaperAdapterConfig {
  if (!isRecord(value)) {
    throw new Error(`${configFileName} must be an object`);
  }
  onlyConfigFields(value, "configuration", [...webCaptureFields, "paper"], configFileName);
  const config: PaperAdapterConfig = parseWebCaptureConfig(value, env, configFileName);
  const paper = value["paper"];
  if (paper !== undefined) {
    if (!isRecord(paper)) {
      throw new Error("paper must be an object");
    }
    if (paper["url"] !== undefined) {
      throw new Error("paper.url: only the local Paper relay is supported; a remote Paper MCP endpoint is not yet");
    }
    onlyConfigFields(paper, "paper", ["relay"], configFileName);
    if (paper["relay"] !== undefined) {
      if (typeof paper["relay"] !== "string" || paper["relay"] === "") {
        throw new Error("paper.relay must be the path of Paper's CLI");
      }
      config.relay = paper["relay"];
    }
  }
  return config;
}

/** Reads `stele-ui-paper.json` from the project root, or the defaults when there is none. */
export function loadPaperAdapterConfig(root: string, env: Readonly<Record<string, string | undefined>> = process.env): PaperAdapterConfig {
  const file = path.join(root, configFileName);
  return parsePaperAdapterConfig(existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as unknown) : {}, env);
}
