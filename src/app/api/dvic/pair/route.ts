import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { connections, newSecret, pairings, refuse, reply, sha256 } from "@/lib/server/dvic";
import { clientIp, notePairing, pairingLocked } from "@/lib/server/regAccess";

/**
 * The extension swaps a pairing code for its own long token, once. Only the
 * token's hash is kept, so nothing in the database can be used as one.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (await pairingLocked(ip)) {
    return refuse("Too many wrong codes. Wait 15 minutes and try again.", 429);
  }
  const body: { code?: unknown } = await request.json().catch(() => ({}));
  const code = typeof body?.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!/^\d{8}$/.test(code)) return refuse("The code is 8 digits.", 400);

  const secret = newSecret();
  const connection = connections().doc();
  const label = await getAdminDb().runTransaction(async (transaction) => {
    const pairing = await transaction.get(pairings().doc(sha256(code)));
    const data = pairing.data();
    if (!data || data.expiresAt.toMillis() < Date.now()) return null;
    transaction.delete(pairing.ref);
    transaction.set(connection, {
      label: data.label,
      tokenHash: sha256(secret),
      createdAt: Timestamp.now(),
      createdBy: data.createdBy,
      lastSeenAt: null,
      state: "",
      version: "",
      revokedAt: null,
    });
    return data.label as string;
  });
  if (label === null) {
    await notePairing(ip);
    return refuse("That code is not right, or it has run out. Get a new one from dispatch.", 401);
  }
  return reply({ token: `${connection.id}.${secret}`, label });
}
