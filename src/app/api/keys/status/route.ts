import { getAdminAuth } from "@/lib/firebase/admin";
import { codeLive } from "@/lib/server/auth";

/**
 * Whether the code this phone signed in with is still good.
 *
 * firestore.rules already refuses a revoked or expired code. But the phone
 * keeps its own copy of the night, so without asking it would go on showing a
 * list it can no longer change. See AuthProvider, which asks once a minute.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(token);
  } catch {
    // Not an answer about the code. Only a plain "no" signs a phone out.
    return Response.json({ error: "Sign in again and retry." }, { status: 403 });
  }

  return Response.json(
    { live: decoded.role !== "onetime" || (await codeLive(decoded)) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
