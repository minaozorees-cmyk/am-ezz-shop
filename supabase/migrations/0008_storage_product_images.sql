-- =====================================================================
-- المرحلة 1 / ملف 8: مكان رفع صور الأصناف (Supabase Storage)
-- الـ bucket:  product-images  (قراءة عامة حتى يعمل التطبيق أوفلاين بالكاش)
-- المسار:      <org_id>/<product_id>.<webp|jpg|png>
-- الرفع/التعديل/الحذف: المالك فقط وفي مجلد مؤسسته فقط
-- المسار يُحفظ في products.image_path (يعدّله المالك من التطبيق)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 1048576,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- يرجع org_id من أول جزء في المسار، أو null لو ليس uuid صالحاً
create function public.storage_path_org(p_name text) returns uuid
language sql immutable as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;
grant execute on function public.storage_path_org(text) to authenticated;

-- أعضاء المؤسسة يقرؤون (القراءة العامة تعمل أصلاً عبر الرابط)
create policy product_images_select on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and public.can_access_org(public.storage_path_org(name)));

create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_owner(public.storage_path_org(name)));

create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_owner(public.storage_path_org(name)))
  with check (bucket_id = 'product-images' and public.is_owner(public.storage_path_org(name)));

create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_owner(public.storage_path_org(name)));
