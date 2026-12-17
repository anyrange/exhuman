import { useAtomValue } from "@effect/atom-react";
import type { CatalogKind } from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { invoke } from "~/rpc/commands";
import { UnexpectedOutput } from "~/rpc/errors";
import { CLIENT_LABEL, exhRuntime } from "~/state/runtime";

export const CatalogEntry = Schema.Struct({
  id: Schema.String,
  name: Schema.optionalKey(Schema.String),
  seconds: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
});
export type CatalogEntry = typeof CatalogEntry.Type;

const CatalogOutput = Schema.Record(Schema.String, Schema.Array(CatalogEntry));

export const decodeCatalog = (kind: CatalogKind, output: unknown) =>
  Schema.decodeUnknownEffect(CatalogOutput)(output).pipe(
    Effect.map((catalog) => catalog[kind] ?? []),
    Effect.mapError(
      (error) =>
        new UnexpectedOutput({ command: "catalog.list", detail: `${kind}: ${error.message}` }),
    ),
  );

// Catalogs do not change with edits, so unlike commandQueryAtom this never
// refetches when the revision moves.
const catalogFamily = Atom.family((key: string) => {
  const { kind, session }: { readonly kind: CatalogKind; readonly session: string } =
    JSON.parse(key);
  return exhRuntime
    .atom(
      invoke("catalog.list", { kind }, { client: CLIENT_LABEL, session }).pipe(
        Effect.flatMap((result) => decodeCatalog(kind, result.output)),
      ),
    )
    .pipe(Atom.setIdleTTL("10 minutes"));
});

export const catalogAtom = (kind: CatalogKind, session: string) =>
  catalogFamily(JSON.stringify({ kind, session }));

export const useCatalog = (kind: CatalogKind, session: string) =>
  useAtomValue(catalogAtom(kind, session));

export const entriesOf = (
  result: AsyncResult.AsyncResult<ReadonlyArray<CatalogEntry>, unknown>,
): ReadonlyArray<CatalogEntry> => AsyncResult.getOrElse(result, () => []);

export const humanize = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const labelOf = (entry: CatalogEntry) => entry.name ?? humanize(entry.id);
