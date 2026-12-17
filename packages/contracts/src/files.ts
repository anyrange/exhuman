import * as Schema from "effect/Schema";
import { FilePath } from "./primitives.ts";

export const FILE_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".obj": "text/plain",
  ".csv": "text/csv",
  ".zip": "application/zip",
  ".exhuman": "application/zip",
  ".humanoit": "application/zip",
  ".json": "application/json",
} as const;

export const FILE_CHUNK_BYTES = 1024 * 1024;

export const FileRequest = Schema.Struct({
  path: FilePath.annotate({
    description:
      "A file this daemon produced, or one under ~/.exhuman/renders or ~/.exhuman/exports",
  }),
});
export type FileRequest = typeof FileRequest.Type;

export const FileHeader = Schema.Struct({
  type: Schema.Literal("header"),
  name: Schema.String.annotate({ description: "Base name, safe for a download" }),
  mimeType: Schema.String,
  size: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type FileHeader = typeof FileHeader.Type;

export const FileChunk = Schema.Struct({
  type: Schema.Literal("chunk"),
  offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  bytes: Schema.Uint8Array.check(Schema.isMaxLength(FILE_CHUNK_BYTES)),
});
export type FileChunk = typeof FileChunk.Type;

export const FilePart = Schema.Union([FileHeader, FileChunk]);
export type FilePart = typeof FilePart.Type;
