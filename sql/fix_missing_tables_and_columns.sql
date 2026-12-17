-- ====================================================================
-- ISHESHABLES WMS — QUICK FIX FOR MISSING TABLES & CSV COLUMNS
-- File: sql/fix_missing_tables_and_columns.sql
--
-- Instructions:
-- 1. Open your Supabase Dashboard: https://supabase.com/dashboard
-- 2. Select your project: jkvstpuvdsqhnxlpvcfn
-- 3. Click "SQL Editor" in the left navigation sidebar
-- 4. Click "+ New query"
-- 5. Paste this ENTIRE script and click "RUN" (green button)
-- ====================================================================

-- ====================================================================
-- 1. FIX CSV IMPORT FOR rebox_packing_list
-- Adds the missing columns so your 32,718 rows CSV can be imported immediately!
-- ====================================================================
ALTER TABLE IF EXISTS public.rebox_packing_list 
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_author TEXT,
    ADD COLUMN IF NOT EXISTS issue_type TEXT,
    ADD COLUMN IF NOT EXISTS issue_reason TEXT,
    ADD COLUMN IF NOT EXISTS session_id TEXT,
    ADD COLUMN IF NOT EXISTS parts TEXT DEFAULT '0',
    ADD COLUMN IF NOT EXISTS quantity_part INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS scanned_by TEXT,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS remarks TEXT;

-- ====================================================================
-- 2. PREVENT CSV IMPORT ISSUES FOR journal_rebox_packing_list
-- ====================================================================
ALTER TABLE IF EXISTS public.journal_rebox_packing_list 
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_author TEXT,
    ADD COLUMN IF NOT EXISTS issue_type TEXT,
    ADD COLUMN IF NOT EXISTS issue_reason TEXT,
    ADD COLUMN IF NOT EXISTS session_id TEXT,
    ADD COLUMN IF NOT EXISTS parts TEXT DEFAULT '0',
    ADD COLUMN IF NOT EXISTS quantity_part INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS scanned_by TEXT,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS remarks TEXT;

-- ====================================================================
-- 3. PREVENT CSV IMPORT ISSUES FOR packing_list & journal_packing_list
-- ====================================================================
ALTER TABLE IF EXISTS public.packing_list 
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_author TEXT,
    ADD COLUMN IF NOT EXISTS issue_type TEXT,
    ADD COLUMN IF NOT EXISTS issue_reason TEXT,
    ADD COLUMN IF NOT EXISTS session_id TEXT,
    ADD COLUMN IF NOT EXISTS endorsement_status TEXT,
    ADD COLUMN IF NOT EXISTS parts TEXT DEFAULT '0',
    ADD COLUMN IF NOT EXISTS quantity_part INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS inventory_user TEXT,
    ADD COLUMN IF NOT EXISTS inventory_date TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scanned_by TEXT,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.journal_packing_list 
    ADD COLUMN IF NOT EXISTS physical_title TEXT,
    ADD COLUMN IF NOT EXISTS physical_author TEXT,
    ADD COLUMN IF NOT EXISTS issue_type TEXT,
    ADD COLUMN IF NOT EXISTS issue_reason TEXT,
    ADD COLUMN IF NOT EXISTS session_id TEXT,
    ADD COLUMN IF NOT EXISTS parts TEXT DEFAULT '0',
    ADD COLUMN IF NOT EXISTS quantity_part INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS inventory_user TEXT,
    ADD COLUMN IF NOT EXISTS inventory_date TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scanned_by TEXT,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;

-- ====================================================================
-- 4. CREATE MISSING box_status TABLE (Fixes 404 in Admin Dashboard)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.box_status (
    id BIGSERIAL PRIMARY KEY,
    project TEXT NOT NULL,
    lotno TEXT NOT NULL,
    boxno TEXT NOT NULL,
    status TEXT DEFAULT 'Ongoing',
    expected INT DEFAULT 0,
    scanned INT DEFAULT 0,
    remaining INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (project, lotno, boxno)
);

CREATE INDEX IF NOT EXISTS idx_box_status_proj_lot_box ON public.box_status (project, lotno, boxno);

ALTER TABLE public.box_status ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'box_status' AND policyname = 'Allow public full access on box_status'
    ) THEN
        CREATE POLICY "Allow public full access on box_status" 
        ON public.box_status FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- ====================================================================
