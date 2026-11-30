import Link from "next/link";
import { Container } from "@/components/ui/container";
import { CARD, FOCUS_RING } from "@/components/ui/styles";
import {
  bundleSaving,
  bundleVariant,
  categoryLabel,
  defaultVariant,
  houseblendComposition,
  houseblendSizeGroups,
  packSaving,
  productHref,
  relatedProducts,
} from "@/data/catalog";
import type { Product } from "@/data/types";
import { formatIDR, formatNumber } from "@/lib/format";
import { ViewEvent } from "@/features/analytics/view-event";
import { AskAboutProductButton } from "@/features/whatsapp/ask-about-product-button";
import { ShopeeLink } from "@/features/contact/shopee-link";
import { PurchasePanel } from "./purchase-panel";
import type { RatioRow } from "./ratio-table";
import { ProductMedia } from "./product-media";
import { RelatedProducts } from "./related-products";
import type { VariantOption } from "./variant-option";

/**
 * Halaman detail produk (FR-07, FR-09, FR-10, FR-11, FR-12, FR-16, FR-25, FR-38).
 * Server Component: hanya `PurchasePanel`, `AskAboutProductButton`,
 * `ShopeeLink`, dan `ViewEvent` yang ikut ke bundel klien (ADR-10).
 *
 * FR-07 ditegakkan secara struktural: daftar fakta di bawah hanya merender
 * medan yang BUKAN `null`. Tidak ada atribut origin yang dikarang, dan tidak
 * ada kalimat pemasaran yang menyiratkan atribut yang tidak ada di brand brief.
 *
 * D-12 memindahkan pil catatan rasa dan penghematan 3 pack keluar dari kartu
 * produk, sehingga halaman INI satu-satunya tempat keduanya masih tayang.
 * Jangan hapus salah satu pun saat memangkas kata: penghematan wajib tetap
 * menempel pada opsi variannya (syarat Business Analyst), dan angkanya wajib
 * datang dari `bundleSaving()` — tidak pernah diketik, tidak pernah dihitung
 * ulang di Client Component.
 */

function toVariantOption(variant: Product["variants"][number]): VariantOption {
  return {
    id: variant.id,
    label: variant.label,
    unit: variant.unit,
    unitPrice: variant.unitPrice,
    ...(variant.compareAtPrice !== undefined
      ? { compareAtPrice: variant.compareAtPrice }
      : {}),
    ...(variant.groupId !== undefined ? { groupId: variant.groupId } : {}),
    minQty: variant.minQty,
    step: variant.step,
  };
}

function toVariantOptions(product: Product): VariantOption[] {
  return product.variants.map(toVariantOption);
}

/**
 * Baris tabel rasio: satu rasio, dua ukuran kemasan.
 *
 * Penghematan memilih kemasan 1 kg dihitung DI SINI lewat `packSaving()`, sama
 * seperti penghematan bundel 3 pack lewat `bundleSaving()`. Tidak ada uang yang
 * dihitung ulang di Client Component.
 */
function toRatioRows(product: Product): RatioRow[] {
  return houseblendSizeGroups(product).map((group) => {
    const saving = packSaving(group);
    return {
      id: group.id,
      label: group.label,
      kg: toVariantOption(group.kg),
      halfKg: toVariantOption(group.halfKg),
      ...(saving > 0 ? { kgSavingLabel: `Hemat ${formatIDR(saving)}` } : {}),
    };
  });
}

function originFacts(product: Product): Array<{ label: string; value: string }> {
  const origin = product.origin;
  if (!origin) return [];
  const facts: Array<{ label: string; value: string }> = [];
  if (origin.place) facts.push({ label: "Lokasi", value: origin.place });
  // Wilayah null bila owner hanya menyebut provinsi; barisnya dilewati.
  if (origin.region) facts.push({ label: "Wilayah", value: origin.region });
  facts.push({ label: "Provinsi", value: origin.province });
  if (origin.process) facts.push({ label: "Proses", value: origin.process });
  if (origin.processedBy) {
    facts.push({ label: "Diproses oleh", value: origin.processedBy });
  }
  if (origin.altitudeMasl !== null) {
    facts.push({
      label: "Ketinggian",
      value: `${formatNumber(origin.altitudeMasl)} MASL`,
    });
  }
  if (origin.varietals && origin.varietals.length > 0) {
    facts.push({ label: "Varietal", value: origin.varietals.join(", ") });
  }
  return facts;
}

