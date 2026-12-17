import { createFileRoute } from "@tanstack/react-router";
import { SceneSection } from "~/components/scene/SceneSection";

function Scene() {
  const { session } = Route.useParams();
  return <SceneSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/scene")({ component: Scene });
