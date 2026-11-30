import { Container, SectionHeading } from "@/components/ui/container";
import { catalogGroups } from "@/data/catalog";
import { segeraHadir, segeraHadirLainnya } from "@/data/segera-hadir";
import { ViewEvent } from "@/features/analytics/view-event";
import { ProductGrid } from "@/features/catalog/product-grid";
import { SegeraHadirCard, SegeraHadirLainnya } from "@/features/catalog/segera-hadir-card";
import { breadcrumbJsonLd, katalogMetadata } from "@/lib/seo";

/* ADR-01 */
export const dynamic = "error";

export const metadata = katalogMetadata();

/** FR-01, FR-02, FR-03, FR-12, FR-44, FR-46. */
export default function KatalogPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: breadcrumbJsonLd([
            { name: "Beranda", path: "/" },
            { name: "Katalog", path: "/katalog" },
          ]),
        }}
      />
      <ViewEvent kind="list" listName="Katalog" />

      <Container className="py-10 sm:py-14">
        <h1 className="font-display text-3xl font-semibold text-primary sm:text-4xl">
          Katalog kopi
        </h1>
        <p className="mt-3 max-w-2xl text-olive">
          Harga resmi; ongkos kirim dikonfirmasi lewat WhatsApp.
        </p>

        {/* Blok tetap tampil walau tidak ada kartu berhalaman (sejak 30 Nov 2026
          Solok pindah ke katalog): daftar ringkas masih berisi kopi lain. */}
        {segeraHadir.length > 0 || segeraHadirLainnya.length > 0 ? (
          <div className="mt-8 max-w-2xl space-y-3">
            {segeraHadir.map((kopi) => (
              <SegeraHadirCard key={kopi.slug} kopi={kopi} />
            ))}
            <SegeraHadirLainnya />
          </div>
        ) : null}

        {catalogGroups.map((group, index) => (
          <section key={group.id} className="mt-12" aria-labelledby={group.id}>
            <SectionHeading
              id={group.id}
              eyebrow={group.subtitle}
              title={group.title}
            />
            <div className="mt-6">
              <ProductGrid
                products={group.products}
                priorityCount={index === 0 ? 2 : 0}
              />
            </div>
          </section>
        ))}

      </Container>
    </>
  );
}