export function ProductDetail({ product }: { product: Product }) {
  const variants = toVariantOptions(product);
  const facts = originFacts(product);
  const saving = bundleSaving(product);
  const bundle = bundleVariant(product);
  const cheapest = defaultVariant(product);
  /* BR-10 di titik keputusan: penghematan menempel pada opsi 3 pack itu
     sendiri, bukan hanya pada paragraf di atas. Angkanya tetap dari
     `bundleSaving()` — tidak ada uang yang dihitung ulang di FE. */
  const variantNotes =
    bundle && saving !== null
      ? { [bundle.id]: `Hemat ${formatIDR(saving)}` }
      : undefined;
  const related = relatedProducts(product);
  const isHouseblend = product.category === "houseblend";
  const composition = isHouseblend && product.line
    ? houseblendComposition(product.line)
    : null;

  return (
    <Container className="py-8 sm:py-12">
      <ViewEvent
        kind="item"
        productId={product.slug}
        itemCategory={categoryLabel(product)}
        itemVariant={cheapest.label}
      />

      <nav aria-label="Remah roti" className="text-sm text-olive">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <li>
            <Link href="/" className={`rounded-sm hover:text-rust ${FOCUS_RING}`}>
              Beranda
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link
              href="/katalog"
              className={`rounded-sm hover:text-rust ${FOCUS_RING}`}
            >
              Katalog
            </Link>
          </li>
          {isHouseblend ? (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link
                  href="/houseblend"
                  className={`rounded-sm hover:text-rust ${FOCUS_RING}`}
                >
                  Houseblend
                </Link>
              </li>
            </>
          ) : null}
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-primary">
            {product.name}
          </li>
        </ol>
      </nav>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div>
          <ProductMedia
            product={product}
            sizes="(max-width: 1024px) 100vw, 352px"
            priority
          />
        </div>

        <div>
          <p className="font-heading text-sm font-semibold uppercase tracking-[0.2em] text-rust">
            {categoryLabel(product)}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-primary sm:text-4xl">
            {product.name}
          </h1>

          {product.tastingNotes && product.tastingNotes.length > 0 ? (
            <>
              <h2 className="sr-only">Catatan rasa</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {product.tastingNotes.map((note) => (
                  <li
                    key={note}
                    className="rounded-full border border-gold px-3 py-1 text-sm text-coffee"
                  >
                    {note}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <p className="mt-5 max-w-prose text-primary">{product.description}</p>

          {composition ? (
            <p className="mt-4 max-w-prose text-olive">
              <span className="font-medium text-primary">Komposisi: </span>
              {composition}
            </p>
          ) : null}

          {facts.length > 0 ? (
            <section className="mt-6" aria-labelledby="asal-biji">
              <h2
                id="asal-biji"
                className="font-heading text-sm font-semibold uppercase tracking-wide text-primary"
              >
                Asal dan proses
              </h2>
              <dl className={`mt-3 divide-y divide-primary/10 ${CARD} px-4`}>
                {facts.map((fact) => (
                  <div key={fact.label} className="flex gap-4 py-2.5">
                    <dt className="w-32 shrink-0 text-sm text-olive">
                      {fact.label}
                    </dt>
                    <dd className="text-[0.95rem] text-primary">{fact.value}</dd>
                  </div>
                ))}
              </dl>
              {/* D-12 — kalimat "Hanya keterangan yang kami ketahui yang
                  ditampilkan…" dihapus: ia mengumumkan kebijakan editorial
                  kepada pembeli yang tidak menanyakannya. Aturannya sendiri
                  tidak ikut hilang — FR-07 ditegakkan `originFacts()` di atas,
                  yang memang hanya merender medan non-null. */}
            </section>
          ) : null}

          {saving !== null ? (
            /* D-12 — dipendekkan, tidak dihapus. Isi satu paket sudah dijelaskan
               `qtyHint()` di panel pesan tepat di bawah, jadi mengulangnya di
               sini hanya menambah kata. Angkanya tetap `bundleSaving()`. */
            <p className="mt-6 rounded-md bg-coffee px-4 py-3 text-[0.95rem] text-cream">
              Paket 3 pack hemat {formatIDR(saving)} dibanding tiga pack satuan.
            </p>
          ) : null}

          <section className="mt-8" aria-labelledby="pesan-produk">
            <h2
              id="pesan-produk"
              className="font-display text-xl font-semibold text-primary"
            >
              Pesan {product.name}
            </h2>
            {/* FR-14 — status dari sheet owner, dinyatakan sekali dan di tempat
                keputusan. Menaruhnya hanya di kartu katalog berarti pembeli yang
                membuka tautan langsung tidak pernah melihatnya. */}
            {product.status === "out-of-stock" ? (
              <p className="mt-2 rounded-md bg-rust/10 px-3 py-2 text-sm text-coffee">
                Stok {product.name} sedang kosong.
              </p>
            ) : null}
            <div className="mt-4">
              <PurchasePanel
                slug={product.slug}
                productName={product.name}
                variants={variants}
                ratioRows={
                  isHouseblend && product.variants.length > 2
                    ? toRatioRows(product)
                    : undefined
                }
                variantNotes={variantNotes}
                soldOut={product.status === "out-of-stock"}
              />
            </div>

            {/* D-13 menyatakan kalimat ini hidup di /kontak DAN di panel pesan
                halaman produk. Bagian keduanya ternyata tidak pernah ada:
                sampai footer dipendekkan, satu-satunya alasan halaman produk
                memuatnya adalah footer yang mengulanginya di setiap rute. Ini
                yang menepatinya, di titik pembeli benar-benar menekan tombol. */}
            <p className="mt-3 text-sm text-olive">
              Pembayaran tidak dilakukan di website ini.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <AskAboutProductButton
                productId={product.slug}
                productName={product.name}
                categoryLabel={categoryLabel(product)}
                variantLabel={cheapest.label}
                unit={cheapest.unit}
                unitPrice={cheapest.unitPrice}
                path={productHref(product)}
              />
              <ShopeeLink productId={product.slug} className="w-full sm:w-auto" />
            </div>
          </section>
        </div>
      </div>

      {/* D-12 — `lead` dilepas: judul seksinya sudah menyatakan isi grid, dan
          kalimat pengantarnya mengulang apa yang terlihat di kartu. Prop-nya
          tetap opsional di `RelatedProducts`, jadi tidak ada yang perlu diubah
          di sana. */}
      <RelatedProducts
        id="produk-lain"
        title={
          isHouseblend
            ? "Lini houseblend lainnya"
            : related.some((other) => other.category === "houseblend")
              ? "Kopi lainnya"
              : "Origin lainnya"
        }
        products={related}
      />
    </Container>
  );
}
