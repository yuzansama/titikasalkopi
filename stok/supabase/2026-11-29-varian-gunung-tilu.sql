-- 29 Nov 2026 — jalankan SEKALI di SQL editor Supabase (project stok-titikasalkopi).
-- Aman diulang. Halaman /q untuk kodenya ada di web/src/data/qr.ts.

insert into public.varian (kode, jenis, ukuran, harga, batas_min, urutan)
values ('gunung-tilu-pack1', 'GUNUNG TILU', '200 gr', 150000, 5, 260)
on conflict (kode) do nothing;

-- Cek cepat:
-- select kode, jenis, ukuran, harga, aktif from public.varian where kode = 'gunung-tilu-pack1';
