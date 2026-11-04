// The implementation side of a web UI adapter's configuration: where
// Storybook and the running app are, how a screen signs its user in, what
// never belongs in a capture, and the judgement's tolerances. Each adapter
// reads these fields from its own file and adds its provider's.
import { COMPONENT_TOLERANCE, SCREEN_STRUCTURE_TOLERANCE, SCREEN_TOLERANCE } from "@jensvansteen/stele-adapter-kit";

export interface SignIn {
  /** The path, on the app's origin, that signs a user in with a POST. */
  path: string;
  /** The JSON body, with `{user}` and `{password}` filled in. */
  body: Record<string, string>;
  /** The variable holding the users' password. */
  passwordVariable: string;
}

export interface Tolerances {
  component: number;
  screen: number;
  screenStructure: number;
}

export interface NativeCaptureCommand {
  command: string[];
  cwd: string;
  timeoutMs: number;
}

export interface WebCaptureConfig {
  nativeCapture?: Partial<Record<"ios" | "android", NativeCaptureCommand>>;
  storybookUrl?: string;
  appUrl?: string;
  signIn?: SignIn;
  /** CSS selectors hidden in every screen capture, such as development overlays. */
  hide: string[];
  /** A CSS selector of loading placeholders a capture waits to disappear. */
  busy: string;
  tolerances: Tolerances;
  /** Thumbnails of each declared design, no wider than `width`; none when absent. */
  thumbnails?: { width: number };
}

/** The fields `parseWebCaptureConfig` reads; an adapter allows these next to its own. */
export const webCaptureFields = ["storybookUrl", "appUrl", "signIn", "hide", "busy", "tolerances", "thumbnails", "nativeCapture"] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Refuses a field outside `allowed`, naming the configuration file. */
export function onlyConfigFields(value: Record<string, unknown>, where: string, allowed: readonly string[], file: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(`${where}: ${key} is not a field of ${file}`);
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
 * Reads the implementation-side fields strictly, with the Storybook and app
 * addresses from `STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` when they
 * are set. Fields outside `webCaptureFields` are the caller's to check.
 */
export function parseWebCaptureConfig(
  value: Record<string, unknown>,
  env: Readonly<Record<string, string | undefined>>,
  file: string,
): WebCaptureConfig {
  const config: WebCaptureConfig = {
    hide: [],
    busy: '.animate-pulse, [aria-busy="true"]',
    tolerances: { component: COMPONENT_TOLERANCE, screen: SCREEN_TOLERANCE, screenStructure: SCREEN_STRUCTURE_TOLERANCE },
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
  const native = value["nativeCapture"];
  if (native !== undefined) {
    if (!isRecord(native)) throw new Error("nativeCapture must be an object");
    onlyConfigFields(native, "nativeCapture", ["ios", "android"], file);
    config.nativeCapture = {};
    for (const platform of ["ios", "android"] as const) {
      const hook = native[platform];
      if (hook === undefined) continue;
      if (!isRecord(hook)) throw new Error(`nativeCapture.${platform} must be an object`);
      onlyConfigFields(hook, `nativeCapture.${platform}`, ["command", "cwd", "timeoutMs"], file);
      const command = hook["command"];
      const cwd = hook["cwd"] ?? ".";
      const timeoutMs = hook["timeoutMs"] ?? 300000;
      if (!Array.isArray(command) || command.length === 0 || !command.every((arg) => typeof arg === "string" && arg.length > 0)) throw new Error("nativeCapture command must be non-empty argv");
      if (typeof cwd !== "string" || cwd.length === 0) throw new Error("nativeCapture cwd must be a directory");
      if (typeof timeoutMs !== "number" || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error("nativeCapture timeoutMs must be a positive integer");
      config.nativeCapture[platform] = { command: command as string[], cwd, timeoutMs };
    }
  }
  const signIn = value["signIn"];
  if (signIn !== undefined) {
    if (!isRecord(signIn)) {
      throw new Error("signIn must be an object");
    }
    onlyConfigFields(signIn, "signIn", ["path", "body", "passwordVariable"], file);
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
    onlyConfigFields(tolerances, "tolerances", ["component", "screen", "screenStructure"], file);
    config.tolerances = {
      component: ratio(tolerances["component"], "tolerances.component", config.tolerances.component),
      screen: ratio(tolerances["screen"], "tolerances.screen", config.tolerances.screen),
      screenStructure: ratio(tolerances["screenStructure"], "tolerances.screenStructure", config.tolerances.screenStructure),
    };
  }
  const thumbnails = value["thumbnails"];
  if (thumbnails !== undefined) {
    if (!isRecord(thumbnails)) {
      throw new Error("thumbnails must be an object");
    }
    onlyConfigFields(thumbnails, "thumbnails", ["width"], file);
    const width = thumbnails["width"];
    if (typeof width !== "number" || !Number.isInteger(width) || width < 1) {
      throw new Error("thumbnails.width must be a positive whole number of pixels");
    }
    config.thumbnails = { width };
  }
  return config;
}
