import { after } from "next/server";
import { PHOTO_VIEWS, type DvicPhotoView } from "@/lib/dvic";
import { stationNightKey } from "@/lib/constants";
import { getAdminBucket } from "@/lib/firebase/admin";
import { addPhoto, hasInspection, isId, photosSeen, refuse, reply, requireLaptop } from "@/lib/server/dvic";
import { checkPhotos } from "@/lib/server/dvicAi";
import { sniffQrType } from "@/lib/vanQr";

/**
 * One photo of an inspection we already have, as a form:
 * night, vanId, inspectionId, view, width, height, photo.
 *
 * Or, once through them all, JSON: { night, vanId, inspectionId, count }, for
 * how many Cortex had, with `none: true` when Cortex itself says it has none.
 * Sending either twice changes nothing.
 *
 * The one that completes a trip's photos has them checked, after the answer.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** For the comparing. The laptop has its answer long before. */
export const maxDuration = 300;

const MAX_BYTES = 4 * 1024 * 1024;
const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

export async function POST(request: Request) {
  if (!(await requireLaptop(request))) return refuse("This laptop is not connected any more.", 401);
  const isForm = (request.headers.get("content-type") ?? "").startsWith("multipart/form-data");
  if (Number(request.headers.get("content-length")) > MAX_BYTES + 10_000) {
    return refuse("That photo is over 4 MB.", 413);
  }

  let body: Record<string, unknown>;
  try {
    body = isForm ? Object.fromEntries(await request.formData()) : await request.json();
  } catch {
    return refuse("Malformed request.", 400);
  }
  const { vanId, inspectionId } = body ?? {};
  if (!isId(vanId) || !isId(inspectionId)) return refuse("Malformed request.", 400);
  const night = stationNightKey();
  if (body.night !== night) return refuse("That night is over.", 409);
  const which = { night, vanId, inspectionId };

  if (!isForm) {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 0 || count > PHOTO_VIEWS.length) {
      return refuse("Malformed request.", 400);
    }
    return answer(await photosSeen(which, count, count === 0 && body.none === true));
  }

  const view = body.view as DvicPhotoView;
  const size = (value: unknown) => Math.min(20_000, Math.max(0, Math.round(Number(value)) || 0));
  if (!PHOTO_VIEWS.includes(view) || !(body.photo instanceof File)) return refuse("Malformed request.", 400);
  if (body.photo.size > MAX_BYTES) return refuse("That photo is over 4 MB.", 413);
  const bytes = new Uint8Array(await body.photo.arrayBuffer());
  // What it is, by its own bytes and not by what it was called.
  const type = sniffQrType(bytes);
  if (!type || !(type in EXTENSION)) return refuse("That is not a photo.", 415);
  if (!(await hasInspection(which))) return refuse("No such inspection.", 404);

  const path = `dvic/${night}/${vanId}/${inspectionId}/${view}.${EXTENSION[type as keyof typeof EXTENSION]}`;
  try {
    await getAdminBucket()
      .file(path)
      .save(Buffer.from(bytes), {
        contentType: type,
        resumable: false,
        metadata: { cacheControl: "private, max-age=600" },
      });
  } catch (error) {
    console.error(`Could not save ${path}:`, error);
    return refuse("The photo could not be saved.", 502);
  }
  return answer(await addPhoto(which, view, { path, width: size(body.width), height: size(body.height) }));

  function answer(saved: { allIn: boolean } | null) {
    if (!saved) return refuse("No such inspection.", 404);
    if (saved.allIn) {
      after(() =>
        checkPhotos(night, which.vanId).catch((error) => console.error("DVIC photos not compared:", error)),
      );
    }
    return reply({ ok: true });
  }
}
