-- 15 Des 2026 — jalankan SEKALI di SQL editor Supabase (project stok-titikasalkopi). Aman diulang.
-- Peach Infused dan Guava Infused: Rp170.000 / 200 gr, sama dengan Blueberry Infused (owner, 15 Des 2026).
insert into public.varian (kode, jenis, ukuran, harga, batas_min, urutan) values
  ('peach-infused-pack1', 'PEACH INFUSED', '200 gr', 170000, 5, 270),
  ('guava-infused-pack1', 'GUAVA INFUSED', '200 gr', 170000, 5, 280)
on conflict (kode) do nothing;

-- Cek cepat:
-- select kode, jenis, ukuran, harga, aktif from public.varian where kode like '%-infused-pack1';
