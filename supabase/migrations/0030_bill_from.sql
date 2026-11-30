-- 0030 (30 Nov 2026): owners.bill_from: billing turned on for a flat that wasn't billed (a director's flat, or one with
-- nothing on the 2026 sheet); no period before this day is billed.
alter table owners add column if not exists bill_from date;
notify pgrst, 'reload schema';
