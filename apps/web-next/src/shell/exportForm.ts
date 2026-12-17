import type { CommandInput, ExportFormat } from "@exhuman/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ClientError } from "~/rpc/errors";

const TEXTURED: ReadonlySet<ExportFormat> = new Set(["glb", "maps", "faceMaps", "assembly"]);

export const isTextured = (format: ExportFormat) => TEXTURED.has(format);

export const exportInput = ({
  format,
  resolution,
  out,
}: {
  readonly format: ExportFormat;
  readonly resolution: number;
  readonly out: string;
}): CommandInput<"export"> => ({
  format,
  ...(isTextured(format) ? { resolution } : {}),
  ...(out.trim() !== "" ? { out: out.trim() } : {}),
});

export const hasRig = (keys: unknown) => Array.isArray(keys) && keys.includes("rig");

export const saysUnavailable = (error: ClientError) => error._tag === "FeatureUnavailable";

const Summary = Schema.Struct({
  meshes: Schema.Finite,
  skins: Schema.Finite,
  joints: Schema.Array(Schema.Finite),
  materials: Schema.Finite,
});

const decodeSummary = Schema.decodeUnknownOption(Summary);

const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;

export const glbLine = (glb: unknown) =>
  Option.getOrUndefined(
    Option.map(decodeSummary(glb), ({ meshes, skins, joints, materials }) =>
      [
        meshes === 1 ? "1 mesh" : `${meshes} meshes`,
        count(skins, "skin"),
        count(joints[0] ?? 0, "joint"),
        count(materials, "material"),
      ].join(", "),
    ),
  );
