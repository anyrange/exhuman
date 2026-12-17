import { createFileRoute } from "@tanstack/react-router";
import { FaceSection } from "~/components/face/FaceSection";

function Face() {
  const { session } = Route.useParams();
  return <FaceSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/face")({ component: Face });
