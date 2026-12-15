/**
 * Pemeriksaan HTML hasil build — SEO teknis, aksesibilitas struktural,
 * dan BR-02 pada keluaran yang benar-benar tayang (QA).
 *
 * Jalankan SETELAH build, dari folder `web/`:
 *
 *   npm run build && node scripts/check-build-output.mjs
 *   STATIC_EXPORT=1 BASE_PATH=/titikasalkopi next build && node scripts/check-build-output.mjs out
 *
 * Argumen pertama opsional: folder yang diperiksa. Bila kosong, skrip memakai
 * `.next/server/app` (target Vercel) lalu `out` (target ekspor statis).
 * Bila keduanya tidak ada, skrip berhenti dengan pesan DILEWATI dan kode 0 —
 * supaya `check-all.mjs` tetap bisa dijalankan tanpa build lebih dulu.
 *
 * Kenapa berkas ini ada. 64 pemeriksaan yang sudah ada menguji modul murni:
 * keranjang, pesan WhatsApp, jam balas. Tidak satu pun menyentuh HTML yang
 * benar-benar dikirim ke pengunjung dan ke Google. Seluruh kriteria SEO pada
 * BRD Bagian 12 — judul unik, kanonis, noindex keranjang, JSON-LD sah, isi
 * sitemap — karena itu hanya diverifikasi manual dan tidak punya gerbang.
 *
 * Tidak ada dependensi baru (ADR-14): pencocokan dilakukan dengan regex atas
 * teks HTML, bukan dengan parser DOM.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { check, loadTs, summary } from "./_ts-load.mjs";

/* ------------------------------------------------------------------ */
/* Menemukan folder build                                              */
/* ------------------------------------------------------------------ */

/**
 * Asal situs yang diharapkan.
 *
 * Sebelumnya dikunci ke "https://titikasalkopi.id". Begitu host pindah ke
 * GitHub Pages, empat pemeriksaan jatuh padahal keluarannya justru benar —
 * tesnya yang basi, bukan situsnya. Sekarang nilainya diambil dari env yang
 * sama dengan yang dipakai build, sehingga pindah host cukup mengubah satu
 * tempat dan tes ikut benar dengan sendirinya.
 */
const SITE_ORIGIN =
  process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "https://yuzansama.github.io";
const SITE_BASE_PATH = process.env.BASE_PATH ?? process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const SITE_URL = `${SITE_ORIGIN}${SITE_BASE_PATH}`;

const CANDIDATES = process.argv[2]
  ? [process.argv[2]]
  : [join(".next", "server", "app"), "out"];

const buildDir = CANDIDATES.find((dir) => existsSync(dir));

if (!buildDir) {
  console.log("Pemeriksaan HTML hasil build\n");
  console.log("  DILEWATI  Folder build tidak ditemukan.");
  console.log("            Jalankan `npm run build` lebih dulu, lalu ulangi.");
  process.exit(0);
}

console.log(`Pemeriksaan HTML hasil build — folder: ${buildDir}\n`);

/* ------------------------------------------------------------------ */
/* Memuat berkas                                                       */
/* ------------------------------------------------------------------ */

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".html")) out.push(full);
  }
  return out;
}

/** Ubah path berkas menjadi rute logis, mis. "produk/abmisibil". */
function routeOf(file) {
  return relative(buildDir, file)
    .split(sep)
    .join("/")
    .replace(/\/index\.html$/, "")
    .replace(/\.html$/, "")
    .replace(/^index$/, "");
}

const files = walk(buildDir).sort();
const pages = new Map(); // rute -> { file, html }
for (const file of files) {
  const route = routeOf(file);
  // `_global-error` adalah halaman cadangan internal Next, bukan rute situs;
  // ia tidak melewati `layout.tsx` sehingga tidak punya lang, header, maupun
  // footer. Mengujinya berarti menguji kerangka kerja, bukan produk.
  if (route === "_global-error") continue;
  // `out/404.html` dan `out/404/index.html` adalah berkas yang sama.
  if (!pages.has(route)) pages.set(route, { file, html: readFileSync(file, "utf8") });
}

/* Katalog dan format dimuat di sini, bukan di tengah berkas, karena
   pemeriksaan harga di bawah menurunkan angkanya dari katalog alih-alih
   menuliskannya sebagai teks. */
const catalogModule = await loadTs("src/data/catalog.ts");
const { formatIDR } = await loadTs("src/lib/format.ts");

/** Rute publik Fase 1a — yang wajib ada dan wajib terindeks. */
const PUBLIC_ROUTES = [
  "",
  "katalog",
  "houseblend",
  "houseblend/bold",
  "houseblend/bright",
  "houseblend/full-robusta",
  "cerita-kami",
  "kontak",
  "produk/oelbiteno",
  "produk/abmisibil",
  "produk/sabin",
  "produk/pyramid",
  "produk/palimping",
  "produk/kerinci",
  "produk/pondok-baru",
  "produk/sindoro",
  // Lima single origin baru, dijual sejak 30 Nov 2026.
  "produk/gunung-tilu",
  "produk/manglayang-honey",
  "produk/yellow-bourbon",
  "produk/solok-honey-wash",
  "produk/blueberry-infused",
  // Dijual sejak 15 Des 2026.
  "produk/peach-infused",
  "produk/guava-infused",
  // `segera-hadir/solok` BUKAN rute publik lagi sejak 30 Nov 2026: ia halaman
  // pengalihan ber-noindex ke produk/solok-honey-wash (lihat REDIRECT_ROUTES).
];

/**
 * Halaman lama yang dialihkan karena isinya pindah. Wajib tetap dibangun
 * (tautan lama tidak boleh 404), tetapi noindex, berkanonis ke TUJUAN, dan
 * tidak masuk sitemap.
 */
const REDIRECT_ROUTES = {
  "segera-hadir/solok": "produk/solok-honey-wash",
};

/** Teks seperti yang tertulis di HTML: React meng-escape `&`, `<`, `>`, `"`. */
const asHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CART_ROUTE = "keranjang";

/**
 * `/lacak` (FR-51). Bukan rute publik: ia `noindex` dengan alasan yang sama
 * seperti keranjang — halaman formulir kosong tidak punya nilai pencarian.
 */
const TRACK_ROUTE = "lacak";

const attr = (html, re) => {
  const match = html.match(re);
  return match ? match[1] : null;
};
const titleOf = (html) => attr(html, /<title>([^<]*)<\/title>/);
const canonicalOf = (html) =>
  attr(html, /<link rel="canonical" href="([^"]*)"/);
const robotsOf = (html) => attr(html, /<meta name="robots" content="([^"]*)"/);

/* ------------------------------------------------------------------ */
/* 1. Kelengkapan rute                                                 */
/* ------------------------------------------------------------------ */

