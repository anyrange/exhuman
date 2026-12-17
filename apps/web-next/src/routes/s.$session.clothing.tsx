import { createFileRoute } from "@tanstack/react-router";
import { ClothingSection } from "~/components/clothing/ClothingSection";

function Clothing() {
  const { session } = Route.useParams();
  return <ClothingSection key={session} session={session} />;
}

export const Route = createFileRoute("/s/$session/clothing")({ component: Clothing });
