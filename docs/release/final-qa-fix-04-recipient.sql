\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_setting('finalqa04.reviewed_execution', true) IS DISTINCT FROM 'recipient-audit-reviewed'
     OR to_regclass('public."Order"') IS NULL
     OR to_regrole('app_3dkid') IS NULL THEN
    RAISE EXCEPTION 'FINALQA04_REVIEW_OR_BASELINE_GUARD_MISSING';
  END IF;
END $$;
ALTER TABLE public."Order"
  ADD COLUMN "orderContactEmail" text,
  ADD COLUMN "recipientRevision" integer NOT NULL DEFAULT 0;
CREATE TABLE public."OrderRecipientCorrection" (
  id text PRIMARY KEY,
  "orderId" text NOT NULL REFERENCES public."Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "adminId" text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  changes jsonb NOT NULL
);
CREATE INDEX "OrderRecipientCorrection_orderId_createdAt_idx"
  ON public."OrderRecipientCorrection" ("orderId", "createdAt");
REVOKE ALL ON public."OrderRecipientCorrection" FROM PUBLIC, app_3dkid;
GRANT INSERT ON public."OrderRecipientCorrection" TO app_3dkid;
GRANT UPDATE ("customerName", "customerFirstName", "customerLastName", "customerPhone",
  "orderContactEmail", "recipientRevision", "deliveryMethod", city, "shippingAddress", "postalCode",
  "novaPoshtaCity", "novaPoshtaCityRef", "novaPoshtaBranch", "novaPoshtaBranchRef")
  ON public."Order" TO app_3dkid;
COMMIT;
