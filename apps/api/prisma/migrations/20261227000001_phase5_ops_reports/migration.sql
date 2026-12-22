-- Phase 5: admin operations and reports (design pack 06 §10)

-- Nightly partner scorecard snapshots
CREATE TABLE "partner_scorecards" (
    "id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "as_of" DATE NOT NULL,
    "period_days" INTEGER NOT NULL,
    "completed" INTEGER NOT NULL DEFAULT 0,
    "on_time_pct" DOUBLE PRECISION,
    "rating_avg" DOUBLE PRECISION,
    "rated_count" INTEGER NOT NULL DEFAULT 0,
    "first_visit_fix_pct" DOUBLE PRECISION,
    "complaints" INTEGER NOT NULL DEFAULT 0,
    "complaint_rate_pct" DOUBLE PRECISION,
    "moves" INTEGER NOT NULL DEFAULT 0,
    "moves_rate_pct" DOUBLE PRECISION,
    "score" INTEGER,
    "band" VARCHAR(10) NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_scorecards_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "partner_scorecards_band_check" CHECK ("band" IN ('TOP', 'GOOD', 'WATCH', 'ACTION', 'NEW')),
    CONSTRAINT "partner_scorecards_score_check" CHECK ("score" IS NULL OR ("score" BETWEEN 0 AND 100)),
    CONSTRAINT "partner_scorecards_new_check" CHECK (("band" = 'NEW') = ("score" IS NULL))
);

CREATE UNIQUE INDEX "partner_scorecards_partner_id_as_of_key" ON "partner_scorecards"("partner_id", "as_of");
CREATE INDEX "partner_scorecards_as_of_band_idx" ON "partner_scorecards"("as_of", "band");

ALTER TABLE "partner_scorecards" ADD CONSTRAINT "partner_scorecards_partner_id_fkey"
    FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Async report exports
CREATE TABLE "report_jobs" (
    "id" UUID NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "format" VARCHAR(5) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'QUEUED',
    "date_from" DATE NOT NULL,
    "date_to" DATE NOT NULL,
    "requested_by_user_id" UUID,
    "s3_key" VARCHAR(300),
    "file_name" VARCHAR(150),
    "row_count" INTEGER,
    "error" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "report_jobs_type_check" CHECK ("type" IN ('TICKETS', 'SLA', 'COMPLAINTS', 'PARTNER_SCORECARDS')),
    CONSTRAINT "report_jobs_format_check" CHECK ("format" IN ('XLSX', 'CSV')),
    CONSTRAINT "report_jobs_status_check" CHECK ("status" IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
    CONSTRAINT "report_jobs_range_check" CHECK ("date_from" <= "date_to"),
    CONSTRAINT "report_jobs_done_check" CHECK ("status" <> 'DONE' OR ("s3_key" IS NOT NULL AND "file_name" IS NOT NULL))
);

CREATE INDEX "report_jobs_status_created_at_idx" ON "report_jobs"("status", "created_at");
CREATE INDEX "report_jobs_requested_by_user_id_created_at_idx" ON "report_jobs"("requested_by_user_id", "created_at");

ALTER TABLE "report_jobs" ADD CONSTRAINT "report_jobs_requested_by_user_id_fkey"
    FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Control centre / reports read paths
CREATE INDEX IF NOT EXISTS "tickets_created_at_idx" ON "tickets"("created_at");
CREATE INDEX IF NOT EXISTS "tickets_completed_at_idx" ON "tickets"("completed_at") WHERE "completed_at" IS NOT NULL;

-- New configurable rules (kept if an admin already edited them)
INSERT INTO "app_settings" ("key", "value", "description", "version", "updated_at") VALUES
  ('ops_rules', '{"newWaitingMinutes":240,"dueSoonMinutes":60,"holdLongHours":24,"otpPendingHours":24}',
   'Control centre: when a request needs action now (Phase 5)', 1, CURRENT_TIMESTAMP),
  ('complaint_rules', '{"ackHours":48,"resolveDays":7,"afterCloseDays":7}',
   'Complaint acknowledge / resolve times and the window after close (Phase 4f/5)', 1, CURRENT_TIMESTAMP),
  ('scorecard_rules', '{"periodDays":90,"minCompleted":10,"weights":{"onTime":30,"rating":25,"firstVisitFix":15,"complaints":15,"moves":15},"bands":{"top":80,"good":60,"watch":40}}',
   'Partner performance score: weights (sum 100), bands and period (Phase 5)', 1, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
