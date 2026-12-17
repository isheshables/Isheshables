-- ====================================================================
-- INSERT JOURNALS FOR BOX 4 AND BOX 5
-- Target Table: public.journal_packing_list
-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard)
-- ====================================================================

-- 1. Insert for Box 4 (Plant and Soil)
INSERT INTO public.journal_packing_list (
    lotno,
    boxno,
    isbn,
    title,
    publisher,
    publication_year,
    volume,
    issues,
    parts,
    order_num,
    issn,
    project,
    inventory_status,
    status,
    remarks,
    created_at,
    updated_at
) VALUES (
    'Lot-159J',
    '4/211',
    '4677653118',
    'Plant and Soil',
    'Springer Nature Journals',
    '2018',
    '431',
    '1-2',
    '1',
    'Jag Journals Order 2',
    '0032-079X',
    'Journal Jaguar',
    'Pending',
    'Pending',
    '[JOURNAL_META:{"order":"Jag Journals Order 2","issn":"0032-079X","publisher":"Springer Nature Journals","year":"2018","volume":"431","issues":"1-2","parts":"1","remarks_ph":"Unique"}] Order: Jag Journals Order 2 | ISSN: 0032-079X | Pub: Springer Nature Journals | Year: 2018 | Vol: 431 | Issue: 1-2 | Parts: 1 | Unique',
    NOW(),
    NOW()
);

-- 2. Insert for Box 5 (BioMetals)
INSERT INTO public.journal_packing_list (
    lotno,
    boxno,
    isbn,
    title,
    publisher,
    publication_year,
    volume,
    issues,
    parts,
    order_num,
    issn,
    project,
    inventory_status,
    status,
    remarks,
    created_at,
    updated_at
) VALUES (
    'Lot-159J',
    '5/211',
    '5289765065',
    'BioMetals',
    'Springer Nature Journals',
    '2022',
    '35',
    '4',
    '1',
    'Jag Journals Order 2',
    '0966-0844',
    'Journal Jaguar',
    'Pending',
    'Pending',
    '[JOURNAL_META:{"order":"Jag Journals Order 2","issn":"0966-0844","publisher":"Springer Nature Journals","year":"2022","volume":"35","issues":"4","parts":"1","remarks_ph":"Unique"}] Order: Jag Journals Order 2 | ISSN: 0966-0844 | Pub: Springer Nature Journals | Year: 2022 | Vol: 35 | Issue: 4 | Parts: 1 | Unique',
    NOW(),
    NOW()
);
