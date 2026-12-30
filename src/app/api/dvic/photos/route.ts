import { PHOTO_VIEWS, readInspections, type DvicPhotoView } from "@/lib/dvic";
import { getAdminBucket } from "@/lib/firebase/admin";
import { nightKeyOf, requireStaff } from "@/lib/server/auth";
import { isId, refuse, reply, vanNightRef } from "@/lib/server/dvic";

/**
 * Where to see one van's DVIC photos: { night, vanId } → ten-minute links, by
 * inspection and view. The only way to them; nothing about them is public.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LINK_MS = 10 * 60_000;

export type PhotoLinks = Record<string, Partial<Record<DvicPhotoView, string>>>;

export async function POST(request: Request) {
  if (!(await requireStaff(request))) return refuse("Sign in again and retry.", 403);
  const body: Record<string, unknown> | null = await request.json().catch(() => null);
  const night = nightKeyOf(body?.night);
  const vanId = body?.vanId;
  if (!night || !isId(vanId)) return refuse("Which van?", 400);

  const stored = await vanNightRef(night, vanId).get();
  const own = `dvic/${night}/${vanId}/`;
  const expires = Date.now() + LINK_MS;
  const bucket = getAdminBucket();
  const links: PhotoLinks = {};
  try {
    await Promise.all(
      readInspections(stored.get("inspections")).flatMap((one) =>
        PHOTO_VIEWS.map(async (view) => {
          const path = one.photos[view]?.path;
          if (!path?.startsWith(own)) return;
          const [url] = await bucket.file(path).getSignedUrl({ version: "v4", action: "read", expires });
          (links[one.id] ??= {})[view] = url;
        }),
      ),
    );
  } catch (error) {
    console.error(`Could not link the photos in ${own}:`, error);
    return refuse("The photos could not be opened. Try again.", 502);
  }
  return reply({ links });
}
