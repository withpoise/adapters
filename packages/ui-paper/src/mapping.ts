// The project-owned mapping between Paper and the web code. A UI scope's
// entrypoint ref names one mapping file; its members become the scope's
// inventory. The shape is @jensvansteen/stele-ui-figma's, with `paper` naming Paper nodes.
//
// - A component mapping pairs one Paper node with the Storybook story that
//   renders the code component in the same state.
// - A screen mapping pairs a route of the running app, optionally signed in as
//   a user, with the Paper artboard of each viewport the design has.
// - A flow mapping takes a flow's checkpoints from the artboards of a Paper
//   page in reading order, and says where each is in the running app.
// - A storybook mapping takes a component set's members from Storybook's
//   index and their designs from each story's `parameters.design`.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { UiRequestScope } from "@jensvansteen/stele-adapter-kit";
import {
  type FlowMapping,
  flowMappingProblems,
  type ScreenImplementation,
  type StorybookMapping,
  type StoryImplementation,
  type StoryOverride,
  storybookMappingProblems,
} from "@jensvansteen/stele-web-capture";

export interface ComponentMember extends StoryImplementation {
  /** The Stele member key: lowercase letters, digits and hyphens. */
  key: string;
  title: string;
  /** The Paper node rendered as the expected image; `variants` names another node for a planned variant. */
  paper: { node: string; variants?: Record<string, string> };
  /** The code component, for review; the adapter never reads it. */
  code?: { component: string; file: string };
  /** Why a planned variant needs no design of its own. */
  notApplicable?: Record<string, string>;
  note?: string;
}

export interface ScreenMember extends ScreenImplementation {
  key: string;
  title: string;
  /** The route file, for review; the adapter never reads it. */
  routeFile?: string;
  /** The Paper artboard per planned variant key, such as `desktop` and `mobile`. */
  paper: Record<string, string>;
  /** Why a planned variant needs no design of its own. */
  notApplicable?: Record<string, string>;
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

/** Where one variant's checkpoints come from: the artboards of a Paper page. Paper has no prototype links. */
export interface PaperFlowSource {
  page: string;
}

export type PaperFlowMapping = FlowMapping<PaperFlowSource>;

/** A hand-written override of a story member, with the Paper node that replaces its linked design. */
export interface PaperStoryOverride extends StoryOverride {
  paper?: { node: string; variants?: Record<string, string> };
}

export type PaperStorybookMapping = StorybookMapping<PaperStoryOverride>;

export type Mapping = ComponentMapping | ScreenMapping | PaperFlowMapping | PaperStorybookMapping;

const KEY = /^[a-z0-9][a-z0-9-]*$/;
/** Paper's node IDs, such as an artboard's or `root_node_p-1-0`. */
export const NODE = /^[A-Za-z0-9][A-Za-z0-9_:-]*$/;
/** Paper's page IDs, as a file URL's page segment shows them. */
export const PAGE = /^[0-9A-Za-z_-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reasonsProblems(key: string, reasons: unknown): string[] {
  return reasons === undefined || (isRecord(reasons) && Object.values(reasons).every((reason) => typeof reason === "string" && reason !== ""))
    ? []
    : [`${key}: notApplicable must map variants to reasons`];
}

/** Problems of one variant's flow source; a Paper source is a page, since Paper has no prototypes. */
export function flowSourceProblems(variant: string, source: unknown): string[] {
  if (!isRecord(source) || Object.keys(source).length !== 1 || source["page"] === undefined) {
    const kind = isRecord(source) ? Object.keys(source).join(", ") : typeof source;
    return [`sources.${variant}: a Paper flow source is a page ({"page": "<page id>"}), not ${kind}; Paper has no prototype links`];
  }
  return typeof source["page"] === "string" && PAGE.test(source["page"]) ? [] : [`sources.${variant}.page is not a Paper page ID`];
}

/** Problems of a mapping file's structure; empty when it is sound. */
// @implements req.plannedscreens.4716162b9487
export function mappingProblems(mapping: Mapping): string[] {
  if (mapping.kind === "flow") {
    return flowMappingProblems(mapping, flowSourceProblems);
  }
  if (mapping.kind === "storybook") {
    const problems = storybookMappingProblems(mapping);
    for (const [id, override] of Object.entries(mapping.members ?? {})) {
      if (override.paper !== undefined && (typeof override.paper.node !== "string" || !NODE.test(override.paper.node))) problems.push(`${id}: paper.node is not a Paper node ID`);
      problems.push(...reasonsProblems(id, override.notApplicable));
    }
    return problems;
  }
  if (mapping.kind !== "components" && mapping.kind !== "screens") {
    return [`kind must be components, screens, flow, or storybook, not ${String((mapping as { kind?: unknown }).kind)}`];
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const member of mapping.members) {
    if (!KEY.test(member.key)) problems.push(`${member.key}: key must be lowercase letters, digits and hyphens`);
    if (seen.has(member.key)) problems.push(`${member.key}: duplicate key`);
    seen.add(member.key);
    if (typeof member.title !== "string" || member.title.trim() === "") problems.push(`${member.key}: title is empty`);
    problems.push(...reasonsProblems(member.key, member.notApplicable));
    if (mapping.kind === "components") {
      const component = member as ComponentMember;
      if (typeof component.paper?.node !== "string" || !NODE.test(component.paper.node)) problems.push(`${member.key}: paper.node is not a Paper node ID`);
      for (const [variant, node] of Object.entries(component.paper?.variants ?? {})) {
        if (typeof node !== "string" || !NODE.test(node)) problems.push(`${member.key}: paper.variants.${variant} is not a Paper node ID`);
      }
      if (typeof component.story?.id !== "string" || !component.story.id.includes("--")) problems.push(`${member.key}: story.id is not a Storybook story ID`);
    } else {
      const screen = member as ScreenMember;
      if (typeof screen.route !== "string" || !screen.route.startsWith("/")) problems.push(`${member.key}: route must start with /`);
      if (!isRecord(screen.paper)) problems.push(`${member.key}: paper must be an object (use {} for a planned screen)`);
      const nodes = Object.entries(screen.paper ?? {});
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

/** The scope kind each mapping kind maps. */
export function scopeKindOf(mapping: Mapping): UiRequestScope["kind"] {
  return mapping.kind === "flow" ? "flow" : mapping.kind === "screens" ? "surface-set" : "component-set";
}

/**
 * Refuses a mapping of a kind that does not map the scope's kind.
 *
 * @implements req.designflows.1ba27307eb8d
 */
export function checkMappingFits(mapping: Mapping, scope: Pick<UiRequestScope, "id" | "kind">): void {
  if (scopeKindOf(mapping) !== scope.kind) {
    throw new Error(`scope ${scope.id} is a ${scope.kind}, but its mapping is a ${mapping.kind} mapping, which maps a ${scopeKindOf(mapping)}`);
  }
}

/** The Paper nodes a component or screen member is rendered from, keyed by variant (`*` when every variant shares one). */
export function memberPaperNodes(mapping: ComponentMapping | ScreenMapping, member: ComponentMember | ScreenMember): Record<string, string> {
  if (mapping.kind === "components") {
    const component = member as ComponentMember;
    return { "*": component.paper.node, ...(component.paper.variants ?? {}) };
  }
  return (member as ScreenMember).paper;
}
