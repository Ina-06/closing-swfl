import { HOME_FOR_ROLE } from "@/lib/auth/AuthProvider";
import type { CodeAccess, Role } from "@/lib/constants";

/**
 * Which screen a closer-role phone opens on: the opener's list or the close.
 *
 * The opener is not a role of its own. It signs in with the closer role on
 * the station key — it has to, because the bottom of the opener's list walks
 * straight into the close — so the role alone cannot say which of the two
 * screens this phone was last on. This remembers it, per device.
 *
 * Signing in through the Opener door sets it, and the slider at the top keeps
 * it in step with the screen. Anything that reads it treats a missing or blocked
 * localStorage as "the close", which is where the closer role always went.
 */

const DOOR_KEY = "closing:door";

export function openerDoorOpen(): boolean {
  try {
    return window.localStorage.getItem(DOOR_KEY) === "opener";
  } catch {
    return false;
  }
}

export function setOpenerDoor(open: boolean) {
  try {
    if (open) window.localStorage.setItem(DOOR_KEY, "opener");
    else window.localStorage.removeItem(DOOR_KEY);
  } catch {
    // Private mode or blocked storage: the phone lands on the close, as before.
  }
}

/**
 * Where a signed-in role lands, with the opener's door taken into account.
 *
 * A code goes where it was issued for. One for both goes to the main menu,
 * which asks: opening or closing.
 */
export function homeFor(role: Role, codeAccess: CodeAccess | null = null): string {
  if (role === "onetime") {
    return codeAccess === "both" ? "/" : codeAccess === "opener" ? "/opener" : "/closer";
  }
  if (role === "closer" && openerDoorOpen()) return "/opener";
  return HOME_FOR_ROLE[role];
}
