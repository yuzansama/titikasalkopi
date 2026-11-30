import Link from "next/link";
import { Container } from "@/components/ui/container";
import { buttonClass } from "@/components/ui/styles";
import { pindahMetadata } from "@/lib/seo";

/* ADR-01 */
export const dynamic = "error";

/**
 * Tujuan pengalihan. Ditulis sebagai teks, bukan dicari dari katalog: halaman
 * ini hanya penunjuk jalan, dan slug produk dijanjikan permanen (FR-09).
 */
const TUJUAN = "/produk/solok-honey-wash";
const NAMA = "Solok Honey & Wash";

export const metadata = pindahMetadata({
  name: NAMA,
  from: "/segera-hadir/solok",
  to: TUJUAN,
});

/**
 * `/segera-hadir/solok` — DIALIHKAN sejak 30 Nov 2026.
 *
 * Solok Honey & Wash sudah dijual dan pindah ke `/produk/solok-honey-wash`.
 * Situs ini ekspor statis (GitHub Pages), jadi tidak ada pengalihan HTTP 301.
 * Penggantinya, supaya tautan yang sudah dibagikan atau disimpan tidak 404:
 * - `<meta http-equiv="refresh">` langsung membawa pengunjung ke halaman produk
 *   (React 19 mengangkat `<meta>` ini ke `<head>`);
 * - kanonis menunjuk ke halaman produk dan halaman ini `noindex`, jadi mesin
 *   pencari memindahkan nilainya ke sana;
 * - tautan biasa yang terlihat, untuk peramban yang mematikan refresh.
 * Halaman ini tidak masuk sitemap.
 */
export default function SolokDialihkanPage() {
  // basePath tidak ditambahkan otomatis pada atribut meta (lihat
  // `placeholderImagePath` di catalog.ts untuk masalah yang sama). Garis miring
  // penutup mengikuti bentuk kanonis di src/lib/site.ts.
  const url = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${TUJUAN}/`;
  return (
    <>
      <meta httpEquiv="refresh" content={`0; url=${url}`} />
      <Container width="prose" className="py-16 sm:py-24">
        <h1 className="font-display text-3xl font-semibold text-primary sm:text-4xl">
          {NAMA} sudah tersedia
        </h1>
        <p className="mt-3 text-olive">
          Halaman ini sudah pindah. Anda akan dibawa ke halaman produknya.
        </p>
        <div className="mt-8">
          <Link href={TUJUAN} className={buttonClass("primary", "lg")}>
            Buka halaman {NAMA}
          </Link>
        </div>
      </Container>
    </>
  );
}
