import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  WHATSAPP_NUMBER_ERROR,
  WHATSAPP_NUMBER_LABEL,
  WhatsappSend,
} from "@/components/whatsapp-send";

// The walk found this on a live build: an offer with no client phone could not be
// sent, because the number was asked for in a browser prompt the app cannot draw.
// What is checked here is the offer card itself, not a helper behind it.
describe("sending an offer to WhatsApp", () => {
  it("gives an offer with no phone a field to type the number in", () => {
    const onSend = vi.fn();
    render(<WhatsappSend clientName="Claire Bennett" onSend={onSend} phone="" />);

    const field = screen.getByLabelText(WHATSAPP_NUMBER_LABEL) as HTMLInputElement;
    expect(field.value).toBe("");

    fireEvent.change(field, { target: { value: "01012345678" } });
    fireEvent.click(screen.getByRole("button", { name: /send to whatsapp/i }));

    expect(onSend).toHaveBeenCalledWith({ number: "201012345678", typed: "01012345678" });
  });

  it("opens with the number the offer already holds", () => {
    const onSend = vi.fn();
    render(<WhatsappSend clientName="Claire Bennett" onSend={onSend} phone="+20 101 234 5678" />);

    const field = screen.getByLabelText(WHATSAPP_NUMBER_LABEL) as HTMLInputElement;
    expect(field.value).toBe("+20 101 234 5678");

    fireEvent.click(screen.getByRole("button", { name: /send to whatsapp/i }));
    expect(onSend).toHaveBeenCalledWith({ number: "201012345678", typed: "+20 101 234 5678" });
  });

  it("refuses a number WhatsApp cannot open, and says so in the card", () => {
    const onSend = vi.fn();
    render(<WhatsappSend clientName="Claire Bennett" onSend={onSend} phone="" />);

    fireEvent.change(screen.getByLabelText(WHATSAPP_NUMBER_LABEL), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send to whatsapp/i }));

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(WHATSAPP_NUMBER_ERROR);
  });

  it("asks for the number in the card, never in a browser prompt", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).not.toContain("window.prompt");
    expect(source).toContain("<WhatsappSend");
  });
});
