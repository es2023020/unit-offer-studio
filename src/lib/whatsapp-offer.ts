/**
 * Sending an offer to a client on WhatsApp.
 *
 * WhatsApp cannot carry a file, so what the client receives is a short message
 * and a link to the PDF. Everything here is the part that has to be right before
 * anything is opened: the number in international form, how long the link lives,
 * and the words. The send itself is a click; nothing here sends on its own.
 */

/** Egypt, because that is where the clients are unless the number says otherwise. */
export const DEFAULT_COUNTRY_CODE = "20";

/**
 * A phone number as WhatsApp wants it: digits only, with the country code.
 * Accepts what people actually type - 01012345678, +20 101 234 5678,
 * 00201012345678, 1012345678 - and returns null when it cannot be one.
 */
export function normaliseWhatsappNumber(
  raw: string | null | undefined,
  defaultCountry = DEFAULT_COUNTRY_CODE,
): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const hadPlus = text.startsWith("+");
  let digits = text.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!hadPlus) {
    if (digits.startsWith("0")) {
      digits = defaultCountry + digits.replace(/^0+/, "");
    } else if (digits.length <= 10) {
      // A local number typed without its trunk zero: 1012345678.
      digits = defaultCountry + digits;
    }
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** How long the link may live: until the offer stops being valid, never past 30 days. */
export function offerLinkLifetimeSeconds(
  validUntil: string,
  now: Date = new Date(),
): number | null {
  const end = new Date(`${validUntil.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(end.getTime())) return null;
  const seconds = Math.floor((end.getTime() - now.getTime()) / 1000);
  if (seconds <= 0) return null;
  return Math.min(seconds, 30 * 24 * 60 * 60);
}

export type WhatsappOfferInput = {
  clientName: string;
  projectName: string;
  unitCode: string;
  area: number;
  totalPrice: string;
  validUntil: string;
  link: string;
};

/** Short and plain: who it is for, what it is, what it costs, when it stops. */
export function whatsappOfferMessage(input: WhatsappOfferInput): string {
  const greeting = input.clientName.trim() ? `Hello ${input.clientName.trim()},` : "Hello,";
  return [
    greeting,
    ``,
    `Here is the offer for unit ${input.unitCode} at ${input.projectName}: ${input.area} m², total ${input.totalPrice}, valid until ${input.validUntil}.`,
    ``,
    input.link,
  ].join("\n");
}

export function whatsappLink(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
