import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Cause from "effect/Cause";
import { invoke } from "~/rpc/commands";
import { UnexpectedOutput } from "~/rpc/errors";
import { CLIENT_LABEL, exhRuntime } from "~/state/runtime";

const catalogs = {
  hairstyles: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    color: Schema.NullOr(Schema.String),
    source: Schema.String,
  }),
  lashes: Schema.Struct({ id: Schema.String, name: Schema.String }),
  garments: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    type: Schema.String,
    slot: Schema.NullOr(Schema.String),
    accessory: Schema.Boolean,
  }),
  looks: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    garments: Schema.Array(Schema.String),
  }),
  fabrics: Schema.Struct({ id: Schema.String }),
};

export type CatalogKind = keyof typeof catalogs;
export type CatalogRow<K extends CatalogKind> = (typeof catalogs)[K]["Type"];

export const decodeCatalog = <K extends CatalogKind>(kind: K, output: unknown) =>
  Schema.decodeUnknownEffect(
    Schema.Record(Schema.String, Schema.Array(catalogs[kind] as Schema.Codec<CatalogRow<K>>)),
  )(output).pipe(
    Effect.map((decoded) => decoded[kind] ?? []),
    Effect.mapError(
      (error) => new UnexpectedOutput({ command: "catalog.list", detail: error.message }),
    ),
  );

const catalogFamily = <K extends CatalogKind>(kind: K) =>
  Atom.family((session: string) =>
    exhRuntime.atom(
      invoke("catalog.list", { kind }, { client: CLIENT_LABEL, session }).pipe(
        Effect.flatMap((result) => decodeCatalog(kind, result.output)),
      ),
    ),
  );

const atoms = {
  hairstyles: catalogFamily("hairstyles"),
  lashes: catalogFamily("lashes"),
  garments: catalogFamily("garments"),
  looks: catalogFamily("looks"),
  fabrics: catalogFamily("fabrics"),
};

export interface Catalog<A> {
  readonly rows: ReadonlyArray<A>;
  readonly loading: boolean;
  readonly error: Error | undefined;
  readonly retry: () => void;
}

export function useCatalog<K extends CatalogKind>(
  session: string,
  kind: K,
): Catalog<CatalogRow<K>> {
  const atom = atoms[kind](session) as Atom.Atom<
    AsyncResult.AsyncResult<ReadonlyArray<CatalogRow<K>>, Error>
  >;
  const result = useAtomValue(atom);
  const retry = useAtomRefresh(atom);
  const cause = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined;
  return {
    rows: AsyncResult.getOrElse(result, () => []),
    loading: !AsyncResult.isSuccess(result) && !AsyncResult.isFailure(result),
    error:
      cause === undefined ? undefined : cause instanceof Error ? cause : new Error(String(cause)),
    retry,
  };
}
