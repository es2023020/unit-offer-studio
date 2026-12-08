/**
 * Creating an offer is a server write, or it is nothing.
 *
 * With no server session the screen used to keep the offer in the browser and say
 * "Offer created." - and with the unit hold, that is worse than a lost offer: it
 * would look like the unit was taken when nothing anywhere had taken it. The
 * deletes already refuse this way; creation now does too.
 */
export type OfferCreateDeps<T> = {
  hasSession: () => Promise<boolean>;
  create: (offer: T) => Promise<T>;
};

export const NO_SESSION_CREATE_MESSAGE =
  "Sign in to create an offer. Nothing was saved, and no unit was put on hold.";

export async function saveNewOffer<T>(draft: T, deps: OfferCreateDeps<T>): Promise<T> {
  if (!(await deps.hasSession())) {
    throw new Error(NO_SESSION_CREATE_MESSAGE);
  }
  return deps.create(draft);
}
