-- ============================================================================
-- SHEESHABLES WMS — JOURNAL INVENTORY & REBOXING O–S INSPECTION COLUMNS
-- File: sql/add_journal_inventory_o_to_s_columns.sql
-- Run this script in Supabase SQL Editor (https://supabase.com/dashboard)
-- Adds Columns O–S (like Journal QA) to public.journal_packing_list
-- and public.journal_rebox_packing_list
-- ============================================================================

ALTER TABLE public.journal_packing_list
    ADD COLUMN IF NOT EXISTS front_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS back_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS title_page_image TEXT,
    ADD COLUMN IF NOT EXISTS spine_image TEXT,
    ADD COLUMN IF NOT EXISTS edition_notice_image TEXT;

ALTER TABLE public.journal_rebox_packing_list
    ADD COLUMN IF NOT EXISTS front_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS back_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS title_page_image TEXT,
    ADD COLUMN IF NOT EXISTS spine_image TEXT,
    ADD COLUMN IF NOT EXISTS edition_notice_image TEXT;

NOTIFY pgrst, 'reload schema';
