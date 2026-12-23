/**
 * The note the app writes for dispatch: he did not do his post-trip DVIC.
 *
 * Off the opener's sheet, by way of the roster — see RosterEntry.postDvicMissed.
 * Its own strip rather than words added to his note, so neither the closer nor
 * the dispatcher typing one can write over it. Amber, because it is something
 * to do while the driver is still standing there.
 */
export function DispatchReminder() {
  return (
    <div className="mt-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2.5 text-warn">
      <p className="text-[11px] font-bold uppercase tracking-wider">
        Dispatch note
      </p>
      <p className="mt-1 text-[15px] font-semibold leading-snug">
        Remind him to complete his Post DVIC. He did not complete it last night.
      </p>
    </div>
  );
}
