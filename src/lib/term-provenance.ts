/**
 * Which words on the page belong to the developer and which to the sales desk.
 *
 * The Badya price list states no payment terms at all and the brochure says only
 * "Extended Payment plan"; palmhillsonline.com states "1.5% Downpayment l 12 Years
 * Installments". So the down payment and the term are the developer's, and the
 * quarterly frequency and the 8% maintenance are ours. A figure the developer
 * stated needs no hedge; a figure we entered does, in one word.
 */

export type TermsSource = "developer_document" | "sales_desk";

export function termQualifier(source: TermsSource | null | undefined): string {
  if (source === "developer_document") return "";
  if (source === "sales_desk") return "indicative";
  return "indicative";
}

export function maintenanceQualifier(source: TermsSource | null | undefined): string {
  if (source === "developer_document") return "";
  return "estimated";
}

/**
 * The operator's note, printed only when the offer asks for it and only as the
 * operator wrote it. The source enum and the document field are not one story: a
 * plan can read "Frequency entered by the sales desk; down payment 1.5% and
 * 12-year term from palmhillsonline.com", so nothing here derives a sentence from
 * the enum.
 */
export function termsNote(input: {
  printTermsNote?: boolean | null;
  document?: string | null;
}): string {
  if (!input.printTermsNote) return "";
  return (input.document ?? "").trim();
}
