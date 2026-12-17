import { useAtom } from "@effect/atom-react";
import { lazy, Suspense, useState } from "react";
import { sessionDialogAtom } from "~/state/ui";

const SessionDialogs = lazy(() =>
  import("./SessionDialogs").then((module) => ({ default: module.SessionDialogs })),
);

// Keeps the last dialog on screen while it closes.
export function SessionDialogHost() {
  const [wanted, setWanted] = useAtom(sessionDialogAtom);
  const [shown, setShown] = useState(wanted);
  if (wanted !== undefined && wanted !== shown) setShown(wanted);
  if (shown === undefined) return null;
  return (
    <Suspense fallback={null}>
      <SessionDialogs
        dialog={shown}
        open={wanted !== undefined}
        onClose={() => setWanted(undefined)}
        onClosed={() => setShown(undefined)}
      />
    </Suspense>
  );
}
