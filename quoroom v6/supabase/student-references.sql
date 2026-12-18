-- Let students see and open Reference material and Past questions as well as Slides.
-- Also past questions. Safe to run more than once.
drop policy if exists "students read slides, admins read all" on public.materials;
create policy "students read slides, admins read all" on public.materials for select to authenticated
  using (kind in ('Slides', 'Reference material', 'Past questions') or public.is_admin());
drop policy if exists "read material topics" on public.material_topics;
create policy "read material topics" on public.material_topics for select to authenticated
  using (public.is_admin() or exists (select 1 from public.materials m where m.id = material_id and m.kind in ('Slides', 'Reference material', 'Past questions')));
drop policy if exists "students open slides" on storage.objects;
create policy "students open slides" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and (public.is_admin() or exists (
    select 1 from public.materials m where m.storage_path = storage.objects.name and m.kind in ('Slides', 'Reference material', 'Past questions'))));
