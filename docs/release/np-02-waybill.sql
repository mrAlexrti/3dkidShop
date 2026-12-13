\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_setting('np02.reviewed_execution', true) IS DISTINCT FROM 'waybill-recovery-reviewed'
     OR to_regclass('public."OrderRecipientCorrection"') IS NULL
     OR to_regrole('app_3dkid') IS NULL THEN
    RAISE EXCEPTION 'NP02_REVIEW_OR_BASELINE_GUARD_MISSING';
  END IF;
END $$;
ALTER TABLE public."Order"
  ADD COLUMN "novaPoshtaAttemptId" text,
  ADD COLUMN "novaPoshtaAttemptStartedAt" timestamp(3),
  ADD COLUMN "novaPoshtaAttemptFinishedAt" timestamp(3),
  ADD COLUMN "novaPoshtaAttemptDetails" jsonb;

CREATE UNIQUE INDEX "Order_novaPoshtaTtn_key" ON public."Order" ("novaPoshtaTtn");
CREATE UNIQUE INDEX "Order_novaPoshtaTtnRef_key" ON public."Order" ("novaPoshtaTtnRef");

CREATE TABLE public."OrderWaybillAttempt" (
  id text PRIMARY KEY,
  "orderId" text NOT NULL REFERENCES public."Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "adminId" text NOT NULL,
  "startedAt" timestamp(3) NOT NULL,
  snapshot jsonb NOT NULL
);
CREATE INDEX "OrderWaybillAttempt_orderId_startedAt_idx"
  ON public."OrderWaybillAttempt" ("orderId", "startedAt");
REVOKE ALL ON public."OrderWaybillAttempt" FROM PUBLIC, app_3dkid;
GRANT INSERT ON public."OrderWaybillAttempt" TO app_3dkid;

CREATE TABLE public."OrderWaybillRecovery" (
  id text PRIMARY KEY,
  "orderId" text NOT NULL REFERENCES public."Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "adminId" text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  action text NOT NULL,
  "attemptId" text,
  evidence jsonb NOT NULL
);
CREATE INDEX "OrderWaybillRecovery_orderId_createdAt_idx"
  ON public."OrderWaybillRecovery" ("orderId", "createdAt");

REVOKE ALL ON public."OrderWaybillRecovery" FROM PUBLIC, app_3dkid;
GRANT INSERT ON public."OrderWaybillRecovery" TO app_3dkid;
GRANT UPDATE ("novaPoshtaAttemptId", "novaPoshtaAttemptStartedAt", "novaPoshtaAttemptFinishedAt",
  "novaPoshtaAttemptDetails", "novaPoshtaStatus", "novaPoshtaStatusCode", "novaPoshtaTtn", "novaPoshtaTtnRef",
  "novaPoshtaCreatedAt", "novaPoshtaError") ON public."Order" TO app_3dkid;
COMMIT;
