import { Suspense, useState, type ReactNode } from "react";

/** Mounts what `open` asks for the first time it does, and keeps it from then on. */
export function Deferred({
  open,
  children,
}: {
  readonly open: boolean;
  readonly children: ReactNode;
}) {
  const [wanted, setWanted] = useState(open);
  if (open && !wanted) setWanted(true);
  return wanted ? <Suspense fallback={null}>{children}</Suspense> : null;
}
