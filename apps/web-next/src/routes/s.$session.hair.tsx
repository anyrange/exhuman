import { createFileRoute } from "@tanstack/react-router";
import { HairSection } from "~/components/hair/HairSection";

function Hair() {
  const { session } = Route.useParams();
  return <HairSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/hair")({ component: Hair });
