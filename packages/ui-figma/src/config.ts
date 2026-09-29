// The project's configuration of the adapter, `stele-ui-figma.json` in the
// project root, all of it optional: where Storybook and the running app are,
// how a screen signs its user in, what never belongs in a capture, and the
// judgement's tolerances.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { COMPONENT_TOLERANCE, SCREEN_STRUCTURE_TOLERANCE, SCREEN_TOLERANCE } from "@stele/adapter-kit";

export interface SignIn {
  /** The path, on the app's origin, that signs a user in with a POST. */
  path: string;
  /** The JSON body, with `{user}` and `{password}` filled in. */
  body: Record<string, string>;
  /** The variable holding the users' password. */
  passwordVariable: string;
}

export interface FigmaAdapterConfig {
  storybookUrl?: string;
  appUrl?: string;
  signIn?: SignIn;
  /** CSS selectors hidden in every screen capture, such as development overlays. */
  hide: string[];
  /** A CSS selector of loading placeholders a capture waits to disappear. */
  busy: string;
  tolerances: { component: number; screen: number; screenStructure: number };
  /** Where Figma answers are cached, relative to the project root. */
  cache: string;
}

export const configFileName = "stele-ui-figma.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function only(value: Record<string, unknown>, where: string, allowed: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(`${where}: ${key} is not a field of ${configFileName}`);
    }
  }
}

function ratio(value: unknown, where: string, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || value < 0 || value > 1) {
    throw new Error(`${where} must be a number from 0 to 1`);
  }
  return value;
}

/**
 * Reads the configuration strictly, and the Storybook and app addresses from
 * `STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` when they are set.
 */
export function parseFigmaAdapterConfig(value: unknown, env: Readonly<Record<string, string | undefined>> = process.env): FigmaAdapterConfig {
  if (!isRecord(value)) {
    throw new Error(`${configFileName} must be an object`);
  }
  only(value, "configuration", ["storybookUrl", "appUrl", "signIn", "hide", "busy", "tolerances", "cache"]);
  const config: FigmaAdapterConfig = {
    hide: [],
    busy: '.animate-pulse, [aria-busy="true"]',
    tolerances: { component: COMPONENT_TOLERANCE, screen: SCREEN_TOLERANCE, screenStructure: SCREEN_STRUCTURE_TOLERANCE },
    cache: "artifacts/ui/cache/figma",
  };
  for (const name of ["storybookUrl", "appUrl"] as const) {
    const fromEnv = env[name === "storybookUrl" ? "STELE_UI_STORYBOOK_URL" : "STELE_UI_APP_URL"];
    const url = fromEnv ?? value[name];
    if (url !== undefined) {
      if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
        throw new Error(`${name} must be an http or https URL`);
      }
      config[name] = url.replace(/\/$/, "");
    }
  }
  const signIn = value["signIn"];
  if (signIn !== undefined) {
    if (!isRecord(signIn)) {
      throw new Error("signIn must be an object");
    }
    only(signIn, "signIn", ["path", "body", "passwordVariable"]);
    const { path: signInPath, body, passwordVariable } = signIn;
    if (typeof signInPath !== "string" || !signInPath.startsWith("/")) {
      throw new Error("signIn.path must start with /");
    }
    if (!isRecord(body) || !Object.values(body).every((entry) => typeof entry === "string")) {
      throw new Error("signIn.body must map fields to strings");
    }
    if (typeof passwordVariable !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(passwordVariable)) {
      throw new Error("signIn.passwordVariable must be an environment variable name");
    }
    config.signIn = { path: signInPath, body: body as Record<string, string>, passwordVariable };
  }
  const hide = value["hide"];
  if (hide !== undefined) {
    if (!Array.isArray(hide) || !hide.every((selector) => typeof selector === "string" && selector !== "")) {
      throw new Error("hide must list CSS selectors");
    }
    config.hide = hide as string[];
  }
  if (value["busy"] !== undefined) {
    if (typeof value["busy"] !== "string" || value["busy"] === "") {
      throw new Error("busy must be a CSS selector");
    }
    config.busy = value["busy"];
  }
  const tolerances = value["tolerances"];
  if (tolerances !== undefined) {
    if (!isRecord(tolerances)) {
      throw new Error("tolerances must be an object");
    }
    only(tolerances, "tolerances", ["component", "screen", "screenStructure"]);
    config.tolerances = {
      component: ratio(tolerances["component"], "tolerances.component", config.tolerances.component),
      screen: ratio(tolerances["screen"], "tolerances.screen", config.tolerances.screen),
      screenStructure: ratio(tolerances["screenStructure"], "tolerances.screenStructure", config.tolerances.screenStructure),
    };
  }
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
