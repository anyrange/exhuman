import { createFileRoute } from "@tanstack/react-router";
import { PoseSection } from "~/components/pose/PoseSection";

function Pose() {
  const { session } = Route.useParams();
  return <PoseSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/pose")({ component: Pose });
