import { getCurrentUser } from "@workspace/api-client-react";
import { getCsrfToken } from "@/components/auth-gate";

/**
 * Who is signed in. The server sets the request token together with the session
 * cookie, so without one there is no session to ask about. Asking anyway made
 * the browser log an error on every visit to the sign-in screen. A session that
 * expired or was revoked still has the token, and is asked about as before.
 */
export function currentUser({ signal }: { signal?: AbortSignal }) {
  // The demonstration answers in the browser and sets no cookie.
  if (import.meta.env.VITE_DEMO_MODE === "true" || getCsrfToken()) return getCurrentUser({ signal });
  return Promise.reject(Object.assign(new Error("Not signed in."), { status: 401 }));
}
