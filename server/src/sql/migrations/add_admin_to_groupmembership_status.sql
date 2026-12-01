-- Migration: Add the ADMIN value to the group membership status enum
-- Date: 2026-11-29
-- Description: Tribe owners and promoted members are stored with the ADMIN status
--              (see GroupMembership model). Databases created from the previous model
--              only accepted INVITED, REQUESTED, MEMBER and REJECTED, so creating a tribe
--              failed on them. This migration is idempotent: it does nothing when the
--              value already exists.

ALTER TYPE public."enum_groupMemberships_status" ADD VALUE IF NOT EXISTS 'ADMIN';
