-- =====================================================================
-- المرحلة 1 / ملف 5: Triggers (updated_at + سجل التدقيق)
-- =====================================================================

-- updated_at تلقائي لكل جدول فيه هذا العمود
do $$
declare t record;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'updated_at'
      and tb.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger trg_%1$s_updated before update on public.%1$I
         for each row execute function public.set_updated_at()', t.table_name);
  end loop;
end $$;

-- سجل تدقيق عام: يُسجّل التعديل والحذف (وليس الإضافة) مع حذف pin_hash من النسخ
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  j_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'pin_hash' end;
  j_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) - 'pin_hash' end;
  j     jsonb := coalesce(j_new, j_old);
  v_org uuid  := coalesce(nullif(j->>'org_id', '')::uuid,
                          case when tg_table_name = 'organizations' then nullif(j->>'id', '')::uuid end);
begin
  if v_org is not null then
    insert into public.audit_log(org_id, actor_id, action, table_name, record_id, before, after)
    values (v_org, auth.uid(), tg_op, tg_table_name, j->>'id', j_old, j_new);
  end if;
  return null;
end $$;

create trigger trg_products_audit         after update or delete on public.products
  for each row execute function public.audit_row();
create trigger trg_variants_audit         after update or delete on public.product_variants
  for each row execute function public.audit_row();
create trigger trg_branch_prices_audit    after update or delete on public.branch_prices
  for each row execute function public.audit_row();
create trigger trg_product_costs_audit    after update or delete on public.product_costs
  for each row execute function public.audit_row();
create trigger trg_recipes_audit          after update or delete on public.recipes
  for each row execute function public.audit_row();
create trigger trg_ingredients_audit      after update or delete on public.ingredients
  for each row execute function public.audit_row();
create trigger trg_memberships_audit      after update or delete on public.memberships
  for each row execute function public.audit_row();
create trigger trg_branches_audit         after update or delete on public.branches
  for each row execute function public.audit_row();
create trigger trg_expenses_audit         after update or delete on public.expenses
  for each row execute function public.audit_row();
create trigger trg_organizations_audit    after update on public.organizations
  for each row execute function public.audit_row();
