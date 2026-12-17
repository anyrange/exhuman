import { createFileRoute, notFound } from "@tanstack/react-router";
import { GenericSection } from "~/components/sections/GenericSection";
import { sectionById } from "~/shell/sections";

function Section() {
  const { session, section } = Route.useParams();
  return <GenericSection key={`${session}:${section}`} sectionId={section} session={session} />;
}

export const Route = createFileRoute("/s/$session/$section")({
  beforeLoad: ({ params }) => {
    if (sectionById(params.section) === undefined || params.section === "body") throw notFound();
  },
  component: Section,
});
