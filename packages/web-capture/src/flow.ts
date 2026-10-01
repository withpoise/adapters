// A flow mapping: the design orders a flow scope's checkpoints, and the
// mapping says where each one is in the running app. The design provider
// reads each variant's source into its frames in order; everything after
// that, keying, aligning the variants, and planning the recording, is the
// same for every provider.
import { alignFlow } from "@jensvansteen/stele-adapter-kit";
import type { DesignMember, MemberSource } from "./members.ts";

/** The running app's side of one checkpoint, found by its design frame's name. */
export interface FlowCheckpoint {
  key: string;
  /** The design frame's name, the same in every variant's source. */
  frame: string;
  title?: string;
  route: string;
  ready?: string;
  click?: string;
  tolerance?: number;
  /** Why a variant needs no design of its own for this checkpoint. */
  notApplicable?: Record<string, string>;
}

export interface FlowMapping<Source> {
  kind: "flow";
  /** The user the whole journey is signed in as. */
  user?: string;
  /** Where each variant's checkpoints come from in the design. */
  sources: Record<string, Source>;
  /** The variants whose journey is recorded. */
  record?: string[];
  checkpoints: FlowCheckpoint[];
}

/** A frame of a variant's source, in the design's order. */
export interface DesignFrame {
  id: string;
  name: string;
}

const KEY = /^[a-z0-9][a-z0-9-]*$/;

/** A checkpoint key from a frame name: lowercase, with every other run of characters one hyphen. */
export function slugKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Problems of a flow mapping's structure, with the provider checking each source; empty when sound. */
export function flowMappingProblems<Source>(mapping: FlowMapping<Source>, sourceProblems: (variant: string, source: unknown) => string[]): string[] {
  const problems: string[] = [];
  if (!isRecord(mapping.sources) || Object.keys(mapping.sources).length === 0) {
    problems.push("sources must name a design source for at least one variant");
  } else {
    for (const [variant, source] of Object.entries(mapping.sources)) {
      problems.push(...sourceProblems(variant, source));
    }
  }
  if (mapping.user !== undefined && (typeof mapping.user !== "string" || mapping.user === "")) problems.push("user must be a user name");
  if (mapping.record !== undefined && (!Array.isArray(mapping.record) || !mapping.record.every((variant) => typeof variant === "string"))) {
    problems.push("record must list variant keys");
  }
  if (!Array.isArray(mapping.checkpoints)) {
    return [...problems, "checkpoints must be a list"];
  }
  const keys = new Set<string>();
  const frames = new Set<string>();
  for (const checkpoint of mapping.checkpoints) {
    const name = String(checkpoint.key);
    if (!KEY.test(name)) problems.push(`${name}: key must be lowercase letters, digits and hyphens`);
    if (keys.has(name)) problems.push(`${name}: duplicate key`);
    keys.add(name);
    if (typeof checkpoint.frame !== "string" || checkpoint.frame.trim() === "") problems.push(`${name}: frame must name the design frame`);
    else if (frames.has(checkpoint.frame.trim())) problems.push(`${name}: frame ${checkpoint.frame} is mapped twice`);
    else frames.add(checkpoint.frame.trim());
    if (typeof checkpoint.route !== "string" || !checkpoint.route.startsWith("/")) problems.push(`${name}: route must start with /`);
    if (checkpoint.notApplicable !== undefined && (!isRecord(checkpoint.notApplicable) || !Object.values(checkpoint.notApplicable).every((reason) => typeof reason === "string" && reason !== ""))) {
      problems.push(`${name}: notApplicable must map variants to reasons`);
    }
  }
  return problems;
}

/**
 * Refuses a flow mapping whose sources or recordings name a variant the scope
 * does not plan.
 *
 * @implements req.designflows.1ba27307eb8d
 */
export function flowPlanProblems<Source>(mapping: FlowMapping<Source>, planned: readonly string[]): string[] {
  const problems: string[] = [];
  for (const variant of Object.keys(mapping.sources)) {
    if (!planned.includes(variant)) problems.push(`sources names variant ${variant}, which the scope does not plan`);
  }
  for (const variant of mapping.record ?? []) {
    if (!planned.includes(variant)) problems.push(`record names variant ${variant}, which the scope does not plan`);
  }
  return problems;
}

/**
 * The flow's checkpoints from each variant's frames in the design's order:
 * keyed by the mapping entry that names the frame, else by the frame's name;
 * ordered by the first variant with a source, with later variants inserting
 * what they add; and the journey recorded on the last checkpoint.
 *
 * @implements req.designflows.aa4e2736cff6
 */
export function buildFlow<Source>(mapping: FlowMapping<Source>, planned: readonly string[], framesByVariant: ReadonlyMap<string, readonly DesignFrame[]>): MemberSource {
  const entries = new Map(mapping.checkpoints.map((checkpoint) => [checkpoint.frame.trim(), checkpoint]));
  const orders: { variant: string; keys: string[] }[] = [];
  const frameOf = new Map<string, { title: string; nodes: Record<string, string> }>();
  for (const variant of planned) {
    const frames = framesByVariant.get(variant);
    if (frames === undefined) {
      continue;
    }
    const keys: string[] = [];
    const namedBy = new Map<string, string>();
    for (const frame of frames) {
      const name = frame.name.trim();
      const key = entries.get(name)?.key ?? slugKey(name);
      if (key === "") {
        throw new Error(`variant ${variant}: frame ${frame.id} has no name to key its checkpoint by`);
      }
      const other = namedBy.get(key);
      if (other !== undefined) {
        throw new Error(`variant ${variant}: frames "${other}" and "${frame.name}" both make checkpoint ${key}`);
      }
      namedBy.set(key, frame.name);
      keys.push(key);
      const found = frameOf.get(key) ?? { title: name, nodes: {} };
      found.nodes[variant] = frame.id;
      frameOf.set(key, found);
    }
    orders.push({ variant, keys });
  }
  const byKey = new Map(mapping.checkpoints.map((checkpoint) => [checkpoint.key, checkpoint]));
  const order = alignFlow(orders);
  const members = order.map((key, index): DesignMember => {
    const entry = byKey.get(key);
    const frame = frameOf.get(key) ?? { title: key, nodes: {} };
    return {
      key,
      kind: "checkpoint",
      title: entry?.title ?? frame.title,
      order: index + 1,
      nodes: frame.nodes,
      notApplicable: entry?.notApplicable ?? {},
      ...(entry === undefined
        ? {}
        : {
            implementation: {
              kind: "screen" as const,
              implementation: {
                route: entry.route,
                ...(mapping.user === undefined ? {} : { user: mapping.user }),
                ...(entry.ready === undefined ? {} : { ready: entry.ready }),
                ...(entry.click === undefined ? {} : { click: entry.click }),
                ...(entry.tolerance === undefined ? {} : { tolerance: entry.tolerance }),
              },
            },
          }),
    };
  });
  const last = members.at(-1);
  if (last !== undefined && (mapping.record ?? []).length > 0) {
    last.recordings = planned.filter((variant) => mapping.record?.includes(variant) === true);
  }
  return {
    members,
    flow: {
      ...(mapping.user === undefined ? {} : { user: mapping.user }),
      steps: Object.fromEntries(orders.map(({ variant, keys }) => [variant, order.filter((key) => keys.includes(key))])),
    },
  };
}

/** Why a flow checkpoint cannot be captured: no mapping entry gives it a route. */
export function unmappedCheckpointReason(key: string): string {
  return `checkpoint ${key} has no route: no entry of the flow mapping names its frame`;
}
