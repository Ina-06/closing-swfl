import { after } from "next/server";
import { PHOTO_VIEWS, type DvicPhotos, type DvicPhotoView } from "@/lib/dvic";
import { stationNightKey } from "@/lib/constants";
import { getAdminBucket } from "@/lib/firebase/admin";
import { addPhotos, hasInspection, isId, photosSeen, refuse, reply, requireLaptop } from "@/lib/server/dvic";
import { checkPhotos } from "@/lib/server/dvicAi";
import { sniffQrType } from "@/lib/vanQr";

/**
 * Photos of an inspection we already have, as a form: night, vanId,
 * inspectionId, a file for each view under its own name ("front"), and with
 * the last of them `count`, how many Cortex had. As many as fit in 4 MB.
 *
 * An extension older than 0.4 sends them one at a time: view, width, height,
 * photo.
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
    return refuse("Those photos are over 4 MB.", 413);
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

  const count = Number(body.count);
  const counted = Number.isInteger(count) && count >= 0 && count <= PHOTO_VIEWS.length;
  if (!isForm) {
    if (!counted) return refuse("Malformed request.", 400);
    return answer(await photosSeen(which, count, count === 0 && body.none === true));
  }

  const side = (value: unknown) => Math.min(20_000, Math.max(0, Math.round(Number(value)) || 0));
  const sent: { view: DvicPhotoView; file: File; width: number; height: number }[] = [];
  if (body.photo instanceof File) {
    const view = body.view as DvicPhotoView;
    if (!PHOTO_VIEWS.includes(view)) return refuse("Malformed request.", 400);
    sent.push({ view, file: body.photo, width: side(body.width), height: side(body.height) });
  } else {
    for (const view of PHOTO_VIEWS) {
      const file = body[view];
      if (!(file instanceof File)) continue;
      const [width, height] = String(body[`${view}Size`]).split("x").map(side);
      sent.push({ view, file, width, height: height ?? 0 });
    }
    if (body.count !== undefined && !counted) return refuse("Malformed request.", 400);
  }
  if (sent.length === 0) return refuse("Malformed request.", 400);
  if (sent.reduce((sum, { file }) => sum + file.size, 0) > MAX_BYTES) return refuse("Those photos are over 4 MB.", 413);

  const files = await Promise.all(
    sent.map(async (one) => {
      const bytes = new Uint8Array(await one.file.arrayBuffer());
      // What it is, by its own bytes and not by what it was called.
      const type = sniffQrType(bytes);
      return { ...one, bytes, type: type && type in EXTENSION ? (type as keyof typeof EXTENSION) : null };
    }),
  );
  if (files.some(({ type }) => type === null)) return refuse("That is not a photo.", 415);
  if (!(await hasInspection(which))) return refuse("No such inspection.", 404);

  const photos: DvicPhotos = {};
  try {
    await Promise.all(
      files.map(async ({ view, bytes, type, width, height }) => {
        const path = `dvic/${night}/${vanId}/${inspectionId}/${view}.${EXTENSION[type!]}`;
        await getAdminBucket()
          .file(path)
          .save(Buffer.from(bytes), {
            contentType: type!,
            resumable: false,
            metadata: { cacheControl: "private, max-age=600" },
          });
        photos[view] = { path, width, height };
      }),
    );
  } catch (error) {
    console.error(`Could not save the photos of ${vanId}:`, error);
    return refuse("The photos could not be saved.", 502);
  }
  return answer(await addPhotos(which, photos, body.count === undefined ? undefined : count));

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
