import { Send } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normaliseWhatsappNumber } from "@/lib/whatsapp-offer";

/**
 * The number an offer goes to, typed on the offer itself.
 *
 * It used to be a browser prompt: on an offer with no client phone the screen
 * asked for the number in a window the app cannot draw, so the send stopped with
 * a refusal and no field to fix it. The number is a plain field beside the
 * button now, and it is checked before anything opens.
 */
export type WhatsappSendRequest = { number: string; typed: string };

export const WHATSAPP_NUMBER_LABEL = "Client WhatsApp number";
export const WHATSAPP_NUMBER_PLACEHOLDER = "0101 234 5678, or +20 101 234 5678";
export const WHATSAPP_NUMBER_ERROR =
  "That is not a number WhatsApp can open. Nothing was sent.";

type Props = {
  clientName: string;
  phone?: string | null;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onSend: (request: WhatsappSendRequest) => void;
};

export function WhatsappSend({
  clientName,
  phone,
  busy = false,
  disabled = false,
  disabledReason,
  onSend,
}: Props) {
  const [typed, setTyped] = useState(phone ?? "");
  const [error, setError] = useState("");

  // The offer's saved number is the one to send to; opening another offer fills it in.
  useEffect(() => {
    setTyped(phone ?? "");
    setError("");
  }, [phone]);

  function handleSend() {
    const number = normaliseWhatsappNumber(typed);
    if (!number) {
      setError(WHATSAPP_NUMBER_ERROR);
      return;
    }
    setError("");
    onSend({ number, typed: typed.trim() });
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2">
        <Input
          aria-label={WHATSAPP_NUMBER_LABEL}
          className="h-8 w-52 text-xs"
          disabled={disabled}
          inputMode="tel"
          onChange={(event) => {
            setTyped(event.target.value);
            setError("");
          }}
          placeholder={WHATSAPP_NUMBER_PLACEHOLDER}
          value={typed}
        />
        <Button
          className="whitespace-nowrap"
          disabled={disabled || busy}
          onClick={handleSend}
          size="sm"
          title={
            disabled
              ? (disabledReason ?? "Only an administrator can mark an offer sent.")
              : `Open WhatsApp for ${clientName} with a link to the PDF.`
          }
          type="button"
          variant="outline"
        >
          <Send aria-hidden="true" className="size-3.5" />
          {busy ? "Preparing…" : "Send to WhatsApp"}
        </Button>
      </div>
      {error ? (
        <p className="mt-1 text-[11px] text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
