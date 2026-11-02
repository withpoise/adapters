/**
 * The project-owned mapping between Figma and the web code that the adapter reads. A UI scope's
 * entrypoint ref names one mapping file; its members become the scope's inventory.
 *
 * - A component mapping pairs one Figma component (a variant of a component set) with the
 *   Storybook story that renders the code component in the same state.
 * - A screen mapping pairs a route of the running app, optionally signed in as a user, with the
 *   design frame of each viewport the design has.
 * - A flow mapping lets the design order a flow's checkpoints (the frames of a section or page,
 *   or a prototype's path) and says where each checkpoint is in the running app.
 * - A storybook mapping takes a component set's members from Storybook's index and their designs
 *   from each story's `parameters.design`, with hand-written overrides.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { UiRequestScope } from '@jensvansteen/stele-adapter-kit';
import {
  type FlowMapping,
  flowMappingProblems,
  type StorybookMapping,
  type StoryOverride,
  storybookMappingProblems,
} from '@jensvansteen/stele-web-capture';

export interface ComponentMember {
  /** The Stele member key: lowercase letters, digits and hyphens. */
  key: string;
  title: string;
  /**
   * The Figma component (variant) node rendered as the expected image, and its component set;
   * `variants` names another node for a planned variant.
   */
  figma: { node: string; set?: string; setName?: string; variant?: string; variants?: Record<string, string> };
  /** The code component, for review; the adapter never reads it. */
  code?: { component: string; file: string };
  /** Storybook story ID, with args that put the story into the variant's state. */
  story: { id: string; args?: Record<string, string | number | boolean> };
  /** The story viewport's width; by default the design's width plus the padded layout's sides. */
  viewportWidth?: number;
  /** Share of mismatched pixels still judged a match; defaults to COMPONENT_TOLERANCE. */
  tolerance?: number;
  /** Why a planned variant needs no design of its own. */
  notApplicable?: Record<string, string>;
  note?: string;
}

export interface ScreenMember {
  key: string;
  title: string;
  /** The URL path opened in the running app. */
  route: string;
  /** The route file, for review; the adapter never reads it. */
  routeFile?: string;
  /** The user signed in first, with the configured sign-in. */
  user?: string;
  /** The design frame per planned variant key, such as `desktop` and `mobile`. */
  figma: Record<string, string>;
  /** A selector the screen shows once its data arrived. */
  ready?: string;
  /** The accessible name of a button or link to activate after loading, for a screen with no URL of its own. */
  click?: string;
  tolerance?: number;
  /** Why a planned variant needs no design of its own. */
  notApplicable?: Record<string, string>;
  note?: string;
}

export interface ComponentMapping {
  kind: 'components';
  members: ComponentMember[];
}

export interface ScreenMapping {
  kind: 'screens';
  members: ScreenMember[];
}

/** Where one variant's checkpoints come from: a section's or page's frames, or a prototype's path. */
export type FigmaFlowSource =
  | { section: string }
  | { page: string }
  | { prototype: { page: string; start: string; via?: Record<string, string> } };

export type FigmaFlowMapping = FlowMapping<FigmaFlowSource>;

/** A hand-written override of a story member, with the Figma node that replaces its linked design. */
export interface FigmaStoryOverride extends StoryOverride {
  figma?: { node: string; variants?: Record<string, string> };
}

export type FigmaStorybookMapping = StorybookMapping<FigmaStoryOverride>;

export type Mapping = ComponentMapping | ScreenMapping | FigmaFlowMapping | FigmaStorybookMapping;

const KEY = /^[a-z0-9][a-z0-9-]*$/;
const NODE = /^\d+[:-]\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function reasonsProblems(key: string, reasons: unknown): string[] {
  return reasons === undefined || (isRecord(reasons) && Object.values(reasons).every((reason) => typeof reason === 'string' && reason !== ''))
    ? []
    : [`${key}: notApplicable must map variants to reasons`];
}

/** Problems of one variant's flow source; a Figma source is a section, a page, or a prototype. */
export function flowSourceProblems(variant: string, source: unknown): string[] {
  if (!isRecord(source) || Object.keys(source).length !== 1) {
    return [`sources.${variant} must be one of {"section": node}, {"page": node}, or {"prototype": {"page", "start", "via"?}}`];
  }
  const [kind, value] = Object.entries(source)[0] ?? [];
  if (kind === 'section' || kind === 'page') {
    return typeof value === 'string' && NODE.test(value) ? [] : [`sources.${variant}.${kind} is not a node ID`];
  }
  if (kind === 'prototype') {
    if (!isRecord(value) || typeof value['page'] !== 'string' || !NODE.test(value['page']) || typeof value['start'] !== 'string' || value['start'] === '') {
      return [`sources.${variant}.prototype must name its page's node ID and its starting point`];
    }
    const via = value['via'];
    if (via !== undefined && !(isRecord(via) && Object.entries(via).every(([from, to]) => NODE.test(from) && typeof to === 'string' && NODE.test(to)))) {
      return [`sources.${variant}.prototype.via must map frame node IDs to destination node IDs`];
    }
    return [];
  }
  return [`sources.${variant}: a Figma flow source is a section, a page, or a prototype, not ${String(kind)}`];
}

