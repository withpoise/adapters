// The implementation side of one capture: render the member's story or
// screen, judge it against the design's image with the kit's judgement, and
// write the expected, actual, and diff images. The design provider supplies
// the expected image; everything after it is the same for every provider.
import path from "node:path";
import { comparePngs, judge, pngSize, sizeMismatch, structureMismatch, type UiEnvironment, type UiResultEntry, writeMedia } from "@stele/adapter-kit";
import type { WebCaptureConfig } from "./config.ts";

/** A component member's implementation: the Storybook story that renders it in the design's state. */
export interface StoryImplementation {
  /** Storybook story ID, with args that put the story into the variant's state. */
  story: { id: string; args?: Record<string, string | number | boolean> };
  /** The story viewport's width; by default the design's width plus the padded layout's sides. */
  viewportWidth?: number;
  /** Share of mismatched pixels still judged a match; defaults to the component tolerance. */
  tolerance?: number;
}

/** A screen member's implementation: a route of the running app, optionally signed in. */
export interface ScreenImplementation {
  /** The URL path opened in the running app. */
  route: string;
  /** The user signed in first, with the configured sign-in. */
  user?: string;
  /** A selector the screen shows once its data arrived. */
  ready?: string;
  /** The accessible name of a button or link to activate after loading, for a screen with no URL of its own. */
  click?: string;
  tolerance?: number;
}

/** The renderer's side a capture needs; `Renderer` drives a browser, tests replace it. */
export interface ImplementationRenderer {
  story: (storybookUrl: string, storyId: string, args?: Record<string, string | number | boolean>, viewportWidth?: number) => Promise<Buffer>;
  screen: (options: { appUrl: string; route: string; viewport: { width: number; height: number }; user?: string; ready?: string; click?: string }) => Promise<Buffer>;
  close: () => Promise<void>;
}

/** Storybook or the app is not configured or not reachable: the adapter exits with 3. */
export class ServiceUnavailableError extends Error {}

/** Whether a service answers at all; a 5xx or no answer within 10 seconds is unreachable. */
export async function reachable(url: string | undefined): Promise<boolean> {
  if (url === undefined) {
    return false;
  }
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return response.status < 500;
  } catch {
    return false;
  }
}

/**
 * The first service a capture of these scope kinds needs that does not
 * answer, as a line to log, or undefined when every one answers.
 */
export async function unreachableService(scopeKinds: readonly string[], config: Pick<WebCaptureConfig, "storybookUrl" | "appUrl">): Promise<string | undefined> {
  const needs = new Set(scopeKinds.map((kind) => (kind === "component-set" ? "storybook" : "app")));
  for (const [service, url] of [
    ["storybook", config.storybookUrl],
    ["app", config.appUrl],
  ] as const) {
    if (needs.has(service) && !(await reachable(url))) {
      return `${service} is unavailable at ${url ?? "(no URL)"}`;
    }
  }
  return undefined;
}

/** Renders a member's implementation and returns it with the tolerance it is judged by. */
export async function renderImplementation(
  member: { kind: "component"; implementation: StoryImplementation } | { kind: "screen"; implementation: ScreenImplementation },
  expected: Buffer,
  environment: UiEnvironment,
  variant: string,
  renderer: ImplementationRenderer,
  config: WebCaptureConfig,
): Promise<{ actual: Buffer; tolerance: number }> {
  if (member.kind === "component") {
    const component = member.implementation;
    const storybook = config.storybookUrl;
    if (storybook === undefined) {
      throw new ServiceUnavailableError("no Storybook URL: set storybookUrl or STELE_UI_STORYBOOK_URL");
    }
    // A story that fills its container gets the design's width, plus the padded layout's sides.
    const actual = await renderer.story(storybook, component.story.id, component.story.args, component.viewportWidth ?? Math.max(pngSize(expected).width + 32, 160));
    return { actual, tolerance: component.tolerance ?? config.tolerances.component };
  }
  const screen = member.implementation;
  const viewport = environment.viewport;
  if (viewport === undefined) {
    throw new Error(`variant ${variant} plans no viewport`);
  }
  const app = config.appUrl;
  if (app === undefined) {
    throw new ServiceUnavailableError("no app URL: set appUrl or STELE_UI_APP_URL");
  }
  const actual = await renderer.screen({
    appUrl: app,
    route: screen.route,
    viewport: { width: viewport.width, height: viewport.height },
    ...(screen.user === undefined ? {} : { user: screen.user }),
    ...(screen.ready === undefined ? {} : { ready: screen.ready }),
    ...(screen.click === undefined ? {} : { click: screen.click }),
  });
  return { actual, tolerance: screen.tolerance ?? config.tolerances.screen };
}

/**
 * Judges an implementation image against the design's and writes the three
 * images under `directory`: a component on white with the size rule, a screen
 * on the design's page colour with the edge rule.
 */
export function judgeCapture(options: {
  root: string;
  directory: string;
  captureId: string;
  expected: Buffer;
  actual: Buffer;
  kind: "component" | "screen";
  tolerance: number;
  structureTolerance: number;
  log?: (line: string) => void;
}): Pick<UiResultEntry, "status" | "reason" | "expected" | "actual" | "diff"> {
  const { root, directory, expected, actual, tolerance } = options;
  const components = options.kind === "component";
  const comparison = comparePngs(expected, actual, { background: components ? "white" : "dominant" });
  const structure = structureMismatch(expected, actual);
  const status = judge(comparison, tolerance, { checkSize: components, structure, structureTolerance: components ? 1 : options.structureTolerance });
  const offSize = components ? sizeMismatch(comparison) : undefined;
  const percent = (comparison.ratio * 100).toFixed(2);
  options.log?.(`${status.padEnd(10)} ${options.captureId} (${percent}%)`);
  return {
    status,
    reason:
      `${percent}% of content pixels differ (tolerance ${(tolerance * 100).toFixed(0)}%); ${(structure * 100).toFixed(0)}% of edges unmatched; ` +
      `design ${String(comparison.expected.width)}×${String(comparison.expected.height)}, implementation ${String(comparison.actual.width)}×${String(comparison.actual.height)}` +
      (offSize === undefined ? "" : `; the ${offSize} is off by more than 10%`),
    expected: writeMedia(root, path.join(directory, "expected.png"), expected, "image/png"),
    actual: writeMedia(root, path.join(directory, "actual.png"), actual, "image/png", { metric: "unmatched-edge-ratio", value: structure.toFixed(6) }),
    diff: writeMedia(root, path.join(directory, "diff.png"), comparison.diff, "image/png", { metric: "mismatched-pixel-ratio", value: comparison.ratio.toFixed(6) }),
  };
}
