import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppShell } from "~/shell/AppShell";

function SessionLayout() {
  const { session } = Route.useParams();
  return (
    <AppShell session={session}>
      <Outlet />
    </AppShell>
  );
}

export const Route = createFileRoute("/s/$session")({ component: SessionLayout });
