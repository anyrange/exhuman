import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/s/$session/")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/s/$session/body", params });
  },
});
