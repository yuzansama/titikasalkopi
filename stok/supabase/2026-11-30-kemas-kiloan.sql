-- 30 Nov 2026 — jalankan SEKALI di SQL editor Supabase (project stok-titikasalkopi), setelah
-- 2026-11-30-stok-kiloan.sql. Aman diulang. Setelahnya jalankan supabase/test_rls.sql.

begin;

-- Kiloan dikemas jadi bungkus (owner, 30 Nov 2026): gram keluar dari stok
-- kiloan (jumlah x ukuran varian) dan bungkusnya masuk stok, satu transaksi.
create or replace function public.kemas_kiloan(p_beans text, p_kode text, p_jumlah integer, p_catatan text, p_tanggal date)
returns integer
language plpgsql security definer set search_path = public
as $$
declare v public.varian%rowtype; per_bungkus integer; gram integer; ket text;
begin
  if public.peran_saya() is distinct from 'owner' then
    raise exception 'Hanya owner yang bisa mencatat pengemasan' using errcode = '42501';
  end if;
  select * into v from public.varian where kode = p_kode and aktif;
  if not found then raise exception 'Varian % tidak ada atau tidak aktif', p_kode; end if;
  per_bungkus := nullif(regexp_replace(v.ukuran, '[^0-9]', '', 'g'), '')::integer;
  if per_bungkus is null or p_jumlah is null or p_jumlah < 1 then
    raise exception 'Ukuran varian atau jumlah bungkus tidak valid';
  end if;
  gram := per_bungkus * p_jumlah;
  ket := left(concat_ws(' · ', format('dikemas %s × %s %s', p_jumlah, v.jenis, v.ukuran), nullif(trim(p_catatan), '')), 200);
  insert into public.stok_kg (tanggal, beans, jenis, gram, catatan)
  values (coalesce(p_tanggal, current_date), p_beans, 'keluar', gram, ket);
  insert into public.barang_masuk (kode_varian, jumlah, catatan, oleh)
  values (p_kode, p_jumlah, left(format('dikemas dari kiloan %s', p_beans), 200), auth.uid());
  return gram;
end
$$;

revoke execute on function public.kemas_kiloan(text, text, integer, text, date) from public, anon;
grant execute on function public.kemas_kiloan(text, text, integer, text, date) to authenticated;

commit;