-- 5. CREATE MISSING chat_messages TABLE (Fixes 404 in Team Chat)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id BIGSERIAL PRIMARY KEY,
    user_name TEXT NOT NULL,
    user_role TEXT DEFAULT 'Staff',
    user_avatar TEXT,
    message TEXT NOT NULL,
    reply_to JSONB,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at ON public.chat_messages (created_at DESC);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'chat_messages' AND policyname = 'Allow public full access on chat_messages'
    ) THEN
        CREATE POLICY "Allow public full access on chat_messages" 
        ON public.chat_messages FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- ====================================================================
-- 6. VERIFY ALL OTHER TABLES HAVE PUBLIC ACCESS POLICIES
-- ====================================================================
DO $$ 
BEGIN
    -- users table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'users') THEN
        ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'users' AND policyname = 'Allow public full access on users') THEN
            CREATE POLICY "Allow public full access on users" ON public.users FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- packing_list table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'packing_list') THEN
        ALTER TABLE public.packing_list ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'packing_list' AND policyname = 'Allow public full access on packing_list') THEN
            CREATE POLICY "Allow public full access on packing_list" ON public.packing_list FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- journal_packing_list table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'journal_packing_list') THEN
        ALTER TABLE public.journal_packing_list ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'journal_packing_list' AND policyname = 'Allow public full access on journal_packing_list') THEN
            CREATE POLICY "Allow public full access on journal_packing_list" ON public.journal_packing_list FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- rebox_packing_list table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'rebox_packing_list') THEN
        ALTER TABLE public.rebox_packing_list ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'rebox_packing_list' AND policyname = 'Allow public full access on rebox_packing_list') THEN
            CREATE POLICY "Allow public full access on rebox_packing_list" ON public.rebox_packing_list FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- journal_rebox_packing_list table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'journal_rebox_packing_list') THEN
        ALTER TABLE public.journal_rebox_packing_list ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'journal_rebox_packing_list' AND policyname = 'Allow public full access on journal_rebox_packing_list') THEN
            CREATE POLICY "Allow public full access on journal_rebox_packing_list" ON public.journal_rebox_packing_list FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- tracking table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'tracking') THEN
        ALTER TABLE public.tracking ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tracking' AND policyname = 'Allow public full access on tracking') THEN
            CREATE POLICY "Allow public full access on tracking" ON public.tracking FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;

    -- search_logs table
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'search_logs') THEN
        ALTER TABLE public.search_logs ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'search_logs' AND policyname = 'Allow public full access on search_logs') THEN
            CREATE POLICY "Allow public full access on search_logs" ON public.search_logs FOR ALL USING (true) WITH CHECK (true);
        END IF;
    END IF;
END $$;

-- ====================================================================
-- 7. ENABLE REALTIME REPLICATION FOR CHAT & LIVE STATUS UPDATES
-- ====================================================================
DO $$
BEGIN
    BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
    EXCEPTION 
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN NULL;
        WHEN others THEN NULL;
    END;

    BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.box_status;
    EXCEPTION 
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN NULL;
        WHEN others THEN NULL;
    END;
END $$;

-- ====================================================================
-- 8. SET AUTOMATIC REBOX SEQUENCER TO RB-1008
-- Highest existing carton is RB-1007; next generated carton will be RB-1008!
-- ====================================================================
DELETE FROM public.box_status 
WHERE project = '__SYSTEM__' 
  AND lotno IN ('__REBOX_SEQUENCE__', '__JOURNAL_REBOX_SEQUENCE__');

INSERT INTO public.box_status (project, lotno, boxno, status, updated_at)
VALUES 
  ('__SYSTEM__', '__REBOX_SEQUENCE__', 'RB-1007', 'ACTIVE_SEQUENCE', now()),
  ('__SYSTEM__', '__JOURNAL_REBOX_SEQUENCE__', 'RB-1007', 'ACTIVE_SEQUENCE', now());

-- Verify box_status sequence:
SELECT project, lotno, boxno, status, updated_at 
FROM public.box_status 
WHERE project = '__SYSTEM__';

-- ====================================================================
-- 9. DEDICATED JOURNAL HOLD DISCREPANCY COLUMNS (PHYSICAL / CORRECTED)
-- ====================================================================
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
    ADD COLUMN IF NOT EXISTS hold_reasons TEXT;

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
    ADD COLUMN IF NOT EXISTS hold_reasons TEXT;

-- ====================================================================
-- 10. ENSURE completed_at COLUMN IN public.box_status
-- ====================================================================
ALTER TABLE public.box_status 
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- ====================================================================
-- 11. ENSURE reactions COLUMN IN public.chat_messages (Facebook Reactions)
-- ====================================================================
ALTER TABLE IF EXISTS public.chat_messages 
    ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';


