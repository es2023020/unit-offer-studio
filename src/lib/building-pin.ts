/**
 * Writing a building's pin on the numbered plan to the database.
 *
 * The pin is placed by clicking the plan, so an operator pinning eleven buildings
 * does it in a burst. Two rules come out of that:
 *
 * - No click may be lost, and the last click on a building is the position the
 *   database keeps. Writes for one building are chained, so a slow first write can
 *   never land after the second one and put the old position back.
 * - Writes for different buildings are independent, so a slow write for D2A8 does
 *   not hold up the click on D3A1 or put D2A8's numbers on D3A1.
 *
 * The store is updated by the caller at click time, so the pin lands under the
 * cursor without waiting for the network; this only owns the writes.
 */
export type PinWriter = {
  write: (buildingId: string, x: number, y: number) => Promise<void>;
  pending: (buildingId: string) => boolean;
};

export function createPinWriter(
  save: (buildingId: string, x: number, y: number) => Promise<void>,
): PinWriter {
  const chains = new Map<string, Promise<void>>();

  return {
    write(buildingId, x, y) {
      const previous = chains.get(buildingId) ?? Promise.resolve();
      // A failed earlier write must not swallow the click that came after it.
      const next = previous.catch(() => undefined).then(() => save(buildingId, x, y));
      chains.set(buildingId, next);
      const settle = () => {
        if (chains.get(buildingId) === next) chains.delete(buildingId);
      };
      void next.then(settle, settle);
      return next;
    },
    pending(buildingId) {
      return chains.has(buildingId);
    },
  };
}
