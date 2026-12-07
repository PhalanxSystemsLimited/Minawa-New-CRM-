-- 0032 (7 Dec 2026): owners.tenant (jsonb {name, phone, on}): when `on`, the owner's WhatsApp messages go to the tenant.
-- bill_from repeats 0030 in case it was never run: both columns are now saved with every owner.
alter table owners add column if not exists tenant jsonb;
alter table owners add column if not exists bill_from date;
notify pgrst, 'reload schema';