/** Problems of a mapping file's structure; empty when it is sound. */
// @implements req.plannedscreens.4716162b9487
export function mappingProblems(mapping: Mapping): string[] {
  if (mapping.kind === 'flow') {
    return flowMappingProblems(mapping, flowSourceProblems);
  }
  if (mapping.kind === 'storybook') {
    const problems = storybookMappingProblems(mapping);
    for (const [id, override] of Object.entries(mapping.members ?? {})) {
      if (override.figma !== undefined && (typeof override.figma.node !== 'string' || !NODE.test(override.figma.node))) problems.push(`${id}: figma.node is not a node ID`);
      problems.push(...reasonsProblems(id, override.notApplicable));
    }
    return problems;
  }
  if (mapping.kind !== 'components' && mapping.kind !== 'screens') {
    return [`kind must be components, screens, flow, or storybook, not ${String((mapping as { kind?: unknown }).kind)}`];
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const member of mapping.members) {
    if (!KEY.test(member.key))
      problems.push(`${member.key}: key must be lowercase letters, digits and hyphens`);
    if (seen.has(member.key)) problems.push(`${member.key}: duplicate key`);
    seen.add(member.key);
    if (!member.title.trim()) problems.push(`${member.key}: title is empty`);
    problems.push(...reasonsProblems(member.key, member.notApplicable));
    if (mapping.kind === 'components') {
      const component = member as ComponentMember;
      if (!NODE.test(component.figma.node))
        problems.push(`${member.key}: figma.node is not a node ID`);
      for (const [variant, node] of Object.entries(component.figma.variants ?? {})) {
        if (!NODE.test(node)) problems.push(`${member.key}: figma.variants.${variant} is not a node ID`);
      }
      if (!component.story.id.includes('--'))
        problems.push(`${member.key}: story.id is not a Storybook story ID`);
    } else {
      const screen = member as ScreenMember;
      if (!screen.route.startsWith('/')) problems.push(`${member.key}: route must start with /`);
      if (!isRecord(screen.figma)) problems.push(`${member.key}: figma must be an object (use {} for a planned screen)`);
      const frames = Object.entries(screen.figma ?? {});
      for (const [variant, node] of frames) {
        if (!NODE.test(node)) problems.push(`${member.key}: figma.${variant} is not a node ID`);
      }
    }
  }
  return problems;
}

/** Reads the mapping an entrypoint ref names, relative to the repository root. */
export function readMapping(root: string, ref: string): Mapping {
  const mapping = JSON.parse(readFileSync(resolve(root, ref), 'utf8')) as Mapping;
  const problems = mappingProblems(mapping);
  if (problems.length > 0) throw new Error(`mapping ${ref} is invalid:\n${problems.join('\n')}`);
  return mapping;
}

/** The scope kind each mapping kind maps. */
export function scopeKindOf(mapping: Mapping): UiRequestScope['kind'] {
  return mapping.kind === 'flow' ? 'flow' : mapping.kind === 'screens' ? 'surface-set' : 'component-set';
}

/**
 * Refuses a mapping of a kind that does not map the scope's kind.
 *
 * @implements req.designflows.1ba27307eb8d
 */
export function checkMappingFits(mapping: Mapping, scope: Pick<UiRequestScope, 'id' | 'kind'>): void {
  if (scopeKindOf(mapping) !== scope.kind) {
    throw new Error(`scope ${scope.id} is a ${scope.kind}, but its mapping is a ${mapping.kind} mapping, which maps a ${scopeKindOf(mapping)}`);
  }
}

/** The Figma nodes a component or screen member is rendered from, keyed by variant (`*` when every variant shares one). */
export function memberFigmaNodes(
  mapping: ComponentMapping | ScreenMapping,
  member: ComponentMember | ScreenMember,
): Record<string, string> {
  if (mapping.kind === 'components') {
    const component = member as ComponentMember;
    return { '*': component.figma.node, ...(component.figma.variants ?? {}) };
  }
  return (member as ScreenMember).figma;
}
