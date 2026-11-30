import type { StaticImageData } from "next/image";

/**
 * Kopi yang SEGERA HADIR: sudah diumumkan, belum dijual.
 *
 * Sengaja terpisah dari katalog. Katalog harus sama persis dengan lembar
 * Product owner dan setiap produknya wajib punya harga (FR-49); kopi di sini
 * belum punya keduanya. Begitu dijual, kopinya pindah ke katalog dan halaman
 * /segera-hadir/<slug> dialihkan ke /produk/<slug>.
 *
 * ATURAN ISI (docs/riset-solok.md milik owner, 23 Nov 2026):
 * - Yang boleh tampil hanya fakta KAWASAN berstatus terverifikasi, ditandai
 *   sebagai fakta kawasan, dengan sumbernya.
 * - Data LOT (asal persis, proses, ketinggian kebun, varietas, catatan rasa)
 *   tidak ditulis sampai owner mengisinya dari pemasok atau cupping. Rentang
 *   ketinggian kawasan bukan ketinggian lot kita.
 * - Nama Indikasi Geografis, logonya, dan nama "Solok Radjo" tidak dipakai:
 *   itu perlindungan hukum dan merek pihak lain.
 */
export type FaktaKawasan = { label: string; isi: string };

export type SegeraHadir = {
  slug: string;
  name: string;
  /** Wilayah seperti tertulis di kemasan. */
  wilayah: string;
  ringkas: string;
  image: { src: StaticImageData; alt: string };
  judulKawasan: string;
  faktaKawasan: FaktaKawasan[];
  sumber: { label: string; url: string }[];
};

/**
 * Kosong sejak 30 Nov 2026: Solok Honey & Wash, satu-satunya yang punya
 * halaman sendiri, kini dijual sebagai `/produk/solok-honey-wash`.
 * `/segera-hadir/solok` tetap ada sebagai halaman pengalihan supaya tautan
 * lama tidak 404 (src/app/segera-hadir/solok/page.tsx).
 */
export const segeraHadir: SegeraHadir[] = [];

/**
 * Kopi baru lain yang segera hadir (owner, 26 Nov 2026). Hanya nama dan
 * wilayah dari owner: belum ada halaman sendiri, gambar, atau fakta kawasan.
 * Begitu dijual, pindahkan ke katalog.
 *
 * 30 Nov 2026: Yellow Bourbon, Manglayang Honey, dan Blueberry Infused (juga
 * Gunung Tilu, yang tidak pernah tercantum di sini) pindah ke katalog.
 */
export const segeraHadirLainnya: { name: string; wilayah: string }[] = [
  { name: "Gn. Tiom", wilayah: "Papua" },
  { name: "Peneli", wilayah: "Papua" },
  { name: "Kersamanah Anaerob", wilayah: "Jawa Barat" },
];

const indeks = new Map(segeraHadir.map((k) => [k.slug, k]));

export function findSegeraHadir(slug: string): SegeraHadir | undefined {
  return indeks.get(slug);
}
