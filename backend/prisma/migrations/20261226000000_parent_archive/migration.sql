-- Lets a parent without a login be archived and restored. Every existing parent stays active.

-- Give up after five seconds instead of making the school wait behind a busy table. A failed run changes nothing.
SET lock_timeout = '5s';

ALTER TABLE "Parent" ADD COLUMN "isArchived" BOOLEAN NOT NULL DEFAULT false;
