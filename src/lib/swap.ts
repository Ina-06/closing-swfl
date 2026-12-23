import { TRAINER_WAVE } from "@/lib/waves";

/**
 * Swapping two drivers on the opener's list.
 *
 * What moves is the spot — when he goes, in what, on which route, or what he
 * does as a BUD. What is about the person stays with him: his name, his
 * faults, the note about him running late, and whether he has been ticked off.
 */
export type Spot = {
  wave: string | null;
  van: string;
  route: string;
  task: string;
};

/** A spot as somebody takes it. A trainer rides in his trainee's van. */
export function replacementSpot({ wave, van, route, task }: Spot): Spot {
  return { wave, van: wave === TRAINER_WAVE ? "" : van, route, task };
}

/** What each of the two has afterwards, in the order they were given. */
export function swapSpots(first: Spot, second: Spot): [Spot, Spot] {
  return [replacementSpot(second), replacementSpot(first)];
}
