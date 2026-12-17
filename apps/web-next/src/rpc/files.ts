import type { FileHeader, NotFound } from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as Stream from "effect/Stream";
import { ExhClient } from "./ExhClient";

export interface DownloadedFile {
  readonly header: FileHeader;
  readonly blob: Blob;
}

export const readFile = Effect.fn("ExhClient.readFile")(function* (path: string) {
  const client = yield* ExhClient;
  let header: FileHeader | undefined;
  const parts: Array<Uint8Array<ArrayBuffer>> = [];
  yield* Stream.runForEach(client["Files.Read"]({ path }), (part) =>
    Effect.sync(() => {
      if (part.type === "header") header = part;
      else parts.push(new Uint8Array(part.bytes));
    }),
  );
  const resolved = header ?? {
    type: "header" as const,
    name: path.split("/").at(-1) ?? "download",
    mimeType: "application/octet-stream",
    size: 0,
  };
  return {
    header: resolved,
    blob: new Blob(parts, { type: resolved.mimeType }),
  } satisfies DownloadedFile;
});

export type ReadFileError = NotFound | RpcClientError;
