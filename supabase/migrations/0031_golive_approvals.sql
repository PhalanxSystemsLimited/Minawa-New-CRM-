-- 0031 (30 Nov 2026): approvals for starting to bill a building set up in the CRM ('golive').
do $$ begin
  alter table approvals drop constraint if exists approvals_kind_check;
  alter table approvals add constraint approvals_kind_check check (kind in ('discount','generator','plan','rate','adjust','rates','rules','fine','announce','possession','instalments','due','posdate','reverse','discontinue','leave','elecfine','apttype','golive'));
end $$;
