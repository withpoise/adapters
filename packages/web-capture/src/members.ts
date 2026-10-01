// The members a web UI adapter discovers, whatever mapping they come from: a
// hand-written component or screen mapping, a flow ordered by its design, or
// the stories Storybook indexes. A member source resolves a scope's mapping
// into these; a design-tool's own component-to-code mapping, such as Figma
// Code Connect, would be one more source of the same shape.
import { planVariants, type UiDesignCell, type UiInventoryMember, type UiRequestCapture, type UiThumbnail, type VariantDesign } from "@jensvansteen/stele-adapter-kit";
import type { ScreenImplementation, StoryImplementation } from "./capture.ts";

/** How a member's implementation is rendered: its story, or its route in the running app. */
export type MemberImplementation = { kind: "component"; implementation: StoryImplementation } | { kind: "screen"; implementation: ScreenImplementation };

export interface DesignMember {
  key: string;
  kind: "component" | "screen" | "story" | "checkpoint";
  title: string;
  /** A flow checkpoint's place, 1, 2, … */
  order?: number;
  /** The design node per variant key, or `*` for every variant. */
  nodes: Record<string, string>;
  /** Why a variant needs no design of its own. */
  notApplicable: Record<string, string>;
  /** How the member is rendered; absent for a checkpoint no mapping entry implements. */
  implementation?: MemberImplementation;
  /** The variants whose journey recording this member carries. */
  recordings?: string[];
}

/** A member source: what a scope's mapping and its design make of the scope's members. */
export interface MemberSource {
  members: DesignMember[];
  /** A flow's checkpoints per variant, in the design's order, for recordings. */
  flow?: { user?: string; steps: Record<string, string[]> };
}

/** Each planned variant of a member, resolved against its nodes and reasons. */
export function memberVariants(member: DesignMember, planned: readonly string[]): VariantDesign[] {
  return planVariants(member.key, planned, member.nodes, member.notApplicable);
}

/**
 * A member's inventory entry: every planned variant listed with a render (and
 * a recording where the member carries one), and a design declaration for
 * each variant with a node or a reason. A variant with neither is left
 * undeclared, so Stele reports its design as missing.
 *
 * @implements req.designcoveragedata.3785b7237b9a
 */
export function inventoryMember(
  member: DesignMember,
  planned: readonly string[],
  sourceDigest: string,
  cell: (node: string, variant: string) => { locator: string; selector: string; digest: string; thumbnail?: UiThumbnail },
): UiInventoryMember {
  const variants: Record<string, UiRequestCapture["kind"][]> = {};
  const designs: Record<string, UiDesignCell> = {};
  for (const design of memberVariants(member, planned)) {
    variants[design.variant] = member.recordings?.includes(design.variant) === true ? ["render", "recording"] : ["render"];
    if (design.state === "present") {
      designs[design.variant] = cell(design.node, design.variant);
    } else if (design.state === "not-applicable") {
      designs[design.variant] = { notApplicable: design.reason };
    }
  }
  return {
    key: member.key,
    kind: member.kind,
    ...(member.order === undefined ? {} : { order: member.order }),
    title: member.title,
    sourceDigest,
    variants,
    ...(Object.keys(designs).length === 0 ? {} : { designs }),
  };
}

/** The design nodes of every member, once each, in member order. */
export function memberNodes(members: readonly DesignMember[]): string[] {
  return [...new Set(members.flatMap((member) => Object.values(member.nodes)))];
}
