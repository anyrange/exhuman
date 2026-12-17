import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { CATALOG_ROWS, type CatalogKind, type CatalogRow } from "@exhuman/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { UnexpectedOutput } from "~/rpc/errors";
import { commandQueryAtom } from "~/state/commands";
import { humanize } from "./numbers";
import { useSectionScope } from "./scope";

export interface Catalog<A> {
  readonly rows: ReadonlyArray<A>;
  readonly loading: boolean;
  readonly failure: Error | undefined;
  readonly retry: () => void;
}

const NO_ROWS: ReadonlyArray<never> = [];

// Asked for one kind, the daemon answers with its rows; the contract also allows bare ids.
export const rowsOf = <K extends CatalogKind>(
  kind: K,
  output: unknown,
): ReadonlyArray<CatalogRow<K>> | undefined => {
  const list = (output as Readonly<Record<string, unknown>>)[kind] ?? NO_ROWS;
  const isRows = Schema.is(Schema.Array(CATALOG_ROWS[kind] as Schema.Top));
  return isRows(list) ? (list as ReadonlyArray<CatalogRow<K>>) : undefined;
};

const asError = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause);
  return error instanceof Error ? error : new Error(String(error));
};

const catalogAtom = Atom.family((key: string) => {
  const { kind, session }: { readonly kind: CatalogKind; readonly session: string } =
    JSON.parse(key);
  const query = commandQueryAtom("catalog.list", { kind }, session);
  return Atom.make((get) => {
    const result = get(query);
    if (AsyncResult.isFailure(result)) {
      return { rows: NO_ROWS, loading: result.waiting, failure: asError(result.cause) };
    }
    if (!AsyncResult.isSuccess(result)) return { rows: NO_ROWS, loading: true, failure: undefined };
    const rows = rowsOf(kind, result.value.output);
    return rows === undefined
      ? {
          rows: NO_ROWS,
          loading: false,
          failure: new UnexpectedOutput({
            command: "catalog.list",
            detail: `${kind} came without its rows.`,
          }),
        }
      : { rows, loading: false, failure: undefined };
  });
});

export function useCatalog<K extends CatalogKind>(kind: K): Catalog<CatalogRow<K>> {
  const { session } = useSectionScope();
  const view = useAtomValue(catalogAtom(JSON.stringify({ kind, session })));
  const retry = useAtomRefresh(commandQueryAtom("catalog.list", { kind }, session));
  return { ...view, rows: view.rows as ReadonlyArray<CatalogRow<K>>, retry };
}

export const labelOf = (row: { readonly id: string; readonly name?: string }) =>
  row.name ?? humanize(row.id);