check(`FR-01/FR-09: ${PUBLIC_ROUTES.length} rute publik hadir di hasil build`, () => {
  const missing = PUBLIC_ROUTES.filter((route) => !pages.has(route));
  assert.deepEqual(missing, [], `rute hilang: ${missing.join(", ")}`);
});

check("FR-17: rute /keranjang hadir di hasil build", () => {
  assert.ok(pages.has(CART_ROUTE), "halaman keranjang tidak dibangun");
});

/* ------------------------------------------------------------------ */
/* 2. FR-44 — judul unik per rute                                      */
/* ------------------------------------------------------------------ */

check("FR-44: setiap rute publik punya <title> yang tidak kosong", () => {
  for (const route of PUBLIC_ROUTES) {
    const title = titleOf(pages.get(route).html);
    assert.ok(title && title.trim().length > 0, `judul kosong pada /${route}`);
  }
});

check("FR-44: judul UNIK — tidak ada dua rute berjudul sama", () => {
  const seen = new Map();
  for (const route of [...PUBLIC_ROUTES, CART_ROUTE]) {
    const title = titleOf(pages.get(route).html);
    assert.ok(
      !seen.has(title),
      `judul ganda "${title}" pada /${route} dan /${seen.get(title)}`,
    );
    seen.set(title, route);
  }
});

check("FR-44: deskripsi meta ada, unik, dan tidak kosong", () => {
  const seen = new Map();
  for (const route of PUBLIC_ROUTES) {
    const desc = attr(
      pages.get(route).html,
      /<meta name="description" content="([^"]*)"/,
    );
    assert.ok(desc && desc.length > 20, `deskripsi kurang pada /${route}`);
    assert.ok(!seen.has(desc), `deskripsi ganda pada /${route}`);
    seen.set(desc, route);
  }
});

check("FR-44: judul halaman produk menyebut daerah asal", () => {
  const expectations = {
    "produk/oelbiteno": "Kupang",
    "produk/abmisibil": "Papua",
    "produk/sabin": "Papua",
    "produk/pyramid": "Papua",
    "produk/palimping": "Garut",
    "produk/kerinci": "Kerinci",
    "produk/pondok-baru": "Aceh",
    "produk/sindoro": "Jawa Tengah",
    "produk/gunung-tilu": "Jawa Barat",
    "produk/manglayang-honey": "Jawa Barat",
    "produk/yellow-bourbon": "Jawa Barat",
    "produk/solok-honey-wash": "Sumatera Barat",
    "produk/blueberry-infused": "Jawa Tengah",
    "produk/peach-infused": "Jawa Tengah",
    "produk/guava-infused": "Jawa Tengah",
  };
  for (const [route, needle] of Object.entries(expectations)) {
    const title = titleOf(pages.get(route).html);
    assert.ok(title.includes(needle), `judul /${route} tidak menyebut ${needle}`);
  }
});

/* ------------------------------------------------------------------ */
/* 3. FR-45 — kanonis dan noindex                                      */
/* ------------------------------------------------------------------ */

check(`FR-45: setiap rute punya URL kanonis absolut ke ${SITE_URL}`, () => {
  for (const route of [...PUBLIC_ROUTES, CART_ROUTE]) {
    const canonical = canonicalOf(pages.get(route).html);
    assert.ok(canonical, `kanonis hilang pada /${route}`);
    assert.ok(
      canonical.startsWith(SITE_URL),
      `kanonis /${route} tidak absolut: ${canonical}`,
    );
  }
});

check("FR-45: kanonis menunjuk rutenya sendiri, bukan rute lain", () => {
  for (const route of PUBLIC_ROUTES) {
    const canonical = canonicalOf(pages.get(route).html).replace(/\/$/, "");
    assert.equal(
      canonical,
      `${SITE_URL}${route ? `/${route}` : ""}`,
      `kanonis salah pada /${route}`,
    );
  }
});

check("Bagian 3.2: /keranjang dan /lacak membawa noindex", () => {
  for (const route of [CART_ROUTE, TRACK_ROUTE]) {
    const robots = robotsOf(pages.get(route).html);
    assert.ok(robots, `meta robots tidak ada pada /${route}`);
    assert.ok(
      robots.includes("noindex"),
      `meta robots /${route} = "${robots}" (harus memuat noindex)`,
    );
  }
});

