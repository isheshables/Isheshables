-- ====================================================================
-- ISHESHABLES WMS — COMPLETE MASTER DATABASE SCHEMA
-- File: sql/isheshables_master_schema.sql
-- 
-- Instructions:
-- 1. Create a new project at https://supabase.com/dashboard
-- 2. Open the SQL Editor tab in your new Supabase project
-- 3. Paste this entire script and click "RUN"
-- 4. In js/supabase.js, replace SUPABASE_URL and SUPABASE_KEY with your new project's credentials.
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. USERS & ACCESS CONTROL TABLE
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id BIGSERIAL PRIMARY KEY,
    fullname TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'Pending',
    active BOOLEAN DEFAULT false,
    avatar TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_username ON public.users (username);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users (role);
CREATE INDEX IF NOT EXISTS idx_users_active ON public.users (active);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'users' AND policyname = 'Allow public full access on users'
    ) THEN
        CREATE POLICY "Allow public full access on users" 
        ON public.users FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- Default Administrator account (Change password immediately after login)
INSERT INTO public.users (fullname, username, password, role, active)
VALUES ('System Administrator', 'admin', 'admin123', 'Admin', true)
ON CONFLICT (username) DO NOTHING;

-- --------------------------------------------------------------------
-- 2. BOOK INVENTORY RECEIVING (packing_list)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.packing_list (
    id BIGSERIAL PRIMARY KEY,
    isbn TEXT NOT NULL,
    barcode TEXT,
    title TEXT NOT NULL,
    physical_title TEXT,
    physical_author TEXT,
    project TEXT NOT NULL,
    lotno TEXT NOT NULL,
    boxno TEXT NOT NULL,
    status TEXT DEFAULT 'Pending',
    inventory_status TEXT DEFAULT 'Pending',
    endorsement_status TEXT,
    issue_type TEXT,
    issue_reason TEXT,
    inventory_user TEXT,
    inventory_date TIMESTAMPTZ,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ,
    remarks TEXT,
    quantity_part INT DEFAULT 1,
    parts TEXT DEFAULT '0',
    session_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_packing_list_project_lot_box ON public.packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_packing_list_isbn ON public.packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_packing_list_status ON public.packing_list (inventory_status);
CREATE INDEX IF NOT EXISTS idx_packing_list_inv_user ON public.packing_list (inventory_user);

ALTER TABLE public.packing_list ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'packing_list' AND policyname = 'Allow public full access on packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on packing_list" 
        ON public.packing_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 3. JOURNAL INVENTORY RECEIVING (journal_packing_list)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journal_packing_list (
    id BIGSERIAL PRIMARY KEY,
    lotno TEXT NOT NULL,
    order_num TEXT,
    boxno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    issn TEXT,
    title TEXT NOT NULL,
    physical_title TEXT,
    physical_author TEXT,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT DEFAULT '0',
    quantity_part INT DEFAULT 1,
    project TEXT NOT NULL,
    inventory_status TEXT DEFAULT 'Pending',
    inventory_image_verification_path TEXT,
    remarks TEXT,
    status TEXT DEFAULT 'Pending',
    issue_type TEXT,
    issue_reason TEXT,
    inventory_user TEXT,
    inventory_date TIMESTAMPTZ,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ,
    session_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journal_pl_project_lot_box ON public.journal_packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_pl_isbn ON public.journal_packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_pl_issn ON public.journal_packing_list (issn);
CREATE INDEX IF NOT EXISTS idx_journal_pl_status ON public.journal_packing_list (inventory_status);
CREATE INDEX IF NOT EXISTS idx_journal_pl_inv_user ON public.journal_packing_list (inventory_user);

ALTER TABLE public.journal_packing_list ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'journal_packing_list' AND policyname = 'Allow public full access on journal_packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_packing_list" 
        ON public.journal_packing_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 4. BOOK REBOXING (rebox_packing_list)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rebox_packing_list (
    id BIGSERIAL PRIMARY KEY,
    isbn TEXT NOT NULL,
    barcode TEXT,
    title TEXT NOT NULL,
    physical_title TEXT,
    physical_author TEXT,
    project TEXT NOT NULL,
    lotno TEXT NOT NULL,
    boxno TEXT,
    status TEXT DEFAULT 'Pending',
    issue_type TEXT,
    issue_reason TEXT,
    remarks TEXT,
    quantity_part INT DEFAULT 1,
    parts TEXT DEFAULT '0',
    session_id TEXT,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rebox_pl_project_lot_box ON public.rebox_packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_rebox_pl_isbn ON public.rebox_packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_rebox_pl_status ON public.rebox_packing_list (status);
CREATE INDEX IF NOT EXISTS idx_rebox_pl_scanned_by ON public.rebox_packing_list (scanned_by);

ALTER TABLE public.rebox_packing_list ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'rebox_packing_list' AND policyname = 'Allow public full access on rebox_packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on rebox_packing_list" 
        ON public.rebox_packing_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 5. JOURNAL REBOXING (journal_rebox_packing_list)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journal_rebox_packing_list (
    id BIGSERIAL PRIMARY KEY,
    lotno TEXT NOT NULL,
    order_num TEXT,
    boxno TEXT,
    isbn TEXT NOT NULL,
    issn TEXT,
    title TEXT NOT NULL,
    physical_title TEXT,
    physical_author TEXT,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT DEFAULT '0',
    quantity_part INT DEFAULT 1,
    project TEXT NOT NULL,
    status TEXT DEFAULT 'Pending',
    issue_type TEXT,
    issue_reason TEXT,
    remarks TEXT,
    session_id TEXT,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journal_rebox_project_lot_box ON public.journal_rebox_packing_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_isbn ON public.journal_rebox_packing_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_status ON public.journal_rebox_packing_list (status);
CREATE INDEX IF NOT EXISTS idx_journal_rebox_scanned_by ON public.journal_rebox_packing_list (scanned_by);

ALTER TABLE public.journal_rebox_packing_list ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'journal_rebox_packing_list' AND policyname = 'Allow public full access on journal_rebox_packing_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_rebox_packing_list" 
        ON public.journal_rebox_packing_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 6. ITEM TRACKING & AUDIT LOGS (tracking)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tracking (
    id BIGSERIAL PRIMARY KEY,
    barcode TEXT,
    isbn TEXT,
    title TEXT,
    status TEXT,
    project TEXT,
    lotno TEXT,
    boxno TEXT,
    action TEXT,
    user_name TEXT,
    scanned_by TEXT,
    scanned_at TIMESTAMPTZ DEFAULT now(),
    timestamp TIMESTAMPTZ DEFAULT now(),
    remarks TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tracking_barcode ON public.tracking (barcode);
CREATE INDEX IF NOT EXISTS idx_tracking_isbn ON public.tracking (isbn);
CREATE INDEX IF NOT EXISTS idx_tracking_project_lot ON public.tracking (project, lotno);
CREATE INDEX IF NOT EXISTS idx_tracking_user ON public.tracking (user_name);
CREATE INDEX IF NOT EXISTS idx_tracking_timestamp ON public.tracking (timestamp);

ALTER TABLE public.tracking ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'tracking' AND policyname = 'Allow public full access on tracking'
    ) THEN
        CREATE POLICY "Allow public full access on tracking" 
        ON public.tracking FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 7. SEARCH AUDIT LOGS (search_logs)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.search_logs (
    id BIGSERIAL PRIMARY KEY,
    barcode TEXT,
    user_name TEXT,
    found BOOLEAN DEFAULT false,
    searched_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_search_logs_barcode ON public.search_logs (barcode);
CREATE INDEX IF NOT EXISTS idx_search_logs_user ON public.search_logs (user_name);

ALTER TABLE public.search_logs ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'search_logs' AND policyname = 'Allow public full access on search_logs'
    ) THEN
        CREATE POLICY "Allow public full access on search_logs" 
        ON public.search_logs FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 8. CARTON & INVENTORY PROGRESS TRACKER (box_status)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.box_status (
    id BIGSERIAL PRIMARY KEY,
    project TEXT NOT NULL,
    lotno TEXT NOT NULL,
    boxno TEXT NOT NULL,
    status TEXT DEFAULT 'Ongoing',
    expected INT DEFAULT 0,
    scanned INT DEFAULT 0,
    remaining INT DEFAULT 0,
    completed_at TIMESTAMPTZ,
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

-- --------------------------------------------------------------------
-- 9. WAREHOUSE CHAT & MESSAGING (chat_messages)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id BIGSERIAL PRIMARY KEY,
    user_name TEXT NOT NULL,
    user_role TEXT DEFAULT 'Staff',
    user_avatar TEXT,
    message TEXT NOT NULL,
    reply_to JSONB,
    reactions JSONB DEFAULT '{}'::jsonb,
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

-- --------------------------------------------------------------------
-- 10. OTHERS BOOK & JOURNAL CHECKING (others_checking_list)
-- --------------------------------------------------------------------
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
    orig_order_num TEXT,
    orig_issn TEXT,
    orig_title TEXT,
    corrected_order_num TEXT,
    corrected_issn TEXT,
    corrected_title TEXT,
    order_mismatch BOOLEAN DEFAULT FALSE,
    issn_mismatch BOOLEAN DEFAULT FALSE,
    title_mismatch BOOLEAN DEFAULT FALSE,
    was_blank_filled BOOLEAN DEFAULT FALSE,
    status TEXT DEFAULT 'Pending',
    remarks TEXT,
    checked_by TEXT,
    checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_others_chk_type_proj_lot ON public.others_checking_list (item_type, project, lotno);
CREATE INDEX IF NOT EXISTS idx_others_chk_type_isbn ON public.others_checking_list (item_type, isbn);
CREATE INDEX IF NOT EXISTS idx_others_chk_issn ON public.others_checking_list (issn);
CREATE INDEX IF NOT EXISTS idx_others_chk_status ON public.others_checking_list (status);
CREATE INDEX IF NOT EXISTS idx_others_chk_checked_by ON public.others_checking_list (checked_by);

ALTER TABLE public.others_checking_list ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'others_checking_list'
          AND policyname = 'Allow public full access on others_checking_list'
    ) THEN
        CREATE POLICY "Allow public full access on others_checking_list"
        ON public.others_checking_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- --------------------------------------------------------------------
-- 11. JOURNAL QA CHECKING (journal_qa_list)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journal_qa_list (
    id BIGSERIAL PRIMARY KEY,
    project TEXT,
    lotno TEXT NOT NULL,
    boxno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    counts TEXT NOT NULL,
    order_num TEXT NOT NULL,
    issn TEXT NOT NULL,
    title TEXT NOT NULL,
    publisher TEXT NOT NULL,
    publication_year TEXT NOT NULL,
    volume TEXT NOT NULL,
    issues TEXT NOT NULL,
    parts TEXT NOT NULL,
    inventory_status_ph TEXT NOT NULL,
    s3_path_image TEXT NOT NULL,
    front_cover_image TEXT,
    back_cover_image TEXT,
    title_page_image TEXT,
    spine_image TEXT,
    edition_notice_image TEXT,
    box_a_image TEXT,
    box_b_image TEXT,
    qa_status TEXT NOT NULL DEFAULT 'For QA',
    qa_remarks TEXT,
    qa_by TEXT,
    qa_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journal_qa_lot_box ON public.journal_qa_list (lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_qa_isbn ON public.journal_qa_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_qa_status ON public.journal_qa_list (qa_status);
CREATE INDEX IF NOT EXISTS idx_journal_qa_by ON public.journal_qa_list (qa_by);

ALTER TABLE public.journal_qa_list ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'journal_qa_list'
          AND policyname = 'Allow public full access on journal_qa_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_qa_list"
        ON public.journal_qa_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;
