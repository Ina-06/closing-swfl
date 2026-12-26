"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { listen } from "@/lib/db/listen";
import { getDb } from "@/lib/firebase/client";
import {
  matchKeyFor,
  readTask as toTask,
  reassigned,
  unseenRepairs,
  type NewRepair,
} from "@/lib/repairs";
import type { RepairTask } from "@/lib/types";

/**
 * The repairs board's reads and writes.
 *
 * A top-level collection rather than something under a session, because a
 * repair is not part of a night. It is opened on one and closed on another,
 * and hanging it off the night it came from would mean the board could only be
 * assembled by reading every session there has ever been.
 */

const COLLECTION = "repairs";

/**
 * How far back the board looks.
 *
 * Everything — open, done and archived — comes down one listener, which is
 * what lets the three tabs be a filter over one list rather than three queries
 * that can disagree with each other. It also means the whole board needs no
 * composite index at all: one collection, one sort, no `where`.
 *
 * Five hundred is years of a station this size. The board says so when it is
 * full rather than quietly dropping the oldest, because a to-do list that
 * loses items is worse than one that admits it is long.
 */
const MAX_TASKS = 500;

function repairsCollection() {
  return collection(getDb(), COLLECTION);
}

/**
 * The whole board, live.
 *
 * Ordered newest first in the query purely to bound which five hundred come
 * down; the board sorts what it gets for itself, because a task whose
 * `createdAt` has not reached the server yet has no place in a server-side
 * sort and would sit at the bottom of the list for the second it takes to
 * settle. See byNewest.
 */
export function useRepairs() {
  const [tasks, setTasks] = useState<RepairTask[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return listen(
      query(repairsCollection(), orderBy("createdAt", "desc"), limit(MAX_TASKS)),
      (snapshot) => {
        setTasks(
          snapshot.docs.map((document) =>
            /**
             * The same "estimate" the entries listener uses, and for the same
             * reason: `doneAt` is a server timestamp, and the countdown to the
             * archive is rendered off it. Without the estimate a task ticked
             * off a second ago has no stamp, and the line under it would read
             * as though the clock had not started.
             */
            toTask(document.data({ serverTimestamps: "estimate" }), document.id),
          ),
        );
        setError(null);
      },
      (snapshotError) => {
        setTasks([]);
        setError(snapshotError.message);
      },
    );
  }, []);

  return {
    tasks: tasks ?? [],
    loading: tasks === null,
    /** True while the listener is returning everything it is allowed to. */
    capped: (tasks?.length ?? 0) >= MAX_TASKS,
    error,
  };
}

/** The last answer, so the next van's form does not start from nothing. */
let lastOpen: RepairTask[] = [];

/** Every job not done yet, for the closing form. The done ones are never read. */
export function useOpenRepairs(): RepairTask[] {
  const [tasks, setTasks] = useState(lastOpen);
  useEffect(
    () =>
      listen(
        query(repairsCollection(), where("done", "==", false), limit(MAX_TASKS)),
        (snapshot) => {
          lastOpen = snapshot.docs.map((document) =>
            toTask(document.data({ serverTimestamps: "estimate" }), document.id),
          );
          setTasks(lastOpen);
        },
        // A reminder, not the record: without it the form works as it always did.
        (error) => console.warn("Could not read the open repairs:", error),
      ),
    [],
  );
  return tasks;
}

/**
 * Of tonight's van issues, the ones the board has not got, to be looked at
 * before they are sent. With no signal the wait is short and the answer is all
 * of them: pushRepairs asks the board again when it writes.
 */
export async function newRepairs(candidates: NewRepair[]): Promise<NewRepair[]> {
  if (candidates.length === 0) return [];
  const board = getDocs(
    query(repairsCollection(), orderBy("createdAt", "desc"), limit(MAX_TASKS)),
  ).then((snapshot) =>
    unseenRepairs(
      candidates,
      snapshot.docs.map((document) => toTask(document.data(), document.id)),
    ),
  );
  const patience = new Promise<NewRepair[]>((resolve) =>
    setTimeout(() => resolve(candidates), 4000),
  );
  return Promise.race([board, patience]).catch(() => candidates);
}

