// The project's configuration of the adapter, `stele-ui-figma.json` in the
// project root, all of it optional: where Storybook and the running app are,
// how a screen signs its user in, what never belongs in a capture, and the
// judgement's tolerances (read by @jensvansteen/stele-web-capture), and where Figma
// answers are cached.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isRecord, onlyConfigFields, parseWebCaptureConfig, type WebCaptureConfig, webCaptureFields } from "@jensvansteen/stele-web-capture";

export type { SignIn } from "@jensvansteen/stele-web-capture";

export interface FigmaAdapterConfig extends WebCaptureConfig {
  /** Where Figma answers are cached, relative to the project root. */
  cache: string;
}

export const configFileName = "stele-ui-figma.json";

/**
 * Reads the configuration strictly, and the Storybook and app addresses from
 * `STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` when they are set.
 */
export function parseFigmaAdapterConfig(value: unknown, env: Readonly<Record<string, string | undefined>> = process.env): FigmaAdapterConfig {
  if (!isRecord(value)) {
    throw new Error(`${configFileName} must be an object`);
  }
  onlyConfigFields(value, "configuration", [...webCaptureFields, "cache"], configFileName);
  const config: FigmaAdapterConfig = { ...parseWebCaptureConfig(value, env, configFileName), cache: "artifacts/ui/cache/figma" };
  if (value["cache"] !== undefined) {
    if (typeof value["cache"] !== "string" || path.isAbsolute(value["cache"])) {
      throw new Error("cache must be a path relative to the project");
    }
    config.cache = value["cache"];
  }
  return config;
}

/** Reads `stele-ui-figma.json` from the project root, or the defaults when there is none. */
export function loadFigmaAdapterConfig(root: string, env: Readonly<Record<string, string | undefined>> = process.env): FigmaAdapterConfig {
  const file = path.join(root, configFileName);
  return parseFigmaAdapterConfig(existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as unknown) : {}, env);
}
