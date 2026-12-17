-- ====================================================================
-- SHEESHABLES WMS — DEDICATED JOURNAL INVENTORY TABLE
-- File: sql/create_journal_packing_list.sql
-- Run this script in the Supabase SQL Editor (https://supabase.com/dashboard)
-- Separates Journal Inventory completely from Book Inventory (packing_list)
-- ====================================================================

-- 1. Create the dedicated journal_packing_list table
CREATE TABLE IF NOT EXISTS public.journal_packing_list (
    id BIGSERIAL PRIMARY KEY,
    lotno TEXT NOT NULL,
    order_num TEXT,
    boxno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    issn TEXT,
    title TEXT NOT NULL,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT DEFAULT '0',
    project TEXT NOT NULL,
    inventory_status TEXT DEFAULT 'Pending',
    inventory_image_verification_path TEXT,
    remarks TEXT,
    status TEXT DEFAULT 'Pending',
    issue_type TEXT,
    issue_reason TEXT,
    inventory_user TEXT,
    inventory_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Fast lookup indexes for barcode scanning & box cascades
CREATE INDEX IF NOT EXISTS idx_journal_pl_project_lot_box ON public.journal_packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_pl_isbn ON public.journal_packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_pl_issn ON public.journal_packing_list (issn);
CREATE INDEX IF NOT EXISTS idx_journal_pl_status ON public.journal_packing_list (inventory_status);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.journal_packing_list ENABLE ROW LEVEL SECURITY;

-- 4. Grant access policy for warehouse operators (anon & authenticated)
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'journal_packing_list' AND policyname = 'Allow public full access on journal_packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_packing_list" 
        ON public.journal_packing_list 
        FOR ALL 
        USING (true) 
        WITH CHECK (true);
    END IF;
END $$;

-- 5. (OPTIONAL) Migrate any existing journal records from packing_list into journal_packing_list:
-- INSERT INTO public.journal_packing_list (lotno, boxno, isbn, title, project, status, inventory_status, remarks, created_at, updated_at)
-- SELECT lotno, boxno, isbn, title, project, status, inventory_status, remarks, created_at, updated_at
-- FROM public.packing_list
-- WHERE project ILIKE '%journal%' OR remarks ILIKE '%JOURNAL_META%'
-- ON CONFLICT DO NOTHING;

-- 6. (OPTIONAL) Remove migrated journal records from book inventory so they never mix:
-- DELETE FROM public.packing_list WHERE project ILIKE '%journal%' OR remarks ILIKE '%JOURNAL_META%';


-- Add image verification column for existing schemas
ALTER TABLE public.journal_packing_list ADD COLUMN IF NOT EXISTS image_verification_path TEXT;

-- Add QA-style Inspection Columns O to S (Front Cover, Back Cover, Title Page, Spine, Edition Notice)
ALTER TABLE public.journal_packing_list
    ADD COLUMN IF NOT EXISTS front_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS back_cover_image TEXT,
    ADD COLUMN IF NOT EXISTS title_page_image TEXT,
    ADD COLUMN IF NOT EXISTS spine_image TEXT,
    ADD COLUMN IF NOT EXISTS edition_notice_image TEXT;

NOTIFY pgrst, 'reload schema';
