import { redirect } from "next/navigation";

import { ROUTES } from "@/lib/config/routes";

/**
 * The root path has no content of its own. Middleware resolves the session and
 * sends authenticated users to their portal; anyone else lands on sign-in.
 */
export default function RootPage() {
  redirect(ROUTES.login);
}
