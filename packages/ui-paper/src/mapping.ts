// The project-owned mapping between Paper and the web code. A UI scope's
// entrypoint ref names one mapping file; its members become the scope's
// inventory. The shape is @stele/ui-figma's, with `paper` naming Paper nodes.
//
// - A component mapping pairs one Paper node with the Storybook story that
//   renders the code component in the same state.
// - A screen mapping pairs a route of the running app, optionally signed in as
//   a user, with the Paper artboard of each viewport the design has.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ScreenImplementation, StoryImplementation } from "@stele/web-capture";

export interface ComponentMember extends StoryImplementation {
  /** The Stele member key: lowercase letters, digits and hyphens. */
  key: string;
  title: string;
  /** The Paper node rendered as the expected image. */
  paper: { node: string };
  /** The code component, for review; the adapter never reads it. */
  code?: { component: string; file: string };
  note?: string;
}

export interface ScreenMember extends ScreenImplementation {
  key: string;
  title: string;
  /** The route file, for review; the adapter never reads it. */
  routeFile?: string;
  /** The Paper artboard per planned variant key, such as `desktop` and `mobile`. */
  paper: Record<string, string>;
  note?: string;
}

export interface ComponentMapping {
  kind: "components";
  members: ComponentMember[];
}

export interface ScreenMapping {
  kind: "screens";
  members: ScreenMember[];
}

export type Mapping = ComponentMapping | ScreenMapping;

const KEY = /^[a-z0-9][a-z0-9-]*$/;
/** Paper's node IDs, such as an artboard's or `root_node_p-1-0`. */
export const NODE = /^[A-Za-z0-9][A-Za-z0-9_:-]*$/;

/** Problems of a mapping file's structure; empty when it is sound. */
export function mappingProblems(mapping: Mapping): string[] {
  const problems: string[] = [];
  if (mapping.kind !== "components" && mapping.kind !== "screens") {
    return [`kind must be components or screens, not ${String((mapping as { kind?: unknown }).kind)}`];
  }
  const seen = new Set<string>();
  for (const member of mapping.members) {
    if (!KEY.test(member.key)) problems.push(`${member.key}: key must be lowercase letters, digits and hyphens`);
    if (seen.has(member.key)) problems.push(`${member.key}: duplicate key`);
    seen.add(member.key);
    if (typeof member.title !== "string" || member.title.trim() === "") problems.push(`${member.key}: title is empty`);
    if (mapping.kind === "components") {
      const component = member as ComponentMember;
      if (typeof component.paper?.node !== "string" || !NODE.test(component.paper.node)) problems.push(`${member.key}: paper.node is not a Paper node ID`);
      if (typeof component.story?.id !== "string" || !component.story.id.includes("--")) problems.push(`${member.key}: story.id is not a Storybook story ID`);
    } else {
      const screen = member as ScreenMember;
      if (typeof screen.route !== "string" || !screen.route.startsWith("/")) problems.push(`${member.key}: route must start with /`);
      const nodes = Object.entries(screen.paper ?? {});
      if (nodes.length === 0) problems.push(`${member.key}: no Paper artboard`);
      for (const [variant, node] of nodes) {
        if (typeof node !== "string" || !NODE.test(node)) problems.push(`${member.key}: paper.${variant} is not a Paper node ID`);
      }
    }
  }
  return problems;
}

/** Reads the mapping an entrypoint ref names, relative to the repository root. */
export function readMapping(root: string, ref: string): Mapping {
  const mapping = JSON.parse(readFileSync(resolve(root, ref), "utf8")) as Mapping;
  const problems = mappingProblems(mapping);
  if (problems.length > 0) throw new Error(`mapping ${ref} is invalid:\n${problems.join("\n")}`);
  return mapping;
}

/** The Paper nodes a member is rendered from, keyed by variant (`*` when every variant shares one). */
export function memberPaperNodes(mapping: Mapping, member: ComponentMember | ScreenMember): Record<string, string> {
  return mapping.kind === "components" ? { "*": (member as ComponentMember).paper.node } : (member as ScreenMember).paper;
}

/** Every node a mapping names, in mapping order, once. */
export function mappingNodes(mapping: Mapping): string[] {
  return [...new Set(mapping.members.flatMap((member) => Object.values(memberPaperNodes(mapping, member))))];
}
