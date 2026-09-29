/**
 * The project-owned mapping between Figma and the web code that the adapter reads. A UI scope's
 * entrypoint ref names one mapping file; its members become the scope's inventory.
 *
 * - A component mapping pairs one Figma component (a variant of a component set) with the
 *   Storybook story that renders the code component in the same state.
 * - A screen mapping pairs a route of the running app, optionally signed in as a user, with the
 *   design frame of each viewport the design has.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface ComponentMember {
  /** The Stele member key: lowercase letters, digits and hyphens. */
  key: string;
  title: string;
  /** The Figma component (variant) node rendered as the expected image, and its component set. */
  figma: { node: string; set: string; setName: string; variant: string };
  /** The code component, for review; the adapter never reads it. */
  code?: { component: string; file: string };
  /** Storybook story ID, with args that put the story into the variant's state. */
  story: { id: string; args?: Record<string, string | number | boolean> };
  /** The story viewport's width; by default the design's width plus the padded layout's sides. */
  viewportWidth?: number;
  /** Share of mismatched pixels still judged a match; defaults to COMPONENT_TOLERANCE. */
  tolerance?: number;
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

export type Mapping = ComponentMapping | ScreenMapping;

const KEY = /^[a-z0-9][a-z0-9-]*$/;
const NODE = /^\d+[:-]\d+$/;

/** Problems of a mapping file's structure; empty when it is sound. */
export function mappingProblems(mapping: Mapping): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const member of mapping.members) {
    if (!KEY.test(member.key))
      problems.push(`${member.key}: key must be lowercase letters, digits and hyphens`);
    if (seen.has(member.key)) problems.push(`${member.key}: duplicate key`);
    seen.add(member.key);
    if (!member.title.trim()) problems.push(`${member.key}: title is empty`);
    if (mapping.kind === 'components') {
      const component = member as ComponentMember;
      if (!NODE.test(component.figma.node))
        problems.push(`${member.key}: figma.node is not a node ID`);
      if (!component.story.id.includes('--'))
        problems.push(`${member.key}: story.id is not a Storybook story ID`);
    } else {
      const screen = member as ScreenMember;
      if (!screen.route.startsWith('/')) problems.push(`${member.key}: route must start with /`);
      const frames = Object.entries(screen.figma);
      if (frames.length === 0) problems.push(`${member.key}: no Figma frame`);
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

/** The Figma nodes a member is rendered from, keyed by variant (`*` when every variant shares one). */
export function memberFigmaNodes(
  mapping: Mapping,
  member: ComponentMember | ScreenMember,
): Record<string, string> {
  return mapping.kind === 'components'
    ? { '*': (member as ComponentMember).figma.node }
    : (member as ScreenMember).figma;
}
