-- Migration: Add a persistent display rank to gifts
-- Date: 2026-12-29

ALTER TABLE public."gifts"
ADD COLUMN IF NOT EXISTS "rank" INTEGER;

WITH ranked_gifts AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "giftListId"
            ORDER BY "createdAt", "id"
        ) - 1 AS new_rank
    FROM public."gifts"
)
UPDATE public."gifts" AS gift
SET "rank" = ranked_gifts.new_rank
FROM ranked_gifts
WHERE gift."id" = ranked_gifts."id"
  AND gift."rank" IS NULL;

ALTER TABLE public."gifts"
ALTER COLUMN "rank" SET DEFAULT 0;

ALTER TABLE public."gifts"
ALTER COLUMN "rank" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "gifts_gift_list_id_rank"
ON public."gifts" ("giftListId", "rank");
