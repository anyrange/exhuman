import * as Schema from "effect/Schema";
import { defineCommand } from "../command.ts";
import { StateHash, withDefault } from "../primitives.ts";

export const CATALOG_KINDS = [
  "presets",
  "hairstyles",
  "garments",
  "looks",
  "poses",
  "clips",
  "expressions",
  "eyes",
  "skins",
  "tones",
  "finishes",
  "lights",
  "views",
  "crops",
  "lashes",
  "handPresets",
  "footPresets",
  "fabrics",
  "exports",
] as const;
export const CatalogKind = Schema.Literals(CATALOG_KINDS);
export type CatalogKind = typeof CatalogKind.Type;

export const stateGet = defineCommand({
  name: "state.get",
  group: "state",
  scope: "session",
  runsIn: "daemon",
  readOnly: true,
  mcp: true,
  summary:
    "Read the editor state (the project JSON), optionally one dotted path, pruned to a depth.",
  description: [
    "The state is the same JSON a .humanoit project stores (ctx.s). Top-level keys include:",
    "targets (pinned body measurements by control id), detail, pose, angles, head (face values, expression),",
    "digits, look (skin, hair, eyes, lighting...), wardrobe (garments), camera, attachments.",
    "Use --path look.hairColor or --path wardrobe.items.0 and --depth to keep responses small.",
  ].join("\n"),
  input: Schema.Struct({
    path: Schema.optionalKey(
      Schema.String.annotate({
        description: 'Dotted path, e.g. "look.groom" or "wardrobe.items.0.regions.whole"',
      }),
    ),
    depth: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 }))
      .annotate({ description: "Collapse objects deeper than this" })
      .pipe(withDefault(2)),
    keys: Schema.Boolean.annotate({ description: "Only list the keys at this path" }).pipe(
      withDefault(false),
    ),
  }),
  output: Schema.Struct({ path: Schema.String, value: Schema.Unknown, stateHash: StateHash }),
  positional: ["path"],
  examples: [
    { cli: "--session hero state.get", note: "top-level overview" },
    { cli: "--session hero state.get look.groom --depth 3" },
    { cli: "--session hero state.get wardrobe.items --depth 1" },
  ],
});

export const stateSet = defineCommand({
  name: "state.set",
  group: "state",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary:
    "Low-level: set one state path through the editor's edit pipeline (prefer the typed commands).",
  description: [
    "Writes value at a dotted path inside ctx.edit(), so the scene re-solves and the step is journaled like any panel edit.",
    "Use this for controls that have no dedicated command (e.g. look.keyWarmth, head.detailScale).",
    "Set --measure true for body measurement targets (re-runs the body solver) and --remove true to delete the key.",
    "The editor validates nothing here beyond what its own draw does; invalid values are rolled back if the redraw throws.",
  ].join("\n"),
  input: Schema.Struct({
    path: Schema.String.check(Schema.isMinLength(1)).annotate({
      description: 'Dotted path under the state, e.g. "look.exposure"',
    }),
    value: Schema.optionalKey(
      Schema.Json.annotate({ description: "JSON value (CLI: parsed as JSON when possible)" }),
    ),
    remove: Schema.Boolean.pipe(withDefault(false)),
    measure: Schema.Boolean.annotate({
      description: "Re-solve body measurements (for targets/detail paths)",
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({ path: Schema.String, value: Schema.Unknown }),
  positional: ["path", "value"],
  examples: [
    { cli: "--session hero state.set look.exposure 0.5" },
    { cli: "--session hero state.set look.backdrop '\"#202020\"'" },
  ],
});

export const catalogList = defineCommand({
  name: "catalog.list",
  group: "state",
  scope: "session",
  runsIn: "page",
  readOnly: true,
  mcp: true,
  summary:
    "Everything you can pick: presets, hairstyles, garments, looks, poses, clips, expressions, eyes, skins, lights, views.",
  input: Schema.Struct({
    kind: Schema.optionalKey(
      CatalogKind.annotate({ description: "One catalog (default: all, names only)" }),
    ),
  }),
  output: Schema.Record(Schema.String, Schema.Unknown),
  positional: ["kind"],
  examples: [
    { cli: "--session hero catalog.list" },
    { cli: "--session hero catalog.list garments" },
  ],
});

export const stateCommands = [stateGet, stateSet, catalogList] as const;
