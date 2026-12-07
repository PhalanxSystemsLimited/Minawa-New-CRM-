-- 0033 (7 Dec 2026): owners.due_from: a customer's own schedule. Due dates follow every plan period (1, 3, 6 or 12 months)
-- from this date instead of from the possession date. Saved with every owner, so it must exist before the update goes live.
alter table owners add column if not exists due_from date;
notify pgrst, 'reload schema';
