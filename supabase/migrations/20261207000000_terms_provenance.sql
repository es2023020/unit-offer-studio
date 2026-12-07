-- Where a payment term came from: a developer document, or the sales desk.
--
-- The offer snapshot held a frequency, a maintenance percentage and a club fee with
-- no record of whether the developer stated them. The operator now records the
-- source next to each term, and an offer may optionally print a note about it.
-- Every column is additive and nullable, and the one flag defaults to false, so
-- nothing existing changes behaviour until the operator sets it.

ALTER TABLE payment_plans
  ADD COLUMN IF NOT EXISTS terms_source text
    CHECK (terms_source IN ('developer_document', 'sales_desk')),
  ADD COLUMN IF NOT EXISTS terms_document text;

ALTER TABLE units
  ADD COLUMN IF NOT EXISTS maintenance_source text
    CHECK (maintenance_source IN ('developer_document', 'sales_desk')),
  ADD COLUMN IF NOT EXISTS maintenance_document text;

ALTER TABLE units
  ADD COLUMN IF NOT EXISTS club_fee numeric(14, 2),
  ADD COLUMN IF NOT EXISTS club_fee_label text,
  ADD COLUMN IF NOT EXISTS base_price numeric(14, 2),
  ADD COLUMN IF NOT EXISTS finishing_price numeric(14, 2);

ALTER TABLE offers
  ADD COLUMN IF NOT EXISTS print_terms_note boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN payment_plans.terms_source IS
  'Who stated the payment terms: developer_document or sales_desk. Null means not recorded yet.';
COMMENT ON COLUMN payment_plans.terms_document IS
  'Name of the developer document the terms came from, when there is one.';
COMMENT ON COLUMN units.maintenance_source IS
  'Who stated the maintenance percentage: developer_document or sales_desk. Null means not recorded yet.';
COMMENT ON COLUMN units.maintenance_document IS
  'Name of the developer document the maintenance percentage came from, when there is one.';
COMMENT ON COLUMN units.club_fee IS
  'Club membership charged separately from the unit price, as the developer price list states it. Null when the unit carries none.';
COMMENT ON COLUMN units.club_fee_label IS
  'The developer''s own wording for that charge, such as "Club (Pricing Structure)".';
COMMENT ON COLUMN units.base_price IS
  'The part of the price the developer states as base, when the price list splits it. Null when there is no split.';
COMMENT ON COLUMN units.finishing_price IS
  'The part of the price the developer states as finishing, when the price list splits it. Null when there is no split.';
COMMENT ON COLUMN offers.print_terms_note IS
  'Whether this offer prints a note saying which terms were not confirmed by the developer. Defaults off.';