check("FR-45: tidak ada rute publik yang ikut ter-noindex", () => {
  for (const route of PUBLIC_ROUTES) {
    const robots = robotsOf(pages.get(route).html);
    assert.ok(
      !robots || !robots.includes("noindex"),
      `/${route} ter-noindex: "${robots}"`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 4. FR-46 — Open Graph dan Twitter Card                              */
/* ------------------------------------------------------------------ */

check("FR-46: setiap rute publik punya og:title, og:description, dan twitter:card", () => {
  for (const route of PUBLIC_ROUTES) {
    const html = pages.get(route).html;
    assert.ok(/property="og:title"/.test(html), `og:title hilang /${route}`);
    assert.ok(
      /property="og:description"/.test(html),
      `og:description hilang /${route}`,
    );
    assert.ok(
      /name="twitter:card" content="summary_large_image"/.test(html),
      `twitter:card hilang /${route}`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 5. FR-49 — JSON-LD                                                  */
/* ------------------------------------------------------------------ */

function jsonLdOf(html) {
  const blocks = [
    ...html.matchAll(
      /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
    ),
  ];
  return blocks.map(([, raw]) => raw);
}

check("FR-49: seluruh blok JSON-LD terurai sebagai JSON yang sah", () => {
  for (const [route, page] of pages) {
    for (const raw of jsonLdOf(page.html)) {
      assert.doesNotThrow(
        () => JSON.parse(raw),
        `JSON-LD rusak pada /${route}`,
      );
    }
  }
});

check("FR-49: beranda memuat Organization dengan jam balas 08:00–21:00", () => {
  const blocks = jsonLdOf(pages.get("").html).map((raw) => JSON.parse(raw));
  const org = blocks.find((block) => block["@type"] === "Organization");
  assert.ok(org, "Organization tidak ditemukan di beranda");
  const hours = org.contactPoint?.hoursAvailable;
  assert.equal(hours?.opens, "08:00");
  assert.equal(hours?.closes, "21:00");
  assert.equal(hours?.dayOfWeek?.length, 7, "jam balas harus berlaku 7 hari");
});

check("FR-49: setiap halaman produk memuat Product + Offer + BreadcrumbList", () => {
  const productRoutes = PUBLIC_ROUTES.filter(
    (route) => route.startsWith("produk/") || route.startsWith("houseblend/"),
  );
  // 15 single origin (sejak 15 Des 2026) + 3 lini houseblend.
  assert.equal(productRoutes.length, 18);
  for (const route of productRoutes) {
    const blocks = jsonLdOf(pages.get(route).html).map((raw) => JSON.parse(raw));
    const product = blocks.find((block) => block["@type"] === "Product");
    assert.ok(product, `Product hilang pada /${route}`);
    assert.ok(
      Array.isArray(product.offers) && product.offers.length > 0,
      `Offer hilang pada /${route}`,
    );
    for (const offer of product.offers) {
      assert.equal(offer["@type"], "Offer");
      assert.equal(offer.priceCurrency, "IDR");
      assert.ok(
        Number.isInteger(offer.price) && offer.price > 0,
        `harga Offer bukan bilangan bulat rupiah pada /${route}`,
      );
    }
    assert.ok(
      blocks.some((block) => block["@type"] === "BreadcrumbList"),
      `BreadcrumbList hilang pada /${route}`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 6. BR-01/BR-02 — harga pada HTML yang tayang                        */
/* ------------------------------------------------------------------ */

check("BR-02: tidak ada 'Rp' diikuti spasi di SELURUH HTML hasil build", () => {
  const offenders = [];
  for (const [route, page] of pages) {
    const hits = page.html.match(/Rp(?:[\s  ]|&nbsp;|&#160;|&#xa0;|%C2%A0)/gi);
    if (hits) offenders.push(`/${route} (${hits.length})`);
  }
  assert.deepEqual(offenders, [], `pelanggaran BR-02: ${offenders.join(", ")}`);
});

/* Harga di bawah ini TIDAK ditulis sebagai angka harfiah, dan itu disengaja.
   Berkas ini ikut berjalan pada alur penerbitan setelah sinkronisasi katalog
   meng-commit harga baru dari sheet owner; angka harfiah di sini berarti setiap
   perubahan harga yang sah membuat penerbitan gagal, dan janji "owner urus
   harga sendiri" memblokir dirinya sendiri.

   Yang diperiksa adalah PIPA RENDER-nya: setiap harga yang ada di katalog wajib
   benar-benar sampai ke HTML, dan tidak ada harga di HTML yang bukan berasal
   dari katalog. Itu bukan membandingkan data dengan dirinya sendiri — data ada
   di satu sisi, hasil build ada di sisi lain. */

check("BR-01: setiap harga kemasan houseblend yang dijual sampai ke HTML /houseblend", () => {
  const html = pages.get("houseblend").html;
  // Lini berstok kosong sengaja tidak dicantumkan di tabel harga /houseblend
  // (11 November 2026); harganya tetap tayang di halaman lininya sendiri.
  for (const product of catalogModule.houseblendProducts) {
    if (product.status !== "available") continue;
    for (const variant of product.variants) {
      const price = formatIDR(variant.unitPrice);
      assert.ok(
        html.includes(price),
        `${variant.id} berharga ${price} tetapi tidak tayang di /houseblend`,
      );
    }
  }
});

check("BR-09: setiap harga varian single origin sampai ke halaman produknya", () => {
  for (const product of catalogModule.singleOriginProducts) {
    const html = pages.get(`produk/${product.slug}`).html;
    for (const variant of product.variants) {
      const price = formatIDR(variant.unitPrice);
      assert.ok(
        html.includes(price),
        `${product.slug}/${variant.id} berharga ${price} tetapi tidak tayang`,
      );
    }
  }
});

check("FR-14: penanda stok kosong tayang, dan tombol pesan ikut menolak", () => {
  // Dijalankan atas keadaan katalog apa adanya. Bila SELURUH produk tersedia,
  // yang dibuktikan hanya bahwa halaman tidak mengarang penanda; begitu owner
  // menandai satu produk kosong di sheet, pemeriksaan ini langsung menuntut
  // penandanya benar-benar tayang.
  const soldOut = catalogModule.products.filter(
    (product) => product.status === "out-of-stock",
  );
  for (const product of soldOut) {
    const route = catalogModule.productHref(product).replace(/^\//, "");
    const html = pages.get(route).html;
    assert.ok(
      html.includes("Stok sedang kosong"),
      `${product.slug} kosong tetapi tombol pesannya masih menerima pesanan`,
    );
    assert.ok(
      pages.get("katalog").html.includes("Stok kosong"),
      `${product.slug} kosong tetapi tidak ditandai di halaman katalog`,
    );
  }
  for (const product of catalogModule.products) {
    if (product.status === "out-of-stock") continue;
    const route = catalogModule.productHref(product).replace(/^\//, "");
    assert.ok(
      !pages.get(route).html.includes("Stok sedang kosong"),
      `${product.slug} tersedia tetapi halamannya menyatakan kosong`,
    );
  }
});

check("Sindoro tidak menawarkan kemasan mini yang tidak dijual", () => {
  // Lembar "Product" tidak memberi Sindoro kemasan mini; menayangkannya berarti
  // menerima pesanan yang tidak bisa dipenuhi. Dicari id variannya, bukan teks
  // "100 gr": kartu produk terkait di kaki halaman memang menyebut kemasan mini
  // milik biji LAIN, dan itu benar.
  assert.ok(!pages.get("produk/sindoro").html.includes("sindoro-mini1"));
});

check("BR-10: penghematan bundling dihitung, bukan ditulis manual", () => {
  for (const product of catalogModule.singleOriginProducts) {
    const saving = catalogModule.bundleSaving(product);
    if (saving === null) continue; // sejak 26 Nov 2026 single origin tanpa paket 3 pack
    assert.ok(saving > 0, `${product.slug}: penghematan paket ${saving}`);
    assert.ok(
      pages.get(`produk/${product.slug}`).html.includes(formatIDR(saving)),
      `${product.slug}: penghematan ${formatIDR(saving)} tidak tayang`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 7. KD-01 — 3 pack satu origin                                       */
/* ------------------------------------------------------------------ */

check("KD-01/BR-11: tidak ada pemilih origin campur di antarmuka mana pun", () => {
  const banned = /origin campur|campur origin|pilih origin|mix ?origin|paket campur/i;
  for (const [route, page] of pages) {
    assert.ok(
      !banned.test(page.html),
      `/${route} memuat penanda pemilih origin campur`,
    );
  }
});

check("KD-01: halaman produk yang menjual 3 pack menyatakan isinya dari origin yang sama", () => {
  const withBundle = new Set(
    catalogModule.singleOriginProducts
      .filter((product) => catalogModule.bundleVariant(product))
      .map((product) => `produk/${product.slug}`),
  );
  for (const route of PUBLIC_ROUTES.filter((r) => withBundle.has(r))) {
    assert.ok(
      /origin yang sama/.test(pages.get(route).html),
      `/${route} tidak menyatakan 3 pack satu origin`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 8. KD-03 — janji jam balas di setiap halaman (footer)               */
/* ------------------------------------------------------------------ */

check("KD-03/BR-19: janji jam balas 08.00–21.00 WIB muncul di setiap rute", () => {
  for (const route of [...PUBLIC_ROUTES, CART_ROUTE, TRACK_ROUTE]) {
    assert.ok(
      pages.get(route).html.includes("08.00–21.00 WIB"),
      `janji jam balas hilang pada /${route}`,
    );
  }
});

check(
  "DEF-12/BR-19: /keranjang memuat janji jam balas di badan halaman, bukan " +
    "hanya di footer",
  () => {
    // Footer menyumbang tepat satu kemunculan pada setiap rute. Kalau
    // /keranjang tetap berhenti di satu, berarti blok checkout tidak
    // memuatnya di HTML hasil build — persis kondisi DEF-12, ketika janji itu
    // baru muncul setelah hydration DAN hanya ketika keranjang sudah berisi.
    const html = pages.get(CART_ROUTE).html;
    const hits = html.split("08.00–21.00 WIB").length - 1;
    assert.ok(
      hits >= 2,
      `janji jam balas hanya muncul ${hits}x pada /keranjang; footer sudah ` +
        `menyumbang satu, jadi badan halaman tidak memuatnya`,
    );
  },
);

check("BR-19: tidak ada janji balas lain di seluruh situs", () => {
  const banned = /balas 24 jam|balas cepat|24\/7|respon cepat/i;
  for (const [route, page] of pages) {
    assert.ok(!banned.test(page.html), `/${route} memuat janji balas lain`);
  }
});

/* ------------------------------------------------------------------ */
/* 9. NFR-07 — aksesibilitas struktural                                */
/* ------------------------------------------------------------------ */

check("NFR-07: tepat satu <h1> per halaman", () => {
  for (const [route, page] of pages) {
    const count = (page.html.match(/<h1[\s>]/g) || []).length;
    assert.equal(count, 1, `/${route} punya ${count} buah <h1>`);
  }
});

check("NFR-07: tingkat heading tidak melompat", () => {
  for (const [route, page] of pages) {
    const levels = [...page.html.matchAll(/<h([1-6])[\s>]/g)].map((m) =>
      Number(m[1]),
    );
    let previous = 0;
    for (const level of levels) {
      if (previous > 0) {
        assert.ok(
          level <= previous + 1,
          `/${route} melompat dari h${previous} ke h${level}`,
        );
      }
      previous = level;
    }
  }
});

check("NFR-07: setiap <img> punya atribut alt", () => {
  for (const [route, page] of pages) {
    for (const [tag] of page.html.matchAll(/<img\b[^>]*>/g)) {
      assert.ok(/\salt=/.test(tag), `/${route} punya <img> tanpa alt`);
    }
  }
});

check("NFR-07: ada landmark <main> dan tautan lewati ke konten", () => {
  for (const route of PUBLIC_ROUTES) {
    const html = pages.get(route).html;
    assert.ok(/<main[\s>]/.test(html), `/${route} tanpa <main>`);
    assert.ok(/Lewati ke konten/i.test(html), `/${route} tanpa skip link`);
  }
});

check("Bagian 12.1: html lang=\"id\"", () => {
  for (const [route, page] of pages) {
    assert.ok(/<html[^>]*lang="id"/.test(page.html), `/${route} tanpa lang=id`);
  }
});

/* ------------------------------------------------------------------ */
/* 10. Bagian 12.1 — pasangan warna terlarang                          */
/* ------------------------------------------------------------------ */

check("Bagian 12.1 aturan D-1: tidak ada bg-gold di HTML hasil build", () => {
  for (const [route, page] of pages) {
    assert.ok(
      !/\bbg-gold\b/.test(page.html),
      `/${route} memakai bg-gold (cream di gold = 3,88:1, GAGAL)`,
    );
  }
});

check("Bagian 12.1 C: pasangan hijau primary di atas rust (2,57:1) tidak dipakai", () => {
  for (const [route, page] of pages) {
    for (const [cls] of page.html.matchAll(/class(?:Name)?=\\?"([^"\\]*)/g)) {
      const hasRustBg = /\bbg-rust\b/.test(cls);
      const hasPrimaryText = /\btext-primary\b/.test(cls);
      assert.ok(
        !(hasRustBg && hasPrimaryText),
        `/${route} memakai text-primary di atas bg-rust: "${cls}"`,
      );
    }
  }
});

check("Bagian 12.1 C: text-primary/60 (4,20:1) tidak dipakai untuk teks", () => {
  for (const [route, page] of pages) {
    assert.ok(
      !/\btext-primary\/60\b/.test(page.html),
      `/${route} memakai text-primary/60`,
    );
  }
});

check("Bagian 12.1 D-4: tidak ada outline-none tanpa pengganti", () => {
  for (const [route, page] of pages) {
    assert.ok(
      !/\boutline-none\b/.test(page.html),
      `/${route} memakai outline-none`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* 11. FR-45 — sitemap dan robots                                      */
/* ------------------------------------------------------------------ */

function readSitemap() {
  for (const candidate of [
    join(buildDir, "sitemap.xml.body"),
    join(buildDir, "sitemap.xml"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return readFileSync(candidate, "utf8");
    }
  }
  return null;
}

function readRobots() {
  for (const candidate of [
    join(buildDir, "robots.txt.body"),
    join(buildDir, "robots.txt"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return readFileSync(candidate, "utf8");
    }
  }
  return null;
}

check("FR-45: sitemap.xml dibangun", () => {
  assert.ok(readSitemap(), "sitemap.xml tidak ditemukan di folder build");
});

check(`FR-45: sitemap memuat PERSIS ${PUBLIC_ROUTES.length} URL yang diharapkan`, () => {
  const xml = readSitemap();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
    m[1].replace(/\/$/, ""),
  );
  const expected = PUBLIC_ROUTES.map(
    (route) => `${SITE_URL}${route ? `/${route}` : ""}`,
  );
  assert.deepEqual([...locs].sort(), [...expected].sort());
});

check(
  "DEF-10/FR-45: kanonis dan <loc> sitemap sama persis, termasuk garis miring",
  () => {
    // Pemeriksaan di atas menormalkan garis miring penutup sebelum
    // membandingkan, sehingga ia tidak akan pernah melihat DEF-10: pada target
    // ekspor statis `trailingSlash` memberi kanonis akhiran "/" sementara
    // sitemap sempat menuliskannya tanpa. Selama GitHub Pages hanya pratinjau
    // yang ber-`Disallow: /` itu tidak berdampak; sejak Pages menjadi host
    // produksi, dua bentuk URL untuk satu halaman adalah sinyal duplikat ke
    // Google.
    //
    // Satu-satunya normalisasi yang diizinkan di sini adalah `new URL().href`,
    // dan itu bukan pelonggaran: "https://situs.id" dan "https://situs.id/"
    // adalah URL yang SAMA menurut RFC 3986 — path kosong pada root berarti
    // "/". Next memang menuliskan kanonis beranda tanpa garis miring pada
    // target Vercel sementara sitemap menuliskannya dengan. Di luar root,
    // garis miring penutup membuat URL benar-benar berbeda, dan perbandingan
    // ini tetap menangkapnya.
    const href = (u) => new URL(u).href;
    const locs = new Set(
      [...readSitemap().matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => href(m[1])),
    );
    const mismatched = PUBLIC_ROUTES.filter(
      (route) => !locs.has(href(canonicalOf(pages.get(route).html))),
    );
    assert.deepEqual(
      mismatched,
      [],
      `kanonis tidak ada persis di sitemap untuk: ${mismatched
        .map((route) => `/${route}`)
        .join(", ")}`,
    );
  },
);

check("FR-45: sitemap TIDAK memuat /keranjang maupun /lacak", () => {
  const xml = readSitemap();
  for (const route of [CART_ROUTE, TRACK_ROUTE]) {
    assert.ok(!xml.includes(`/${route}`), `/${route} tidak boleh ada di sitemap`);
  }
});

check("FR-45: robots.txt dibangun", () => {
  assert.ok(readRobots(), "robots.txt tidak ditemukan di folder build");
});

check(
  "FR-45: robots.txt cocok dengan lingkungan build (penjaga pratinjau)",
  () => {
    const robots = readRobots();
    // SITE_ENV, bukan VERCEL_ENV: host produksi adalah GitHub Pages, tempat
    // VERCEL_ENV tidak pernah ada. Penjaga yang bergantung padanya akan diam-
    // diam menyajikan `Disallow: /` di situs yang sudah tayang.
    const isProduction = process.env.SITE_ENV === "production";
    if (isProduction) {
      assert.ok(/Allow: \//.test(robots), "produksi harus mengizinkan indeks");
      assert.ok(
        /Disallow: \/keranjang/.test(robots),
        "produksi harus melarang /keranjang",
      );
      assert.ok(/Sitemap:/.test(robots), "produksi harus menyebut sitemap");
    } else {
      assert.ok(
        /Disallow: \/\s*$/m.test(robots),
        "build non-produksi harus Disallow: /",
      );
    }
  },
);

/* ------------------------------------------------------------------ */
/* 12. Target ekspor statis — seluruh aset wajib memakai basePath      */
/* ------------------------------------------------------------------ */

const basePath = (() => {
  const home = pages.get("")?.html ?? "";
  const match = home.match(/(?:href|src)="(\/[^"/]+)\/_next\/static\//);
  return match ? match[1] : "";
})();

check(
  `Ekspor statis: seluruh rujukan aset absolut memakai basePath${
    basePath ? ` "${basePath}"` : " (tidak aktif — dilewati)"
  }`,
  () => {
    if (!basePath) return; // target Vercel: basePath kosong, tidak ada yang diuji
    const offenders = new Set();
    for (const [route, page] of pages) {
      for (const [, url] of page.html.matchAll(
        /(?:src|href)="(\/[^"]*)"/g,
      )) {
        if (url.startsWith(`${basePath}/`) || url === basePath) continue;
        if (url.startsWith("//")) continue; // protocol-relative
        offenders.add(`${url} (mis. /${route})`);
      }
    }
    assert.deepEqual(
      [...offenders],
      [],
      `rujukan tanpa basePath: ${[...offenders].join(", ")}`,
    );
  },
);

/* ------------------------------------------------------------------ */
/* 13. NFR-12 — JSON-LD houseblend wajib jujur soal satuan             */
/* ------------------------------------------------------------------ */

check(
  "NFR-12/BR-01: setiap Offer houseblend menyebut ukuran kemasannya",
  () => {
    // Google menampilkan `price` apa adanya sebagai harga produk. Untuk
    // houseblend, `unitPrice` adalah harga satu kemasan 0,5 kg — bukan harga
    // katalog per kilogram — sementara `name` Offer hanya menyebut rasio tanpa
    // satuan. Hasilnya rich result mengiklankan Rp120.000 untuk BOLD 70:30 yang
    // harga resminya Rp215.000/kg. Lolos bila harga per kg dipakai, atau bila
    // satuan dinyatakan eksplisit lewat `referenceQuantity`/`unitText`.
    const blocks = jsonLdOf(pages.get("houseblend/bold").html).map((raw) =>
      JSON.parse(raw),
    );
    const product = blocks.find((block) => block["@type"] === "Product");
    // Sejak 11 November 2026 BOLD dijual dalam kemasan 100 gr, 200 gr, dan
    // 1 kg. Setiap Offer wajib menyebut ukurannya, karena ketiga harganya
    // sama-sama benar untuk produk yang sama.
    assert.ok(product.offers.length > 0, "Offer BOLD tidak ditemukan");
    for (const offer of product.offers) {
      const declaresUnit =
        offer.referenceQuantity !== undefined ||
        offer.eligibleQuantity !== undefined ||
        /\b(kg|gr)\b/i.test(offer.name ?? "");
      assert.ok(
        declaresUnit,
        `Offer BOLD "${offer.name}" berharga ${offer.price} tanpa menyebut ` +
          `ukuran kemasan. Houseblend punya beberapa ukuran berharga berbeda, ` +
          `jadi angka telanjang tidak pernah cukup (BR-01, NFR-12).`,
      );
    }
  },
);

/* ------------------------------------------------------------------ */
/* 14. BR-20/OQ-12 — alias pencarian "Gayo" sudah dikonfirmasi owner   */
/* ------------------------------------------------------------------ */

check(
  "BR-20/OQ-12: alias 'Gayo' tayang di beranda, katalog, dan halaman Pondok Baru",
  () => {
    // OQ-12 DITUTUP owner pada 7 September 2026: Bener Meriah memang berada di
    // dataran tinggi Gayo dan owner mengonfirmasi alias itu boleh tayang,
    // sehingga syarat konfirmasi tertulis pada BR-20 sudah terpenuhi. KPI G-06
    // menargetkan kata kunci ini, jadi hilangnya alias dari HASIL BUILD adalah
    // regresi — pemeriksaan ini adalah kebalikan dari versi sebelumnya, yang
    // justru melarang alias selama OQ-12 masih terbuka.
    const missing = [];
    for (const route of ["", "katalog", "produk/pondok-baru"]) {
      const page = pages.get(route);
      assert.ok(page, `rute /${route} tidak ada di hasil build`);
      if (!/gayo/i.test(page.html)) missing.push(`/${route}`);
    }
    assert.deepEqual(
      missing,
      [],
      `alias 'Gayo' hilang dari ${missing.join(", ")} padahal OQ-12 sudah ditutup owner (7 September 2026)`,
    );
  },
);

/* ------------------------------------------------------------------ */
/* 15. Silang dengan katalog: jumlah produk dan varian                 */
/* ------------------------------------------------------------------ */

const catalog = catalogModule;

check("BRD Bagian 12: katalog tayang berisi 18 produk dan 23 varian jual", () => {
  const products = catalog.allProducts ?? catalog.products;
  assert.ok(Array.isArray(products), "daftar produk tidak ditemukan di catalog");
  assert.equal(products.length, 18);
  const variantCount = products.reduce(
    (total, product) => total + product.variants.length,
    0,
  );
  // 15 biji single origin x 1 kemasan 200 gr = 15 (sejak 15 Des 2026; 26 Nov
  // 2026 8), ditambah BOLD dan BRIGHT x 3 ukuran = 6, ditambah Full Robusta x
  // 2 ukuran = 2.
  assert.equal(variantCount, 23);
});

check("BRD Bagian 12: halaman katalog menampilkan seluruh nama produk", () => {
  const html = pages.get("katalog").html;
  const products = catalog.allProducts ?? catalog.products;
  for (const product of products) {
    assert.ok(html.includes(asHtml(product.name)), `${product.name} tidak tayang`);
  }
});

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* 14c. Ikon tab                                                       */
/* ------------------------------------------------------------------ */

check("Ikon tab memakai logo brand, bukan bawaan Next, di setiap rute", () => {
  // Asalnya: logo dipotong dari assets/brand/WhatsApp Image 2026-09-07 at
  // 14.10.57.jpeg pada kotak (586, 12, 172, 138) — tanda saja, tanpa wordmark,
  // karena teks tidak terbaca pada 16 px. Latar disampel dari poster itu
  // sendiri, bukan ditebak.
  //
  // Gunung DIBUANG atas permintaan CEO 8 September 2026: ikon memakai biji dan
  // busurnya saja. Dilakukan dengan menyaring komponen terhubung — gunung
  // adalah komponen hijau terbesar — sehingga bentuk yang tersisa adalah
  // piksel asli artwork, tidak digambar ulang. Serpihan di bawah ambang 800 px
  // ikut dibuang; itu potongan gunung yang terputus dari badannya.
  //
  // Busur sempat ditebalkan supaya lebih terbaca kecil, lalu dibatalkan:
  // dilatasi menumbuhkan halo di tepi anti-aliasing sehingga busur terlihat
  // seperti rantai manik pada ukuran besar. Konsekuensi yang diterima: pada
  // 16 px busur melembut menjadi lengkung samar, dan yang memikul pengenalan
  // adalah bijinya.
  //
  // Kedua berkas memakai tanda yang SAMA, hanya beda resolusi — dua ukuran
  // tetap ada supaya peramban memilih sendiri yang terdekat.
  for (const [route, page] of pages) {
    if (route === "_not-found") continue;
    const icons = [
      ...page.html.matchAll(/<link rel="icon"[^>]*href="([^"]+)"[^>]*sizes="(\d+)x\d+"/g),
    ];
    assert.ok(icons.length > 0, `tautan ikon hilang pada /${route}`);
    for (const [, href] of icons) {
      assert.ok(
        href.includes("icon"),
        `ikon /${route} menunjuk "${href}", bukan berkas icon`,
      );
      if (SITE_BASE_PATH) {
        assert.ok(
          href.startsWith(SITE_BASE_PATH),
          `ikon /${route} tidak memakai basePath: ${href}`,
        );
      }
    }

    // Dua ukuran, dan peramban memilih sendiri yang terdekat. Tanpa yang kecil,
    // tab kembali memakai logo penuh yang busurnya melebur jadi halo di 16 px —
    // persis masalah yang icon1.png ada untuk menyelesaikannya.
    const sizes = icons.map(([, , size]) => Number(size)).sort((a, b) => a - b);
    assert.ok(
      sizes.some((size) => size <= 64),
      `/${route} tidak punya ikon kecil; ukuran yang ada: ${sizes.join(", ")}`,
    );
    assert.ok(
      sizes.some((size) => size >= 192),
      `/${route} tidak punya ikon besar; ukuran yang ada: ${sizes.join(", ")}`,
    );
  }
});

check("Tidak ada rute yang masih menunjuk favicon.ico bawaan", () => {
  const offenders = [...pages]
    .filter(([, page]) => /favicon\.ico/.test(page.html))
    .map(([route]) => `/${route}`);
  assert.deepEqual(offenders, [], `favicon.ico dirujuk pada: ${offenders.join(", ")}`);
});

/* 15. Kartu placeholder tidak boleh meminta maaf                      */
/* ------------------------------------------------------------------ */

check(
  "Kartu placeholder tidak memuat teks 'foto produk menyusul' (review CEO)",
  () => {
    // Lima produk masih memakai placeholder karena tidak ada artwork yang
    // jujur mewakilinya. Itu keadaan yang sah. Yang TIDAK sah adalah kartunya
    // mengumumkan ketiadaan itu kepada pembeli: di grid katalog, teks seperti
    // "foto produk menyusul" terbaca sebagai "toko ini belum siap" tepat di
    // halaman tempat orang memutuskan mengirim uang.
    //
    // Penjaga ini ada karena perbaikannya berupa penghapusan teks di sepuluh
    // berkas SVG — jenis perubahan yang paling gampang kembali tanpa sengaja
    // saat placeholder dibuat ulang.
    const offenders = [];

    const svgDir = join(buildDir, "produk");
    if (existsSync(svgDir)) {
      for (const name of readdirSync(svgDir)) {
        if (!name.endsWith(".svg")) continue;
        const svg = readFileSync(join(svgDir, name), "utf8");
        if (/menyusul|placeholder/i.test(svg)) offenders.push(`produk/${name}`);
      }
    }

    for (const [route, page] of pages) {
      if (/menyusul/i.test(page.html)) offenders.push(`/${route}`);
    }

    assert.deepEqual(
      offenders,
      [],
      `kartu placeholder kembali meminta maaf pada: ${offenders.join(", ")}`,
    );
  },
);

/* ------------------------------------------------------------------ */
/* 16. Ongkir — perkiraan owner tayang, dan kekosongan Jawa tetap kosong */
/* ------------------------------------------------------------------ */

const siteFacts = await loadTs("src/lib/site.ts");

check(
  "Ongkir: perkiraan tayang di /keranjang dan /kontak, dan TIDAK ADA rute yang " +
    "menyebut angka untuk Jawa di luar Jabodetabek",
  () => {
    const { shippingEstimates, shippingQuoteOnRequest } = siteFacts;

    // Bagian pertama — angka yang memang diberi owner harus benar-benar sampai
    // ke pembeli, di dua tempat ia paling dibutuhkan: kolom checkout keranjang
    // (titik ragu-ragu) dan halaman kontak (sebelum ia bertanya).
    for (const route of ["keranjang", "kontak"]) {
      const html = pages.get(route).html;
      for (const estimate of shippingEstimates) {
        assert.ok(
          html.includes(estimate.region),
          `wilayah "${estimate.region}" tidak tayang di /${route}`,
        );
        assert.ok(
          html.includes(formatIDR(estimate.fromIDR)),
          `perkiraan ${formatIDR(estimate.fromIDR)} tidak tayang di /${route}`,
        );
      }
      assert.ok(
        html.includes("mulai dari"),
        `/${route} menyebut angka ongkir tanpa "mulai dari" — perkiraan tidak ` +
          `boleh terbaca sebagai harga tetap`,
      );
      assert.ok(
        html.includes(shippingQuoteOnRequest.region),
        `/${route} menyembunyikan wilayah tanpa perkiraan; pembeli di sana akan ` +
          `mengira salah satu angka lain berlaku untuknya`,
      );
    }

    // Bagian kedua — INI yang paling penting. Owner memberi DUA angka saja.
    // Melengkapinya dengan interpolasi atau tebakan membuat pembeli berpatokan
    // pada angka yang nanti tidak ditagihkan; itu lebih merugikan daripada
    // diam. Dua lapis penjagaan, karena "membantu melengkapi" bisa masuk lewat
    // data maupun lewat teks komponen.

    // Lapis 1 — sumber data. Angka ketiga apa pun langsung menjatuhkan ini.
    assert.deepEqual(
      shippingEstimates.map((estimate) => [estimate.region, estimate.fromIDR]),
      [
        ["Jabodetabek", 15000],
        ["Luar Jawa", 35000],
      ],
      "shippingEstimates menyimpang dari dua angka yang diberi owner",
    );
    assert.ok(
      !/\d/.test(shippingQuoteOnRequest.note),
      `wilayah "${shippingQuoteOnRequest.region}" sudah diberi angka di ` +
        `shippingQuoteOnRequest.note; angka itu tidak datang dari owner`,
    );

    // Lapis 2 — HTML yang benar-benar tayang, termasuk muatan RSC yang dikirim
    // bersama halaman keranjang. Aturannya berbasis URUTAN, bukan jarak,
    // sehingga tidak ikut jatuh saat tata letak berubah: setelah wilayah itu
    // disebut, kata yang menyusul harus keterangan "dikonfirmasi lewat
    // WhatsApp" — bukan angka rupiah.
    const offenders = [];
    for (const [route, page] of pages) {
      let from = 0;
      for (;;) {
        const at = page.html.indexOf(shippingQuoteOnRequest.region, from);
        if (at === -1) break;
        from = at + shippingQuoteOnRequest.region.length;
        const rest = page.html.slice(from);
        const noteAt = rest.indexOf(shippingQuoteOnRequest.note);
        const priceAt = rest.search(/Rp\d/);
        if (noteAt === -1 || (priceAt !== -1 && priceAt < noteAt)) {
          offenders.push(`/${route}`);
          break;
        }
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `angka ongkir dikarang untuk Jawa di luar Jabodetabek pada: ` +
        `${offenders.join(", ")}. Owner tidak pernah memberi angka itu — ` +
        `wilayah tersebut dikonfirmasi lewat WhatsApp sampai ia memberikannya.`,
    );
  },
);

/* ------------------------------------------------------------------ */
/* 14. FR-51 — halaman lacak pesanan                                   */
/* ------------------------------------------------------------------ */

check(
  "FR-51: build produksi membawa endpoint buku order",
  () => {
    // Tanpa penjaga ini, hilangnya satu variabel lingkungan membuat /lacak
    // diam-diam kembali ke keadaan "belum aktif" di situs yang sudah tayang.
    // Halamannya tetap 200 dan tetap rapi, jadi tidak ada yang akan sadar
    // sampai ada pembeli yang mengeluh.
    if (process.env.SITE_ENV !== "production") return;
    const endpoint = process.env.NEXT_PUBLIC_TRACKING_ENDPOINT ?? "";
    assert.ok(
      endpoint.startsWith("https://"),
      "NEXT_PUBLIC_TRACKING_ENDPOINT kosong pada build produksi; /lacak akan " +
        "tayang sebagai 'pelacakan belum aktif'. Lihat pages.yml.",
    );
  },
);

check("FR-51: rute /lacak hadir di hasil build", () => {
  assert.ok(pages.has(TRACK_ROUTE), "halaman lacak tidak dibangun");
});

check("FR-51: robots.txt produksi melarang /lacak", () => {
  const robots = readRobots();
  // Pada build non-produksi seluruh situs sudah `Disallow: /`, jadi aturan ini
  // hanya berlaku pada cabang produksi.
  if (!/Allow: \//.test(robots)) return;
  assert.ok(
    /Disallow: \/lacak/.test(robots),
    "produksi harus melarang /lacak, sama seperti /keranjang",
  );
});

check(
  "FR-51: HTML /lacak TIDAK memuat data pesanan siapa pun",
  () => {
    // Halaman ini statis; seluruh data pesanan diambil di klien. Kalau ada kode
    // order sungguhan yang ikut masuk ke hasil build, itu berarti data pembeli
    // bocor ke repositori publik dan ke cache CDN.
    const html = pages.get(TRACK_ROUTE).html;
    const codes = [...html.matchAll(/TAK-\d{6}-[A-Z0-9]{4}/g)].map((m) => m[0]);
    // Satu-satunya yang boleh muncul adalah contoh bentuk pada placeholder dan
    // teks bantu.
    const ALLOWED = "TAK-260908-K7Q2";
    const leaked = codes.filter((code) => code !== ALLOWED);
    assert.deepEqual(
      leaked,
      [],
      `kode order selain contoh ikut ter-render ke HTML: ${leaked.join(", ")}`,
    );
  },
);

check(
  "FR-51: setiap cabang kegagalan lacak mengarahkan pembeli ke WhatsApp",
  () => {
    // Halaman yang gagal tanpa memberi jalan keluar terbaca sebagai "pesanan
    // Anda tidak ada". Sumbernya diperiksa, bukan HTML, karena cabang-cabang
    // itu memang baru dirender setelah pencarian dijalankan.
    const source = readFileSync(
      join("src", "features", "tracking", "track-order-form.tsx"),
      "utf8",
    );
    for (const branch of [
      '"not-found"',
      '"unknown-status"',
      '"not-configured"',
      '"error"',
    ]) {
      assert.ok(
        source.includes(`case ${branch}:`),
        `cabang ${branch} tidak ditangani di track-order-form.tsx`,
      );
    }
    const waLinkUses = source.match(/<WaLink/g) ?? [];
    assert.ok(
      waLinkUses.length >= 4,
      `hanya ${waLinkUses.length} cabang yang menawarkan WhatsApp; ` +
        `setiap kegagalan wajib punya jalan keluar`,
    );
  },
);

check("FR-51: /lacak dan buku order tertaut dari footer setiap rute", () => {
  for (const [route, page] of pages) {
    if (route === "404" || route === "_not-found") continue;
    assert.ok(
      page.html.includes("Lacak pesanan"),
      `tautan lacak pesanan hilang dari footer pada /${route}`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* QR kemasan — /q/[kode]                                               */
/* ------------------------------------------------------------------ */

const { qrEntries } = await loadTs("src/data/qr.ts");

check("QR: setiap varian di aplikasi stok punya halaman /q/<kode>", () => {
  // Label QR dicetak dari tabel varian aplikasi stok; kodenya harus punya halaman di sini.
  const schema = readFileSync(join(import.meta.dirname, "..", "..", "stok", "supabase", "schema.sql"), "utf8");
  const kode = [...schema.matchAll(/^\s*\('([a-z0-9-]+)',\s+'[^']+',\s+'\d+ gr'/gm)].map((m) => m[1]);
  assert.ok(kode.length >= 20, `hanya ${kode.length} varian terbaca dari stok/supabase/schema.sql`);
  for (const k of kode) assert.ok(pages.get(`q/${k}`)?.html, `/q/${k} tidak dibangun; stiker varian ini jadi 404`);
});

check("QR: setiap varian per bungkus punya halaman /q/<kode>", () => {
  assert.ok(qrEntries.length > 0, "tidak ada kode QR sama sekali");
  const missing = qrEntries
    .map((entry) => `q/${entry.code}`)
    .filter((route) => !pages.has(route));
  assert.deepEqual(missing, [], `halaman QR tidak dibangun: ${missing.join(", ")}`);
});

check("QR: bundel tidak mendapat kode QR", () => {
  const bundles = catalogModule.products.flatMap((product) =>
    product.variants.filter((variant) => (variant.packsPerUnit ?? 1) > 1),
  );
  for (const variant of bundles) {
    assert.ok(!pages.has(`q/${variant.id}`), `bundel ${variant.id} punya halaman QR`);
  }
});

check("QR: halaman /q noindex, kanonis absolut, dan menawarkan pesan ulang", () => {
  for (const { code, name } of qrEntries) {
    const route = `q/${code}`;
    const html = pages.get(route).html;
    const robots = robotsOf(html);
    assert.ok(robots && robots.includes("noindex"), `/${route} harus noindex`);
    assert.equal(
      canonicalOf(html).replace(/\/$/, ""),
      `${SITE_URL}/${route}`,
      `kanonis salah pada /${route}`,
    );
    assert.ok(html.includes(asHtml(name)), `/${route} tidak menyebut ${name}`);
    assert.ok(html.includes("https://wa.me/"), `/${route} tanpa tautan WhatsApp`);
  }
});

check("QR: kopi di luar katalog (Peneli) tetap punya halaman, tanpa tautan produk", () => {
  for (const kode of ["oelbiteno-mini1", "abmisibil-mini1", "sabin-mini1", "pyramid-mini1", "palimping-mini1", "kerinci-mini1", "pondok-baru-mini1"]) {
    // Stiker 100 gr sudah tercetak sebelum kemasan itu berhenti dijual (26 Nov 2026).
    assert.ok(pages.get(`q/${kode}`)?.html, `/q/${kode} hilang; stiker yang sudah tercetak jadi 404`);
  }
  for (const kode of ["peneli-mini1", "peneli-pack1"]) {
    const html = pages.get(`q/${kode}`)?.html;
    assert.ok(html, `/q/${kode} tidak dibangun`);
    assert.ok(html.includes("Peneli"), `/q/${kode} tidak menyebut Peneli`);
    assert.ok(!html.includes("Tentang kopi ini"), `/q/${kode} menautkan halaman produk yang tidak ada`);
  }
});

check("QR: kode -pack1 lima biji baru menautkan halaman produknya", () => {
  // Stikernya tercetak sebelum kopinya masuk katalog (href: null). Sejak 30 Nov
  // 2026 kode yang sama wajib membuka /q yang menautkan /produk/<slug>.
  for (const slug of ["gunung-tilu", "manglayang-honey", "yellow-bourbon", "solok-honey-wash", "blueberry-infused", "peach-infused", "guava-infused"]) {
    const html = pages.get(`q/${slug}-pack1`)?.html;
    assert.ok(html, `/q/${slug}-pack1 tidak dibangun`);
    assert.ok(html.includes("Tentang kopi ini"), `/q/${slug}-pack1 tidak menautkan halaman produk`);
    assert.ok(
      html.includes(`href="${SITE_BASE_PATH}/produk/${slug}`),
      `/q/${slug}-pack1 tidak menautkan /produk/${slug}`,
    );
  }
});

check("PENGALIHAN: /segera-hadir/solok tetap ada, noindex, dan membawa ke produknya", () => {
  for (const [from, to] of Object.entries(REDIRECT_ROUTES)) {
    const html = pages.get(from)?.html;
    assert.ok(html, `/${from} tidak dibangun; tautan lama jadi 404`);
    const robots = robotsOf(html);
    assert.ok(robots && robots.includes("noindex"), `/${from} harus noindex`);
    assert.equal(
      canonicalOf(html).replace(/\/$/, ""),
      `${SITE_URL}/${to}`,
      `kanonis /${from} harus menunjuk /${to}`,
    );
    const refresh = attr(html, /<meta http-equiv="refresh" content="([^"]*)"/);
    assert.ok(refresh, `/${from} tanpa meta refresh`);
    assert.ok(
      refresh.includes(`url=${SITE_BASE_PATH}/${to}`),
      `meta refresh /${from} tidak menuju /${to}: ${refresh}`,
    );
    // Untuk peramban yang mematikan refresh: tautan biasa yang terlihat.
    assert.ok(html.includes(`href="${SITE_BASE_PATH}/${to}`), `/${from} tanpa tautan ke /${to}`);
    assert.ok(!readSitemap().includes(`/${from}`), `/${from} masih di sitemap`);
  }
});

check("SEGERA HADIR: beranda dan katalog masih mendaftar kopi yang belum dijual, bukan yang sudah", () => {
  for (const route of ["", "katalog"]) {
    const html = pages.get(route).html;
    for (const nama of ["Gn. Tiom", "Peneli", "Kersamanah Anaerob"]) {
      assert.ok(html.includes(nama), `/${route} tidak lagi menyebut ${nama} sebagai segera hadir`);
    }
    assert.ok(
      !html.includes(`${SITE_BASE_PATH}/segera-hadir/solok`),
      `/${route} masih menautkan halaman segera hadir Solok`,
    );
  }
  // Di beranda kelima biji baru tidak muncul sebagai "segera hadir". (Di
  // katalog nama mereka memang tampil, sebagai kartu produk.)
  const beranda = pages.get("").html;
  for (const nama of ["Yellow Bourbon", "Manglayang Honey", "Blueberry Infused"]) {
    assert.ok(!beranda.includes(nama), `beranda masih menyebut ${nama} sebagai segera hadir`);
  }
});

check("QR: sitemap tidak memuat /q", () => {
  assert.ok(!/\/q\//.test(readSitemap()), "sitemap memuat halaman QR");
});

summary("HTML hasil build");
