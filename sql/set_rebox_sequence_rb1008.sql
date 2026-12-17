-- ====================================================================
-- ISHESHABLES WMS — SET REBOX SEQUENCE TO CONTINUE AT RB-1008
-- File: sql/set_rebox_sequence_rb1008.sql
--
-- Background:
-- Your highest existing carton is RB-1007.
-- Running this script sets the automatic sequencer in box_status
-- so that the very NEXT carton assigned in Reboxing will be RB-1008!
-- ====================================================================

-- 1. Remove previous sequence counter rows
DELETE FROM public.box_status 
WHERE project = '__SYSTEM__' 
  AND lotno IN ('__REBOX_SEQUENCE__', '__JOURNAL_REBOX_SEQUENCE__');

-- 2. Insert RB-1007 as the last completed box (so next +1 = RB-1008)
INSERT INTO public.box_status (project, lotno, boxno, status, updated_at)
VALUES 
  ('__SYSTEM__', '__REBOX_SEQUENCE__', 'RB-1007', 'ACTIVE_SEQUENCE', now()),
  ('__SYSTEM__', '__JOURNAL_REBOX_SEQUENCE__', 'RB-1007', 'ACTIVE_SEQUENCE', now());

-- Verify the sequence is active:
SELECT project, lotno, boxno, status, updated_at 
FROM public.box_status 
WHERE project = '__SYSTEM__';