/** The shape every write puts on a new document. */
function taskFields(input: NewRepair, updatedBy: string) {
  return {
    title: input.title,
    source: input.source,
    nightKey: input.nightKey,
    driverName: input.driverName,
    matchKey: input.matchKey,
    done: false,
    doneAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy,
  };
}

/** A task typed on the board. Returns its id so the list can settle on it. */
export async function addRepair(
  input: NewRepair,
  updatedBy: string,
): Promise<string> {
  const created = await addDoc(repairsCollection(), taskFields(input, updatedBy));
  return created.id;
}

/**
 * End Day's write: tonight's van issues, minus whatever is already on the board.
 *
 * The board is read here rather than passed in, because the screen that calls
 * this is the closer's phone and it has no repairs listener open — it has no
 * business having one. One read, one batch, and the count of what was actually
 * posted comes back so the closer can be told.
 *
 * Deliberately not a transaction. Two people ending the same night at the same
 * second is not a thing that happens — there is one closer, on one phone, in
 * one yard — and the cost of getting it wrong is a duplicate line on a to-do
 * list, which anybody can tick off. The cost of a transaction failing at that
 * moment is the closer staring at an error on the last thing he does all night.
 */
export async function pushRepairs(
  candidates: NewRepair[],
  updatedBy: string,
): Promise<number> {
  if (candidates.length === 0) return 0;

  const snapshot = await getDocs(
    query(repairsCollection(), orderBy("createdAt", "desc"), limit(MAX_TASKS)),
  );
  const existing = snapshot.docs.map((document) =>
    toTask(document.data(), document.id),
  );

  const fresh = unseenRepairs(candidates, existing);
  if (fresh.length === 0) return 0;

  const batch = writeBatch(getDb());
  for (const task of fresh) {
    batch.set(doc(repairsCollection()), taskFields(task, updatedBy));
  }
  await batch.commit();

  return fresh.length;
}

/**
 * Tick a task off, or put it back.
 *
 * `doneAt` is stamped by the server and cleared on the way back, so a task
 * ticked off by mistake and un-ticked does not carry a month-old archive clock
 * around with it.
 */
export async function setRepairDone(
  taskId: string,
  done: boolean,
  updatedBy: string,
) {
  await updateDoc(doc(repairsCollection(), taskId), {
    done,
    doneAt: done ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * Correct what a task says.
 *
 * `matchKey` is rewritten alongside the line, never left behind. It is derived
 * from what the job says, and a task whose key still describes what it used to
 * say is a task that will quietly block the wrong fault from being posted a
 * month later.
 */
export async function editRepair(
  taskId: string,
  title: string,
  updatedBy: string,
) {
  await updateDoc(doc(repairsCollection(), taskId), {
    title,
    matchKey: matchKeyFor(title),
    updatedAt: serverTimestamp(),
    updatedBy,
  });
}

/**
 * Give several jobs to one workshop or person, or to nobody with "". One
 * batch: they all move or none of them do.
 */
export async function assignRepairs(
  tasks: readonly RepairTask[],
  code: string,
  known: readonly string[],
  updatedBy: string,
) {
  const batch = writeBatch(getDb());
  for (const { id, title, matchKey } of reassigned(tasks, code, known)) {
    batch.update(doc(repairsCollection(), id), {
      title,
      matchKey,
      updatedAt: serverTimestamp(),
      updatedBy,
    });
  }
  await batch.commit();
}

/**
 * Remove a task outright.
 *
 * The one delete in this half of the app, and it is here for the same reason
 * the dispatcher has one on entries: a line typed by mistake. Ticking a task
 * off means the van was seen to; deleting it means it should never have been
 * asked for, and a board that cannot say that accumulates lies. The board asks
 * twice before it calls this.
 */
export async function removeRepair(taskId: string) {
  await deleteDoc(doc(repairsCollection(), taskId));
}
