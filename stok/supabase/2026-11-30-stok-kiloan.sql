-- 30 Nov 2026 — jalankan SEKALI di SQL editor Supabase (project stok-titikasalkopi).
-- Aman diulang. Setelahnya jalankan supabase/test_rls.sql (selalu di-ROLLBACK).

begin;

-- Stok kiloan (owner, 30 Nov 2026): biji per beans dalam gram, di luar
-- hitungan bungkus. Opname = angka hasil hitung (mutlak); masuk/keluar =
-- perubahan sesudahnya. Rumusnya stokKiloan() di src/lib.js.
create table if not exists public.stok_kg (
  id         bigint generated always as identity primary key,
  tanggal    date not null default current_date,
  beans      text not null check (char_length(beans) between 1 and 60),
  jenis      text not null check (jenis in ('opname', 'masuk', 'keluar')),
  gram       integer not null check (gram between 0 and 1000000 and (jenis = 'opname' or gram > 0)),
  catatan    text check (catatan is null or char_length(catatan) <= 200),
  oleh       uuid references auth.users (id) on delete set null default auth.uid(),
  dibuat_at  timestamptz not null default now()
);

alter table public.stok_kg enable row level security;
drop policy if exists stok_kg_owner on public.stok_kg;
create policy stok_kg_owner on public.stok_kg for all to authenticated
  using (public.peran_saya() = 'owner') with check (public.peran_saya() = 'owner');

-- Kopi kiloan yang dijual (mis. ke pemodal dengan harga modal): stok keluar
-- dan uangnya tercatat dalam satu transaksi. Hanya owner.
create or replace function public.jual_kiloan(p_beans text, p_gram integer, p_uang integer, p_catatan text, p_tanggal date)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare pid bigint;
begin
  if public.peran_saya() is distinct from 'owner' then
    raise exception 'Hanya owner yang bisa mencatat penjualan kiloan' using errcode = '42501';
  end if;
  insert into public.penjualan (uang_diterima, oleh, catatan) values (p_uang, auth.uid(), p_catatan) returning id into pid;
  insert into public.stok_kg (tanggal, beans, jenis, gram, catatan)
  values (coalesce(p_tanggal, current_date), p_beans, 'keluar', p_gram, p_catatan);
  return pid;
end
$$;

revoke execute on function public.jual_kiloan(text, integer, integer, text, date) from public, anon;
grant execute on function public.jual_kiloan(text, integer, integer, text, date) to authenticated;

commit;

-- Cek cepat:
-- select * from public.stok_kg order by tanggal, id;
