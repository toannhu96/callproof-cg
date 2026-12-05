import { actionHeaders } from "@/lib/solana";

export const dynamic = "force-dynamic";

/** Tells Blink clients which pages on this site have a Solana Action, and where it lives. */
const RULES = { rules: [{ pathPattern: "/call/*", apiPath: "/api/actions/stamp/*" }, { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] };

export function GET() {
  return new Response(JSON.stringify(RULES), { headers: actionHeaders() });
}

export function OPTIONS() {
  return new Response(null, { status: 200, headers: actionHeaders() });
}
