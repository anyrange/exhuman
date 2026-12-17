import { createFileRoute } from "@tanstack/react-router";
import { BodySection } from "~/components/body/BodySection";

function Body() {
  const { session } = Route.useParams();
  return <BodySection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/body")({ component: Body });
