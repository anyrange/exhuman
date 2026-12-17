import type { CommandInput } from "@exhuman/contracts";
import { useAtomValue } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { invoke } from "~/rpc/commands";
import { CLIENT_LABEL, exhRuntime } from "~/state/runtime";

export type CatalogKind = NonNullable<CommandInput<"catalog.list">["kind"]>;

const CatalogEntry = Schema.Struct({
  id: Schema.Union([Schema.String, Schema.Finite]),
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type CatalogEntry = typeof CatalogEntry.Type;

const decodeEntries = Schema.decodeUnknownEffect(Schema.Array(CatalogEntry));

// Catalogs do not depend on the character, so this does not go through commandQueryAtom, which
// reads again on every revision.
const catalogFamily = Atom.family((key: string) => {
  const { kind, session }: { kind: CatalogKind; session: string } = JSON.parse(key);
  return Atom.keepAlive(
    exhRuntime.atom(
      invoke("catalog.list", { kind }, { client: CLIENT_LABEL, session }).pipe(
        Effect.flatMap((result) => decodeEntries(result.output[kind])),
      ),
    ),
  );
});

export const catalogAtom = (kind: CatalogKind, session: string) =>
  catalogFamily(JSON.stringify({ kind, session }));

const NO_ENTRIES: ReadonlyArray<CatalogEntry> = [];

export const useCatalogNames = (kind: CatalogKind, session: string) => {
  const entries = AsyncResult.getOrElse(useAtomValue(catalogAtom(kind, session)), () => NO_ENTRIES);
  return new Map(entries.map((entry) => [entry.id, entry.name ?? undefined]));
};
