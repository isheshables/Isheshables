-- ====================================================================
-- SHEESHABLES WMS — DEDICATED JOURNAL HOLD DISCREPANCY COLUMNS
-- File: sql/add_journal_hold_dedicated_columns.sql
-- Run this script in Supabase SQL Editor (https://supabase.com/dashboard)
-- 
-- Stores every Hold reason and physical answer into its OWN
-- DEDICATED COLUMN (Physical ISSN, Physical Volume, etc.)
-- ====================================================================

-- 1. Dedicated Hold Columns for public.journal_packing_list
ALTER TABLE public.journal_packing_list
    ADD COLUMN IF NOT EXISTS hold_wrong_issn BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_issn TEXT,
    ADD COLUMN IF NOT EXISTS physical_issn TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_issn TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_year BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_year TEXT,
    ADD COLUMN IF NOT EXISTS physical_year TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_year TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_volume BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_volume TEXT,
    ADD COLUMN IF NOT EXISTS physical_volume TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_volume TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_issue BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_issue TEXT,
    ADD COLUMN IF NOT EXISTS physical_issue TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_issue TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_publisher BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_publisher TEXT,
    ADD COLUMN IF NOT EXISTS physical_publisher TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_publisher TEXT,

    ADD COLUMN IF NOT EXISTS hold_no_part_indicator BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_parts TEXT,
    ADD COLUMN IF NOT EXISTS physical_parts TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_parts TEXT,

    ADD COLUMN IF NOT EXISTS hold_part_not_complete BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS parts_received TEXT,
    ADD COLUMN IF NOT EXISTS parts_missing TEXT,

    ADD COLUMN IF NOT EXISTS hold_no_copyright BOOLEAN DEFAULT FALSE,

    ADD COLUMN IF NOT EXISTS hold_mismatch_title BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_title TEXT,

    ADD COLUMN IF NOT EXISTS hold_reasons TEXT;

-- 2. Dedicated Hold Columns for public.journal_rebox_packing_list
ALTER TABLE public.journal_rebox_packing_list
    ADD COLUMN IF NOT EXISTS hold_wrong_issn BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_issn TEXT,
    ADD COLUMN IF NOT EXISTS physical_issn TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_issn TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_year BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_year TEXT,
    ADD COLUMN IF NOT EXISTS physical_year TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_year TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_volume BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_volume TEXT,
    ADD COLUMN IF NOT EXISTS physical_volume TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_volume TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_issue BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_issue TEXT,
    ADD COLUMN IF NOT EXISTS physical_issue TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_issue TEXT,

    ADD COLUMN IF NOT EXISTS hold_wrong_publisher BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_publisher TEXT,
    ADD COLUMN IF NOT EXISTS physical_publisher TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_publisher TEXT,

    ADD COLUMN IF NOT EXISTS hold_no_part_indicator BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_parts TEXT,
    ADD COLUMN IF NOT EXISTS physical_parts TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_parts TEXT,

    ADD COLUMN IF NOT EXISTS hold_part_not_complete BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS parts_received TEXT,
    ADD COLUMN IF NOT EXISTS parts_missing TEXT,

    ADD COLUMN IF NOT EXISTS hold_no_copyright BOOLEAN DEFAULT FALSE,

    ADD COLUMN IF NOT EXISTS hold_mismatch_title BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS correct_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS corrected_physical_title TEXT,

    ADD COLUMN IF NOT EXISTS hold_reasons TEXT;

-- 3. Notify PostgREST to reload schema cache immediately
NOTIFY pgrst, 'reload schema';
