-- The sales desk's own wording for a payment term.
--
-- He types any other indication on the plan in his own words - "3% on delivery",
-- "maintenance paid with the first instalment" - and it has to print on the offer
-- exactly as he typed it. There was nowhere to keep it: schedule_rows holds the
-- arithmetic, and nothing else on the plan is free text.
--
-- Additive and nullable, the same shape as the terms_provenance migration. No row is
-- read or written by this migration, and an empty note stays empty.

ALTER TABLE payment_plans
  ADD COLUMN IF NOT EXISTS terms_note text;

COMMENT ON COLUMN payment_plans.terms_note IS
  'A payment term the sales desk typed in their own words, printed on the offer as typed. Null when there is none.';
