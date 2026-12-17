-- ============================================================================
-- SHEESHABLES WMS — OTHERS BOOK & JOURNAL CHECKING TABLE SCHEMA
-- File: sql/create_others_checking.sql
-- Purpose: Dedicated checking station table for "Others Book Checking"
--          (item_type = 'book') and "Others Journal Checking"
--          (item_type = 'journal').
--          Captures Physical Publication Year, Volume, Issues, Parts,
--          Publisher, Required Fill-In for blank/N/A Order/Print ISSN/Title,
--          and Corrected Physical overrides when manifest mismatches physical.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.others_checking_list (
    id BIGSERIAL PRIMARY KEY,
    item_type TEXT NOT NULL DEFAULT 'journal', -- 'book' | 'journal'
    lotno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    order_num TEXT,
    issn TEXT,
    title TEXT,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT,
    project TEXT NOT NULL DEFAULT 'Others',
    boxno TEXT,

    -- Original Manifest Values (preserved whenever operator fills or corrects)
    orig_order_num TEXT,
    orig_issn TEXT,
    orig_title TEXT,

    -- Corrected Physical Values (populated when physical copy differs from manifest)
    corrected_order_num TEXT,
    corrected_issn TEXT,
    corrected_title TEXT,

    -- Discrepancy / Blank-Fill Audit Flags
    order_mismatch BOOLEAN DEFAULT FALSE,
    issn_mismatch BOOLEAN DEFAULT FALSE,
    title_mismatch BOOLEAN DEFAULT FALSE,
    was_blank_filled BOOLEAN DEFAULT FALSE,

    -- Multi-Copy Quantity & Per-Copy Physical Details
    quantity INTEGER NOT NULL DEFAULT 1,
    received_qty INTEGER,
    copy_details JSONB,

    -- Checking Workflow Status & Audit Trail
    status TEXT DEFAULT 'Pending', -- 'Pending' | 'Checked - OK' | 'Checked - Corrected' | 'Hold / Issue'
    remarks TEXT,
    checked_by TEXT,
    checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Safe migrations if table already exists
ALTER TABLE public.others_checking_list ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.others_checking_list ADD COLUMN IF NOT EXISTS received_qty INTEGER;
ALTER TABLE public.others_checking_list ADD COLUMN IF NOT EXISTS copy_details JSONB;

-- Indexes for fast 8,000+ row lot filtering and barcode scanning
CREATE INDEX IF NOT EXISTS idx_others_chk_type_proj_lot ON public.others_checking_list (item_type, project, lotno);
CREATE INDEX IF NOT EXISTS idx_others_chk_type_isbn ON public.others_checking_list (item_type, isbn);
CREATE INDEX IF NOT EXISTS idx_others_chk_issn ON public.others_checking_list (issn);
CREATE INDEX IF NOT EXISTS idx_others_chk_status ON public.others_checking_list (status);
CREATE INDEX IF NOT EXISTS idx_others_chk_checked_by ON public.others_checking_list (checked_by);

-- Enable Row Level Security (RLS)
ALTER TABLE public.others_checking_list ENABLE ROW LEVEL SECURITY;

-- Public Access Policy (matches existing WMS tables)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'others_checking_list'
          AND policyname = 'Allow public full access on others_checking_list'
    ) THEN
        CREATE POLICY "Allow public full access on others_checking_list"
        ON public.others_checking_list
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;
END $$;

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
