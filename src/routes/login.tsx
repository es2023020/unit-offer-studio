import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * /login was a 404 while sign-in lives at the root. Anyone who typed it, or
 * followed an old link to it, landed on "not found" instead of the sign-in form.
 */
export const Route = createFileRoute("/login")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
