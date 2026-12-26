"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { RepairsReview } from "@/components/closer/RepairsReview";
import { Button, buttonClass } from "@/components/ui/Button";
import { ErrorNote, SoftWarning } from "@/components/ui/Field";
import { postAuthed, shareOrSave } from "@/lib/api";
import { newRepairs, pushRepairs } from "@/lib/db/repairs";
import { closeSession, isAlreadyClosed } from "@/lib/db/sessions";
import { repairsFromEntries, type NewRepair } from "@/lib/repairs";
import { stationDateLabel } from "@/lib/constants";
import type { Entry, Session } from "@/lib/types";

/**
 * End Day — the last thing the closer does before he goes home.
 *
 * There is no button at all until every driver on the sheet is clocked out.
 * Not a warning, not an override: a night is not over while a van is out, and
 * a closer signing off on one that is not finished is not a thing the app
 * should make possible.
 *
 * That is not a dead end. A driver who genuinely is not coming back to the
 * yard gets clocked out by the dispatcher from their side, which is the right
 * place for that call to be made — it is a decision about the night, not about
 * the yard.
 */
export function EndDay({
  nightKey,
  session,
  entries,
  outstanding,
  pending,
  uid,
}: {
  nightKey: string;
  session: Session;
  entries: Entry[];
  /**
   * Drivers on the sheet not yet clocked out, whether they are still on the
   * road or standing at the van. Any at all hides this whole panel.
   */
  outstanding: number;
  /** On the roster but never entered by dispatch — a note, not a blocker. */
  pending: number;
  uid: string;
}) {
  const [confirming, setConfirming] = useState(false);
  /** Tonight's new repairs, waiting to be assigned or skipped. */
  const [review, setReview] = useState<NewRepair[] | null>(null);
  const closeReview = useCallback(() => setReview(null), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /**
   * What went to the repairs board when the night closed, in a line of its own.
   *
   * Separate from `note`, which is about the sheet and is rewritten by every
   * press of Share. This one is written once, by End Day, and has to survive
   * everything he does afterwards — it is the only confirmation anybody gets
   * that tonight's van issues reached the people who fix vans.
   */
  const [filed, setFiled] = useState<string | null>(null);
  /**
   * Tonight's PDF, rendered and kept before he ever reaches for Share.
   *
   * Building it inside the tap spends the user gesture on a network round trip
   * and a server-side render, and by then iOS has stopped counting the tap as
   * user-initiated — see shareOrSave. The file has to be in hand first.
   */
  const [sheet, setSheet] = useState<Blob | null>(null);
  /** The link that opens the same sheet in the browser's own PDF viewer. */
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  /** What the last press of Share actually did. See HowThisPhoneOpens. */
  const [trace, setTrace] = useState<string | null>(null);
  const asked = useRef(false);
  /** The build already running, so a tap during one joins it, never doubles it. */
  const inflight = useRef<Promise<Blob> | null>(null);

  const closed = session.status === "closed";

  /**
   * The card in the middle of the screen when the last driver clocks out.
   *
   * Raised by the drop to nobody outstanding, not by the count being nought:
   * opening the app on a night that is already all in, or coming back to it
   * after a reload, is not the moment it happened, and a card that jumps out
   * every time the page loads is a card that gets closed without reading.
   * Worked out during render from the last count rather than in an effect,
   * so the card is on the same frame as the list that emptied.
   */
  const [lastOutstanding, setLastOutstanding] = useState(outstanding);
  const [allOut, setAllOut] = useState(false);
  if (outstanding !== lastOutstanding) {
    setLastOutstanding(outstanding);
    if (
      outstanding === 0 &&
      lastOutstanding > 0 &&
      entries.length > 0 &&
      !closed
    ) {
      setAllOut(true);
      // The effect below starts the build; saying so here keeps the card's
      // first frame from offering a Share that has nothing behind it.
      setBuilding(true);
    }
  }
  const filename = `closing-${nightKey}.pdf`;
  const everyoneIn = outstanding === 0 && entries.length > 0;
  const dateLabel = stationDateLabel(new Date(`${nightKey}T12:00:00Z`));

  /**
   * Render tonight's sheet and hold on to it.
   *
   * Nothing is filed on the way past — this is the copy for the group chat.
   * The filed copy is made separately, by the server, once the night closes
   * (see end()), so a slow upload can never sit between him and Share.
   *
   * The View link rides back on the same response. One round trip gets both,
   * and both are in hand before either button is touched.
   */
  const prepare = useCallback(() => {
    if (!inflight.current) {
      inflight.current = (async () => {
        try {
          const response = await postAuthed("/api/sheet", { nightKey });
          const link = response.headers.get("X-Sheet-Link");
          const blob = await response.blob();
          setSheet(blob);
          if (link) setViewUrl(link);
          return blob;
        } finally {
          inflight.current = null;
        }
      })();
    }
    return inflight.current;
  }, [nightKey]);

  /**
   * Start building the moment the night is closed, however it got closed.
   *
   * Usually that is End Day on this phone, but the server closes a night that
   * nobody ended by 4 AM, and the closer can come back to a closed one after a
   * reload. All three land on a pair of buttons with the file already behind
   * them.
   *
   * A failure here is swallowed on purpose. He has not asked for anything yet,
   * the buttons below work either way, and they will say what went wrong if and
   * when he presses one. What must never happen is this quietly disabling them.
   */
  useEffect(() => {
    if (!closed || asked.current) return;
    asked.current = true;
    setBuilding(true);
    prepare()
      .catch(() => {})
      .finally(() => setBuilding(false));
  }, [closed, prepare]);

  /**
   * And the moment the card comes up, before the night is closed.
   *
   * The sheet has everything on it by then — that is what the card is saying
   * — and Share on the card has to have the file already in hand for the same
   * reason Share on the panel does. Built from the open night, which reads
   * exactly as the closed one will.
   */
  useEffect(() => {
    if (!allOut || closed) return;
    prepare()
      .catch(() => {})
      .finally(() => setBuilding(false));
  }, [allOut, closed, prepare]);

  /**
   * The ×. Back to the list with the night still open, to change something.
   *
   * The sheet built for the card is dropped on the way out, because whatever
   * he goes back to change will not be on it. The next Share builds a fresh
   * one — from End Day, as it always has.
   */
  function dismiss() {
    setAllOut(false);
    setNote(null);
    setError(null);
    if (!closed) {
      setSheet(null);
      setViewUrl(null);
    }
  }

  /**
   * Sending from the card is End Day and Share in one tap.
   *
   * The card only exists because the night is finished, so sending the sheet
   * from it closes the night as well — otherwise the sheet goes to the group
   * and the night stays open, the van issues never reach Repairs, and the
   * dispatcher is still looking at a night in progress.
   *
   * Share goes first and is not waited on, because it has to be the first
   * thing this tap does or iOS stops counting it as his — see share(). The
   * close follows it out of the same tap and does not hold anything up.
   */
  function sendFromCard() {
    asked.current = true;
    void share();
    if (!closed) void end();
  }

  /** The same for View, which is a link and navigates on its own. */
  function viewFromCard() {
    asked.current = true;
    setError(null);
    setNote("Opening the sheet. Send it from the share button there.");
    if (!closed) void end();
  }

  /**
   * End Day, which is now two things rather than one.
   *
   * Closing the night is the first and it is the only one allowed to fail out
   * loud. Everything about tonight is already recorded — every van, every
   * check, every clock-out — and the close is what says so.
   *
   * Posting the van issues to the repairs board is the second, and it is
   * deliberately not awaited by anything that can hold a button.
   *
   * A Firestore write does not settle until the server has acknowledged it,
   * and the yard is a metal building with vans in it. Offline, the write is
   * put in IndexedDB and goes up when the phone next has signal — which is
   * exactly the behaviour wanted — but the promise sits there unresolved until
   * then, and anything waiting on it waits all night. The last thing the closer does
   * must not be able to leave Share spinning, so the push runs behind the panel
   * and reports itself when it lands.
   */
  async function end() {
    setBusy(true);
    setError(null);
    // Seen before they are sent, so they can be given to somebody. The night
    // stays open until he answers: left alone, the 4 AM job closes it and
    // sends them as they are, and nothing is lost.
    const fresh = await newRepairs(repairsFromEntries(nightKey, entries));
    setBusy(false);
    if (fresh.length > 0) setReview(fresh);
    else await finishNight([]);
  }

  async function finishNight(repairs: NewRepair[]) {
    setReview(null);
    setBusy(true);
    setError(null);
    setFiled(null);

    try {
      // Closed first, so the dispatcher's screen says so immediately. The
      // listener flips `closed`, which is what starts the sheet building.
      await closeSession(nightKey, uid);
      setConfirming(false);
    } catch (err) {
      /**
       * Turned away because the night is already closed — the 4 AM job got
       * there while this press sat queued on a phone with no signal. That job
       * has already posted the van issues and filed the sheet, so there is
       * nothing left for this press to do, and nothing to apologise for.
       */
      if (await isAlreadyClosed(nightKey, err)) {
        setConfirming(false);
        setNote("This night was already closed at 4 AM. Its sheet is filed in Past nights.");
        return;
      }
      setError(err instanceof Error ? err.message : "That did not go through.");
      return;
    } finally {
      setBusy(false);
    }

    /**
     * File tonight's PDF in Storage, so Past nights has the sheet exactly as
     * it was when the night closed.
     *
     * Fire and forget, like the repairs push below and for the same reason:
     * nothing the closer can press waits on it. Share and View build their own
     * copy and never look at this one. If it fails — no signal in the yard is
     * the usual reason — the hourly job finds a closed night with nothing
     * filed and files it then, so there is nothing to tell him either way.
     */
    postAuthed("/api/sheet/archive", { nightKey }).catch((error: unknown) =>
      console.warn("Could not file the sheet; the hourly job will:", error),
    );

    /**
     * Only what the board has not already got.
     *
     * A van that has been broken all week was posted on Monday and is still
     * sitting there unticked, so tonight it is not news — pushRepairs reads the
     * board and drops it. The number below is therefore honest about what was
     * filed rather than about what was on the sheet, and on most nights it is
     * smaller than the summary the closer has just read.
     */
    pushRepairs(repairs, uid)
      .then((count) => {
        if (count > 0) {
          setFiled(
            `${count} van ${count === 1 ? "issue" : "issues"} sent to Repairs.`,
          );
        }
      })
      .catch(() => {
        setFiled(
          "The repairs board turned that away. The van issues are still on tonight's sheet — they can be added in Fleet by hand.",
        );
      });
  }

  /**
   * Nothing to hand over yet. Build it, and say which button to press next.
   *
   * This half is allowed to hold the buttons, because it is bounded: every
   * request under postAuthed has forty-five seconds and then gives up with a
   * reason. The sending half below is not, and must never be.
   */
  async function buildFirst(next: string) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await prepare();
      setNote(`Sheet ready. Tap ${next} again.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not build the sheet.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * The tap. It always does something, and it always says so.
   *
   * With the sheet in hand it sends it, and nothing at all is awaited before
   * shareOrSave — not a fetch, not a token — because the gesture has to still
   * be his when the share sheet is asked for. Without it, this tap builds it
   * and the next one sends it.
   *
   * The sending half deliberately does not set `busy`. A share promise that
   * never settles would leave this button un-pressable for the rest of the
   * night, and the button being pressable matters more than guarding against a
   * double tap — the share sheet is its own answer to that, because it covers
   * the screen.
   *
   * Every branch below ends in something visible. A tap that changes nothing on
   * screen is indistinguishable from a broken button, and that is exactly what
   * this was: a share that never opened came back as AbortError, went down the
   * "he cancelled" path, and said nothing at all.
   */
  async function share() {
    if (!sheet) return buildFirst("Share");

    setError(null);
    setNote(null);
    try {
      const { how, why } = await shareOrSave(
        sheet,
        filename,
        `Closing sheet — ${dateLabel}`,
      );
      setTrace(why);
      if (how === "shared") setNote("Sent.");
      if (how === "saved") {
        setNote("Saved to this device. Send it on from your files.");
      }
      if (how === "cancelled") setNote("Not sent — you closed the share sheet.");
      if (how === "failed") {
        /**
         * Named as precisely as the trace allows.
         *
         * `home` means this is the icon on his Home Screen rather than a Safari
         * tab, and that is the one place this phone has never opened a share
         * sheet — so the message says which button works instead, and why, in
         * the words of the thing he is actually holding.
         */
        setError(
          why.startsWith("home")
            ? "The Home Screen app will not open the share sheet. Press View — the sheet opens in Safari, and the share button there works."
            : "The phone would not open the share sheet. Press View instead — the sheet opens in the browser, and you can send it from the share button there.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not share that.");
    }
  }

  const reviewing = review ? (
    <RepairsReview
      repairs={review}
      onSend={(repairs) => void finishNight(repairs)}
      onClose={closeReview}
    />
  ) : null;

  const card = reviewing ? reviewing : allOut ? (
    <AllOutCard
      count={entries.length}
      closed={closed}
      ready={sheet !== null}
      viewUrl={viewUrl}
      busy={busy}
      building={building && !sheet}
      note={note}
      error={error}
      onView={viewFromCard}
      onViewBuild={() => void buildFirst("View")}
      onShare={sendFromCard}
      onClose={dismiss}
    />
  ) : null;

  if (closed) {
    return (
      <>
        {card}
        <section className="mt-4 rounded-xl border border-arrived-line bg-arrived-soft px-4 py-4">
          <h2 className="text-[15px] font-bold text-arrived">Night closed</h2>
          <p className="mt-0.5 text-[13px] text-arrived/80">
            Send the sheet to the group.
          </p>

          {/* Two ways out, because one of them keeps failing on his phone and a
              closer standing in the yard at midnight needs the other one right
              there rather than described to him over the phone.

              View is deliberately a link and not a button. Following a link to a
              PDF is the one thing every phone does the same way: it opens the
              reader, and the reader has a share button of the phone's own. Being
              a real href also means the browser navigates on the tap itself, with
              nothing of ours running first to spend the gesture. */}
          <div className="mt-3 flex gap-2">
            {viewUrl ? (
              <a
                href={viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setError(null);
                  setNote("Opening the sheet. Send it from the share button there.");
                }}
                className={buttonClass(
                  "secondary",
                  "lg",
                  "min-h-14 flex-1 text-[16px]",
                )}
              >
                View
              </a>
            ) : (
              <Button
                variant="secondary"
                size="lg"
                loading={busy}
                onClick={() => void buildFirst("View")}
                className="min-h-14 flex-1 text-[16px]"
              >
                View
              </Button>
            )}

            {/* Never disabled by work he cannot see. It is the last thing he does
                all night and it has to answer a press every time — what is behind
                it changes, what it does when pressed does not. */}
            <Button
              variant="arrived"
              size="lg"
              loading={busy && !sheet}
              onClick={() => void share()}
              className="min-h-14 flex-1 text-[16px]"
            >
              Share
            </Button>
          </div>

          {building && !sheet ? (
            <p className="mt-2 text-center text-[12px] text-arrived/80">
              Getting the sheet ready&hellip;
            </p>
          ) : null}

          {/* Above the share notes rather than below them, because it is about
              something that has already finished and they are about something he
              is in the middle of. It is deliberately quiet: he does not have to
              do anything about it, and the two buttons under this panel are
              still the job. */}
          {filed ? (
            <p className="mt-3 border-t border-arrived-line pt-2.5 text-center text-[12px] leading-relaxed text-arrived/80">
              {filed}
            </p>
          ) : null}

          {note ? (
            <p className="mt-2 text-center text-[12px] text-arrived/80">{note}</p>
          ) : null}
          {error ? (
            <div className="mt-3">
              <ErrorNote>{error}</ErrorNote>
            </div>
          ) : null}

          <HowThisPhoneOpens trace={trace} />
        </section>
      </>
    );
  }

  /**
   * Nothing to show yet.
   *
   * A closer with a van still out, or one still open in front of him, has no
   * decision to make here, so he is not given one — the counter at the top of
   * his screen is already telling him what is left, and a disabled button
   * underneath it would only be a second way of saying the same thing.
   */
  if (!everyoneIn) return card;

  return (
    <>
      {card}
      <section className="mt-4 rounded-xl border border-line bg-surface px-4 py-4">
        <h2 className="text-[15px] font-bold tracking-tight">End day</h2>
        <p className="mt-0.5 text-[13px] text-ink-muted">
          Everyone is in. You can assign the new repairs, then the night closes.
        </p>

        {/* On the roster but never entered by dispatch. Not a reason to stop him
            — they were never his to clock out — but he should know before the
            sheet goes up without them. */}
        {pending > 0 ? (
          <div className="mt-3">
            <SoftWarning>
              {pending} {pending === 1 ? "driver is" : "drivers are"} on tonight&rsquo;s
              roster but never made it onto the sheet. They will be on the PDF
              as &ldquo;not entered&rdquo;, with no time.
            </SoftWarning>
          </div>
        ) : null}

        <div className="mt-3 flex gap-2">
          {confirming ? (
            <>
              <Button
                variant="arrived"
                size="lg"
                loading={busy}
                onClick={() => void end()}
                className="min-h-14 flex-1 text-[16px]"
              >
                Close the night
              </Button>
              <Button
                variant="secondary"
                size="lg"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="min-h-14"
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              variant="arrived"
              size="lg"
              onClick={() => setConfirming(true)}
              className="min-h-14 w-full text-[16px]"
            >
              End day
            </Button>
          )}
        </div>

        {note ? (
          <p className="mt-2 text-center text-[12px] text-ink-muted">{note}</p>
        ) : null}
        {error ? (
          <div className="mt-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : null}
      </section>
    </>
  );
}

/**
 * "All DAs clocked out!", over the middle of a blurred screen.
 *
 * The last clock-out of the night used to end on nothing in particular: the
 * list emptied, and End Day appeared somewhere below the fold. This says it
 * where he is looking, and puts the two things he does next — read the sheet,
 * send it — on the card itself.
 *
 * The × is the way back, not a cancel. Something to fix on a driver is the
 * usual reason for it, and the night is left open for exactly that.
 *
 * Rendered into the body: the page has blurred and sticky layers above the
 * list, and this has to sit over all of them — including a sheet left open.
 */
function AllOutCard({
  count,
  closed,
  ready,
  viewUrl,
  busy,
  building,
  note,
  error,
  onView,
  onViewBuild,
  onShare,
  onClose,
}: {
  count: number;
  /** The night has been closed — from this card, or from anywhere else. */
  closed: boolean;
  /** The sheet is built and in hand, so Share sends rather than builds. */
  ready: boolean;
  viewUrl: string | null;
  busy: boolean;
  building: boolean;
  note: string | null;
  error: string | null;
  onView: () => void;
  onViewBuild: () => void;
  onShare: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        aria-hidden="true"
        className="animate-fade absolute inset-0 bg-ink/35 backdrop-blur-md"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="all-out-title"
        className="animate-pop relative w-full max-w-sm rounded-2xl border border-arrived-line bg-surface px-5 pb-5 pt-7 text-center shadow-2xl shadow-ink/20"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close and go back to the list"
          className="absolute right-1.5 top-1.5 grid size-11 place-items-center rounded-full text-ink-faint transition-colors hover:bg-sunken active:bg-sunken"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            className="size-5"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <span
          aria-hidden="true"
          className="mx-auto grid size-16 place-items-center rounded-full border border-arrived-line bg-arrived-soft text-arrived"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-8"
          >
            <path d="M5 12.5l5 5 9-10.5" />
          </svg>
        </span>

        <h2
          id="all-out-title"
          className="mt-4 text-[24px] font-bold leading-tight tracking-tight"
        >
          All DAs clocked out!
        </h2>
        <p className="mx-auto mt-1.5 max-w-[17rem] text-[14px] leading-relaxed text-ink-muted">
          <span className="tnum font-mono font-bold text-ink">
            {count}/{count}
          </span>{" "}
          in.{" "}
          {closed
            ? "The night is closed."
            : "Sending the sheet closes the night."}
        </p>

        <div className="mt-5 flex gap-2">
          {viewUrl ? (
            <a
              href={viewUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onView}
              className={buttonClass(
                "secondary",
                "lg",
                "min-h-14 flex-1 text-[16px]",
              )}
            >
              View PDF
            </a>
          ) : (
            <Button
              variant="secondary"
              size="lg"
              loading={busy}
              onClick={onViewBuild}
              className="min-h-14 flex-1 text-[16px]"
            >
              View PDF
            </Button>
          )}
          <Button
            variant="arrived"
            size="lg"
            loading={busy && !ready}
            onClick={onShare}
            className="min-h-14 flex-1 text-[16px]"
          >
            Share PDF
          </Button>
        </div>

        <p aria-live="polite" className="mt-3 min-h-4 text-[12px] text-ink-muted">
          {building ? "Getting the sheet ready\u2026" : note}
        </p>
        {error ? (
          <div className="mt-2 text-left">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : null}

        <p className="mt-2 text-[12px] text-ink-faint">
          Need to change something? Tap × to go back.
        </p>
      </div>
    </div>,
    document.body,
  );
}

/**
 * What this phone is, and what the last press of Share actually did.
 *
 * Before a tap it reports what the phone says about itself. After one it is
 * replaced by what happened — which path the share took, which error came back,
 * and how many milliseconds it took to come back. That swap is the point: two
 * quite different faults produce the identical sentence in the red box above,
 * and for three nights the only way to tell them apart was a line of grey text
 * that got covered by the arrow drawn on the photograph of it.
 *
 * So it is deliberately the last thing on the panel, directly beneath the error
 * it explains, and it holds the answer rather than the question. The closer is not
 * expected to read it. It is there to be photographed.
 */
function HowThisPhoneOpens({ trace }: { trace: string | null }) {
  /**
   * Read through useSyncExternalStore rather than an effect, because this is a
   * browser fact and the server has no answer for it. The server snapshot is
   * null, so the markup React sends and the markup it hydrates agree, and the
   * line appears on the pass after that.
   */
  const how = useSyncExternalStore(neverChanges, phoneReport, () => null);

  // The trace wins once there is one: what happened beats what was possible.
  const line = trace ?? how;
  if (!line) return null;

  return (
    <p className="mt-3 select-all text-center font-mono text-[11px] tracking-wide text-arrived/60">
      {line}
    </p>
  );
}

/** Nothing here ever changes while the app is open. */
function neverChanges() {
  return () => {};
}

/** Worked out once and kept, because the snapshot has to be the same string
 *  every time it is asked for or React will re-render forever. */
let report: string | null = null;

function phoneReport(): string {
  if (report !== null) return report;

  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;

  // A stand-in file, because canShare answers on the kind of thing offered
  // rather than its contents — and this has to be answerable before any sheet
  // has been built.
  let files = false;
  try {
    const probe = new File([new Blob(["."])], "sheet.pdf", {
      type: "application/pdf",
    });
    files = navigator.canShare?.({ files: [probe] }) === true;
  } catch {
    files = false;
  }

  report = `${standalone ? "home" : "browser"} · files ${files ? "yes" : "no"}`;
  return report;
}
