ALTER TABLE "Ticket"
  ADD COLUMN "supportTeam" TEXT NOT NULL DEFAULT 'IT 支持中心',
  ADD COLUMN "responseDueAt" TIMESTAMP(3),
  ADD COLUMN "firstRespondedAt" TIMESTAMP(3),
  ADD COLUMN "waitingFor" TEXT,
  ADD COLUMN "resolution" TEXT,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "requestType" TEXT NOT NULL DEFAULT 'incident',
  ADD COLUMN "requestDetails" JSONB,
  ADD COLUMN "approvalStatus" TEXT;
CREATE INDEX "Ticket_supportTeam_responseDueAt_idx" ON "Ticket"("supportTeam", "responseDueAt");
CREATE SEQUENCE ticket_number_seq START WITH 1001;
SELECT setval('ticket_number_seq', GREATEST(1000, COALESCE(MAX(split_part("ticketNo", '-', 3)::BIGINT), 1000)))
FROM "Ticket" WHERE "ticketNo" ~ '^IT-[0-9]{4}-[0-9]+$';
UPDATE "Ticket" t SET "supportTeam" = c."ownerTeam" FROM "ServiceCategory" c WHERE t.category = c.name;
UPDATE "Ticket" t SET "firstRespondedAt" = (
  SELECT MIN(e."createdAt") FROM "TicketEvent" e JOIN "User" u ON u.id = e."actorId"
  WHERE e."ticketId" = t.id AND e.visibility = 'public' AND u.role IN ('IT_AGENT', 'ADMIN')
    AND e."eventType" IN ('status', 'comment')
);
UPDATE "Ticket" t SET "waitingFor" = (
  SELECT e.content FROM "TicketEvent" e WHERE e."ticketId" = t.id AND e."eventType" = 'status'
    AND e.visibility = 'public' ORDER BY e."createdAt" DESC, e.id DESC LIMIT 1
) WHERE t.status = 'WAITING_USER';
UPDATE "Ticket" t SET resolution = (
  SELECT e.content FROM "TicketEvent" e WHERE e."ticketId" = t.id AND e."eventType" = 'status'
    AND e.visibility = 'public' ORDER BY e."createdAt" DESC, e.id DESC LIMIT 1
) WHERE t.status IN ('RESOLVED', 'CLOSED');

CREATE TABLE "TicketAttachment" (
  "id" TEXT NOT NULL PRIMARY KEY, "eventId" TEXT NOT NULL REFERENCES "TicketEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL, "sizeBytes" INTEGER NOT NULL, "data" BYTEA NOT NULL
);
CREATE INDEX "TicketAttachment_eventId_idx" ON "TicketAttachment"("eventId");
CREATE TABLE "TicketNotification" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "ticketId" TEXT NOT NULL REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE, "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "readAt" TIMESTAMP(3)
);
CREATE INDEX "TicketNotification_userId_readAt_createdAt_idx" ON "TicketNotification"("userId", "readAt", "createdAt");

ALTER TABLE "KnowledgeDocument" ADD COLUMN "departmentScope" TEXT, ADD COLUMN "indexingUntil" TIMESTAMP(3);
ALTER TABLE "KnowledgeVersion" ADD COLUMN "filePath" TEXT, ADD COLUMN "available" BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE "KnowledgeVersion" v SET "filePath" = d."filePath", available = TRUE FROM "KnowledgeDocument" d WHERE d."activeVersionId" = v.id AND v.status = 'READY';

ALTER TABLE "Message" ADD COLUMN "helpful" BOOLEAN;
UPDATE "Ticket" t SET "responseDueAt" = (
  SELECT GREATEST(d.day + INTERVAL '9 hours', t."createdAt" + INTERVAL '8 hours')
    + (COALESCE(c."slaHours", 8) - d.prior_hours) * INTERVAL '1 hour' - INTERVAL '8 hours'
  FROM (
    SELECT day, COALESCE(SUM(available) OVER (ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS prior_hours,
      available
    FROM (
      SELECT day, GREATEST(0, EXTRACT(EPOCH FROM (day + INTERVAL '18 hours' -
        GREATEST(day + INTERVAL '9 hours', t."createdAt" + INTERVAL '8 hours'))) / 3600) AS available
      FROM generate_series(date_trunc('day', t."createdAt" + INTERVAL '8 hours'),
        date_trunc('day', t."createdAt" + INTERVAL '8 hours') + INTERVAL '30 days', INTERVAL '1 day') AS d(day)
      WHERE EXTRACT(ISODOW FROM day) <= 5
    ) AS working_days
  ) AS d
  WHERE (d.prior_hours + d.available) >= COALESCE(c."slaHours", 8)
  ORDER BY d.day LIMIT 1
) FROM "ServiceCategory" c WHERE c.name = t.category;
