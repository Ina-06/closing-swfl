declare const __SITE__: string;

export type Job = {
  night: string;
  vanId: string;
  leaseId: string;
  van: string;
  vin: string;
  cortexId: string;
  askedAt: number;
};
export type Work = { enabled: boolean; open: boolean; stillOut: number; job: Job | null };

/** The site said no. `status` 0 is no answer at all. */
export class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type PhotosFor = { id: string; phase: "pre" | "post"; at: string; driverName: string };

/** `body` as JSON, or a form for a photo. */
export async function call<T>(route: string, body: unknown, token = ""): Promise<T> {
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${__SITE__}/api/dvic/${route}`, {
      method: "POST",
      headers: {
        ...(form ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: form ? body : JSON.stringify(body),
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(form ? 60_000 : 20_000),
    });
  } catch {
    throw new Refused(0, "No connection. Check the internet and try again.");
  }
  const said = await response.json().catch(() => null);
  if (!response.ok) throw new Refused(response.status, said?.error ?? "Something went wrong. Try again.");
  return said as T;
}
