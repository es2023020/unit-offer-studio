import { describe, expect, it } from "vitest";
import {
  normaliseWhatsappNumber,
  offerLinkLifetimeSeconds,
  whatsappLink,
  whatsappOfferMessage,
} from "@/lib/whatsapp-offer";

describe("the client's number", () => {
  it("turns an Egyptian mobile into international form", () => {
    expect(normaliseWhatsappNumber("01012345678")).toBe("201012345678");
    expect(normaliseWhatsappNumber("0101 234 5678")).toBe("201012345678");
    expect(normaliseWhatsappNumber("+20 101 234 5678")).toBe("201012345678");
    expect(normaliseWhatsappNumber("00201012345678")).toBe("201012345678");
    expect(normaliseWhatsappNumber("1012345678")).toBe("201012345678");
  });

  it("keeps a number that already has another country code", () => {
    expect(normaliseWhatsappNumber("+44 7700 900123")).toBe("447700900123");
    expect(normaliseWhatsappNumber("971501234567")).toBe("971501234567");
  });

  it("refuses what cannot be a number", () => {
    expect(normaliseWhatsappNumber("")).toBeNull();
    expect(normaliseWhatsappNumber(null)).toBeNull();
    expect(normaliseWhatsappNumber("call me")).toBeNull();
    expect(normaliseWhatsappNumber("12345")).toBeNull();
  });
});

describe("how long the link lives", () => {
  it("ends with the offer's validity date", () => {
    const now = new Date("2026-12-08T12:00:00");
    const seconds = offerLinkLifetimeSeconds("2026-12-20", now);
    expect(seconds).toBe(Math.floor((new Date("2026-12-20T23:59:59").getTime() - now.getTime()) / 1000));
  });

  it("never outlives 30 days", () => {
    const now = new Date("2026-12-08T12:00:00");
    expect(offerLinkLifetimeSeconds("2027-06-01", now)).toBe(30 * 24 * 60 * 60);
  });

  it("has no link for an offer that has already expired", () => {
    const now = new Date("2026-12-08T12:00:00");
    expect(offerLinkLifetimeSeconds("2026-12-01", now)).toBeNull();
  });
});

describe("the message", () => {
  it("says who, what, how much, until when, and carries the link", () => {
    const text = whatsappOfferMessage({
      clientName: "Claire Bennett",
      projectName: "Badya",
      unitCode: "A-101",
      area: 120,
      totalPrice: "EGP 8,500,000",
      validUntil: "20 Dec 2026",
      link: "https://example.test/offer.pdf",
    });

    expect(text).toContain("Hello Claire Bennett");
    expect(text).toContain("unit A-101 at Badya");
    expect(text).toContain("120 m²");
    expect(text).toContain("EGP 8,500,000");
    expect(text).toContain("20 Dec 2026");
    expect(text.trim().endsWith("https://example.test/offer.pdf")).toBe(true);
  });

  it("greets the buyer without a name when the offer was built before they were known", () => {
    const text = whatsappOfferMessage({
      clientName: "",
      projectName: "Badya",
      unitCode: "A-101",
      area: 120,
      totalPrice: "EGP 8,500,000",
      validUntil: "20 Dec 2026",
      link: "https://example.test/offer.pdf",
    });

    expect(text.startsWith("Hello,")).toBe(true);
    expect(text).not.toContain("Hello ,");
  });

  it("encodes the link so a quote or an ampersand survives WhatsApp", () => {
    const link = whatsappLink("201012345678", "Hi \"there\" & welcome");
    expect(link.startsWith("https://wa.me/201012345678?text=")).toBe(true);
    expect(link).not.toContain('"');
    expect(decodeURIComponent(link.split("text=")[1] ?? "")).toBe('Hi "there" & welcome');
  });
});
