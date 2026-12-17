-- ============================================================================
-- SHEESHABLES WMS — JOURNAL QA CHECKING TABLE SCHEMA
-- File: sql/create_journal_qa.sql
-- Purpose: Dedicated Journal Image QA station table (Columns A–V).
--          Columns A–N are required on Admin upload (matched by header name).
--          Columns O–U start blank and accept 'Y' or 'N' during QA.
--          QA STATUS auto-calculates:
--            • 'For QA'    (any of O–U blank)
--            • 'QA PASSED' (all 7 of O–U = 'Y')
--            • 'QA FAILED' (any of O–U = 'N')
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.journal_qa_list (
    id BIGSERIAL PRIMARY KEY,

    -- Required Manifest Columns (A–N + Project)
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

    -- QA Image Check Columns (O–U): blank on upload, 'Y' or 'N' on QA
    front_cover_image TEXT,
    back_cover_image TEXT,
    title_page_image TEXT,
    spine_image TEXT,
    edition_notice_image TEXT,
    box_a_image TEXT,
    box_b_image TEXT,

    -- Column V: Auto-calculated QA Status ('For QA' | 'QA PASSED' | 'QA FAILED')
    qa_status TEXT NOT NULL DEFAULT 'For QA',

    -- QA Audit Trail
    qa_remarks TEXT,
    qa_by TEXT,
    qa_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Safe migration if table was already created without project column
ALTER TABLE public.journal_qa_list ADD COLUMN IF NOT EXISTS project TEXT;

-- Fast indexes for queue filtering and ISBN lookup
CREATE INDEX IF NOT EXISTS idx_journal_qa_proj_lot_box ON public.journal_qa_list (project, lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_qa_lot_box ON public.journal_qa_list (lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_qa_isbn ON public.journal_qa_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_qa_status ON public.journal_qa_list (qa_status);
CREATE INDEX IF NOT EXISTS idx_journal_qa_by ON public.journal_qa_list (qa_by);

-- Enable Row Level Security (RLS)
ALTER TABLE public.journal_qa_list ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'journal_qa_list'
          AND policyname = 'Allow public full access on journal_qa_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_qa_list"
        ON public.journal_qa_list
        FOR ALL
        USING (true)
        WITH CHECK (true);
    END IF;
END $$;

-- Atomically reserve one in-progress ISBN per operator. The advisory lock
-- serializes claims made by the same operator; the row lock serializes claims
-- made by different operators for the same ISBN.
DROP FUNCTION IF EXISTS public.claim_journal_qa_record(bigint, text);

CREATE OR REPLACE FUNCTION public.claim_journal_qa_record(p_operator text, p_record_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    operator_name text := nullif(btrim(p_operator), '');
    isbn_key text;
    target public.journal_qa_list;
    existing_assignment public.journal_qa_list;
BEGIN
    IF operator_name IS NULL THEN
        RAISE EXCEPTION 'A signed-in operator name is required to claim an ISBN.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(lower(operator_name)));

    SELECT * INTO target
    FROM public.journal_qa_list
    WHERE id = p_record_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Journal QA record % was not found.', p_record_id;
    END IF;

    isbn_key := upper(regexp_replace(btrim(target.isbn), '[[:space:]-]', '', 'g'));
    PERFORM pg_advisory_xact_lock(hashtext('isbn:' || isbn_key));

    IF target.qa_status = 'Ongoing QA' AND lower(coalesce(target.qa_by, '')) = lower(operator_name) THEN
        RETURN to_jsonb(target);
    END IF;

    SELECT * INTO existing_assignment
    FROM public.journal_qa_list
    WHERE upper(regexp_replace(btrim(isbn), '[[:space:]-]', '', 'g')) = isbn_key
      AND qa_status = 'Ongoing QA'
      AND id <> p_record_id
    ORDER BY id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'ISBN % is already assigned to %.', target.isbn, coalesce(existing_assignment.qa_by, 'another operator');
    END IF;

    IF target.qa_status <> 'For QA' OR nullif(btrim(target.qa_by), '') IS NOT NULL THEN
        RAISE EXCEPTION 'This ISBN is already assigned to %.', coalesce(nullif(target.qa_by, ''), 'another operator');
    END IF;

    SELECT * INTO existing_assignment
    FROM public.journal_qa_list
    WHERE qa_status = 'Ongoing QA'
      AND lower(coalesce(qa_by, '')) = lower(operator_name)
      AND id <> p_record_id
    ORDER BY id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'You already have ISBN % assigned. Finish it or ask an admin to reset it before selecting another.', existing_assignment.isbn;
    END IF;

    UPDATE public.journal_qa_list
    SET qa_status = 'Ongoing QA',
        qa_by = operator_name,
        updated_at = now()
    WHERE id = p_record_id
    RETURNING * INTO target;

    RETURN to_jsonb(target);
END;
$$;

NOTIFY pgrst, 'reload schema';
