import { Button } from "~/components/ui/button";
import { errorMessage } from "~/rpc/errors";
import type { Catalog } from "./catalog";

export function CatalogNotice({
  catalog,
  what,
}: {
  readonly catalog: Catalog<unknown>;
  readonly what: string;
}) {
  if (catalog.error !== undefined) {
    return (
      <div role="alert" className="flex items-center gap-2 text-2xs text-destructive">
        <span className="min-w-0 flex-1">
          Could not read the {what}. {errorMessage(catalog.error)}
        </span>
        <Button variant="outline" size="xs" onClick={catalog.retry}>
          Try again
        </Button>
      </div>
    );
  }
  if (catalog.loading) {
    return <p className="text-2xs text-muted-foreground">Reading the {what}…</p>;
  }
  return null;
}
