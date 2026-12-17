CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "aggregate_type" VARCHAR(64) NOT NULL,
    "aggregate_id" VARCHAR(64) NOT NULL,
    "event_type" VARCHAR(128) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "published_at" TIMESTAMPTZ(6),

    CONSTRAINT "pk_outbox_events" PRIMARY KEY ("id"),
    CONSTRAINT "ck_outbox_events_status" CHECK ("status" IN ('PENDING', 'PUBLISHED', 'FAILED'))
);

CREATE INDEX "ix_outbox_events_status_created" ON "outbox_events"("status", "created_at");

CREATE TABLE "processed_events" (
    "event_id" VARCHAR(128) NOT NULL,
    "consumer_group" VARCHAR(64) NOT NULL,
    "aggregate_id" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "pk_processed_events" PRIMARY KEY ("event_id", "consumer_group")
);

CREATE INDEX "ix_processed_events_consumer_aggregate" ON "processed_events"("consumer_group", "aggregate_id");
