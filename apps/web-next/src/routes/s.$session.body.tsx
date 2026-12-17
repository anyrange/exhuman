import { createFileRoute } from "@tanstack/react-router";
import { GenericSection } from "~/components/sections/GenericSection";

function Body() {
  const { session } = Route.useParams();
  return <GenericSection key={session} sectionId="body" session={session} />;
}

export const Route = createFileRoute("/s/$session/body")({ component: Body });
