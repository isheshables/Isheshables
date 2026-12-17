-- ====================================================================
-- SHEESHABLES WMS — DEDICATED JOURNAL REBOXING TABLE
-- File: sql/create_journal_rebox_packing_list.sql
-- Run this script in the Supabase SQL Editor (https://supabase.com/dashboard)
-- Keeps Journal Reboxing strictly isolated from Book Reboxing (rebox_packing_list)
-- ====================================================================

-- 1. Create the dedicated journal_rebox_packing_list table
CREATE TABLE IF NOT EXISTS public.journal_rebox_packing_list (
    id BIGSERIAL PRIMARY KEY,
    lotno TEXT NOT NULL,
    order_num TEXT,
    boxno TEXT, -- Starts NULL for pending items, assigned RB-XXXX upon floor carton packing
    isbn TEXT NOT NULL,
    issn TEXT,
    title TEXT NOT NULL,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT DEFAULT '0',
    quantity_part INTEGER DEFAULT 1,
    project TEXT NOT NULL,
    status TEXT DEFAULT 'Pending', -- Default becomes 'Ok For Scanning' once assigned to carton
    inventory_status TEXT,
    issue_type TEXT,
    issue_reason TEXT,
    physical_title TEXT,
    physical_author TEXT,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ,
    session_id TEXT,
    image_verification_path TEXT,
    remarks TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Fast lookup indexes for barcode scanning, lot grouping & carton audit
CREATE INDEX IF NOT EXISTS idx_journal_rebox_project_lot_box ON public.journal_rebox_packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_isbn ON public.journal_rebox_packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_issn ON public.journal_rebox_packing_list (issn);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_boxno ON public.journal_rebox_packing_list (boxno);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_status ON public.journal_rebox_packing_list (status);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.journal_rebox_packing_list ENABLE ROW LEVEL SECURITY;

-- 4. Grant access policy for warehouse operators (anon & authenticated)
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'journal_rebox_packing_list' AND policyname = 'Allow public full access on journal_rebox_packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_rebox_packing_list" 
        ON public.journal_rebox_packing_list 
        FOR ALL 
        USING (true) 
        WITH CHECK (true);
    END IF;
END $$;

-- 5. Notify PostgREST to reload schema cache immediately
NOTIFY pgrst, 'reload schema';



-- Add image verification column for existing schemas
ALTER TABLE public.journal_rebox_packing_list ADD COLUMN IF NOT EXISTS image_verification_path TEXT;

-- Add QA-style Inspection Columns O to S (Front Cover, Back Cover, Title Page, Spine, Edition Notice)
ALTER TABLE public.journal_rebox_packing_list
    ADD COLUMN IF NOT EXISTS front_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS back_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS title_page_image TEXT,
    ADD COLUMN IF NOT EXISTS spine_image TEXT,
    ADD COLUMN IF NOT EXISTS edition_notice_image TEXT;

NOTIFY pgrst, 'reload schema';
