import { createFileRoute } from "@tanstack/react-router";
import { LookSection } from "~/components/look/LookSection";

function Look() {
  const { session } = Route.useParams();
  return <LookSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/look")({ component: Look });
