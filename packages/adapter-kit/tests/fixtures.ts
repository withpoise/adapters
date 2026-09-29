// The canonical contract fixtures of the pinned Stele, installed in .stele/.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const installed = path.resolve(import.meta.dirname, "..", "..", "..", ".stele", "node_modules", "stele-spec", "fixtures");

/** The fixtures directory of the pinned Stele, or undefined when it is not installed. */
export const steleFixtures: string | undefined = existsSync(path.join(installed, "ui-adapter", "v1")) ? installed : undefined;

export const skipWithoutStele = steleFixtures === undefined ? "the pinned Stele is not installed; run pnpm stele:install" : false;

export function fixture(...parts: string[]): string {
  if (steleFixtures === undefined) {
    throw new Error(String(skipWithoutStele));
  }
  return path.join(steleFixtures, ...parts);
}

export function readFixture<T>(...parts: string[]): T {
  return JSON.parse(readFileSync(fixture(...parts), "utf8")) as T;
}
