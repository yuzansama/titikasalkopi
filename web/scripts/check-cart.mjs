/**
 * Pemeriksaan reducer, penyimpanan, dan resolusi keranjang.
 *
 * Jalankan dari folder `web/`:  node scripts/check-cart.mjs
 *
 * Yang diuji di sini adalah logika yang paling mahal bila salah: uang,
 * kuantitas, dan penanganan data basi. Cakupan mengikuti daftar wajib pada
 * D-02 (catatan untuk QA) dan ADR-04.
 */

import assert from "node:assert/strict";
import { check, loadTs, summary } from "./_ts-load.mjs";

const reducer = await loadTs("src/features/cart/cart-reducer.ts");
const storage = await loadTs("src/features/cart/cart-storage.ts");
const selectors = await loadTs("src/features/cart/cart-selectors.ts");
const catalog = await loadTs("src/data/catalog.ts");
const validate = await loadTs("src/data/validate.ts");
const { managedCatalog } = await loadTs("src/data/managed.generated.ts");

const { cartReducer, EMPTY_CART, lineKey, MAX_NOTE_LENGTH, MAX_QTY_PER_LINE } =
  reducer;
const { parseStoredCart, CART_TTL_MS } = storage;
const { resolveCart, catalogValidKeys } = selectors;

console.log("Pemeriksaan keranjang — reducer, penyimpanan, resolusi harga\n");

/* ---------------------------------------------------------------- */
/* Harga: INVARIAN, bukan nilai                                       */
/*                                                                    */
/* Berkas ini dijalankan workflow sinkronisasi katalog SEBELUM ia      */
/* meng-commit harga baru dari sheet owner. Karena itu ia TIDAK BOLEH  */
/* memuat satu pun harga sebagai angka harfiah: owner mengubah harga   */
/* di sheet, pemeriksaan menolak, dan fitur "owner urus harga sendiri" */
/* memblokir dirinya sendiri.                                         */
/*                                                                    */
/* Yang dijaga di sini adalah hubungan antar angka, yang tetap benar   */
/* berapa pun harganya. Ini juga pelajaran 9 September 2026: cacat     */
/* harga hari itu lolos justru karena pemeriksaannya berisi nilai      */
/* harfiah, lalu nilai itu diperbarui agar cocok dengan keluaran yang  */
/* salah. Invarian tidak bisa "diperbarui agar cocok".                 */
/* ---------------------------------------------------------------- */

const houseblendVariants = catalog.houseblendProducts.flatMap((p) => p.variants);

check("katalog memuat 8 varian houseblend: BOLD dan BRIGHT 3 ukuran, Full Robusta 2", () => {
  assert.equal(houseblendVariants.length, 8);
  const count = (unit) => houseblendVariants.filter((v) => v.unit === unit).length;
  assert.equal(count("gram-100"), 2);
  assert.equal(count("pack"), 2);
  assert.equal(count("kg"), 3);
  assert.equal(count("half-kg"), 1);
});

check("setiap varian houseblend punya TEPAT SATU harga", () => {
  // Medan `pricePerKg` dihapus 9 September 2026. Selama ia ada, antarmuka
  // menampilkan satu angka dan menagih angka lain. Pemeriksaan ini menahannya
  // agar tidak pernah kembali lewat pintu belakang.
  for (const variant of houseblendVariants) {
    assert.equal(
      variant.pricePerKg,
      undefined,
      `${variant.id} membawa harga kedua; satu varian hanya boleh punya satu harga`,
    );
    assert.ok(Number.isInteger(variant.unitPrice) && variant.unitPrice > 0);
  }
});

check("kedua ukuran kemasan setiap rasio saling masuk akal", () => {
  for (const product of catalog.houseblendProducts) {
    const groups = catalog.houseblendSizeGroups(product);
    if (groups.length === 0) {
      // Lini tiga ukuran (BOLD, BRIGHT sejak 11 November 2026): harga naik
      // mengikuti ukuran, dan harga coret selalu di atas harga jual.
      const byUnit = (unit) => product.variants.find((v) => v.unit === unit);
      const mini = byUnit("gram-100"), pack = byUnit("pack"), kg = byUnit("kg");
      assert.ok(mini && pack && kg, `${product.slug} tidak punya ketiga ukuran`);
      assert.ok(mini.unitPrice < pack.unitPrice && pack.unitPrice < kg.unitPrice);
      assert.ok(mini.unitPrice * 2 > pack.unitPrice);
      assert.ok(pack.unitPrice * 5 > kg.unitPrice);
      for (const v of product.variants) {
        if (v.compareAtPrice !== undefined) assert.ok(v.compareAtPrice > v.unitPrice);
      }
      continue;
    }
    for (const group of groups) {
      // Kemasan kecil lebih murah daripada kemasan besar...
      assert.ok(
        group.halfKg.unitPrice < group.kg.unitPrice,
        `${group.id}: kemasan 0,5 kg tidak lebih murah daripada kemasan 1 kg`,
      );
      // ...tetapi dua kemasan kecil lebih mahal daripada satu kemasan besar,
      // kalau tidak kemasan 1 kg kehilangan alasan untuk ada.
      assert.ok(
        group.halfKg.unitPrice * 2 > group.kg.unitPrice,
        `${group.id}: dua kemasan 0,5 kg tidak lebih mahal daripada satu kemasan 1 kg`,
      );
      assert.ok(catalog.packSaving(group) > 0);
    }
  }
});

/**
 * Batas kewajaran harga PER GRAM, per jenis kemasan.
 *
 * Ini bukan aturan bisnis dan bukan daftar harga: ia jaring pengaman terhadap
 * salah ketik nol, yang tetap bekerja ketika owner mengubah harga. Satu nol
 * kelebihan menggeser harga per gram sepuluh kali lipat dan pasti keluar dari
 * pitanya; kenaikan harga yang wajar tidak.
 *
 * Pitanya dibedakan per jenis kemasan karena harga per gram memang berbeda
 * jauh antar lini: houseblend robusta curah Rp180/gram, sementara Panama pada
 * kemasan mini 100 gram Rp850/gram. Satu pita untuk semuanya akan terlalu
 * longgar untuk menangkap apa pun.
 *
 * TINJAU ULANG bila lini produk baru masuk dengan struktur harga yang berbeda.
 */
const GRAMS_PER_UNIT = {
  pack: 200,
  paket: 600,
  kg: 1000,
  "half-kg": 500,
  "gram-100": 100,
};
const PRICE_PER_GRAM_BAND = {
  pack: [400, 1200],
  paket: [400, 1200],
  kg: [120, 400],
  "half-kg": [150, 500],
  "gram-100": [400, 1200],
};

check("harga per gram setiap varian berada di pita wajar jenis kemasannya", () => {
  for (const entry of Object.values(catalog.cartCatalogIndex)) {
    for (const variant of entry.variants) {
      const grams = GRAMS_PER_UNIT[variant.unit];
      const [min, max] = PRICE_PER_GRAM_BAND[variant.unit];
      assert.ok(grams, `satuan "${variant.unit}" belum punya berat`);
      const perGram = variant.unitPrice / grams;
      assert.ok(
        perGram >= min && perGram <= max,
        `${entry.slug}/${variant.id}: Rp${variant.unitPrice} untuk ${grams} gram ` +
          `= Rp${perGram.toFixed(0)}/gram, di luar pita Rp${min}-Rp${max}. ` +
          `Periksa jumlah nolnya.`,
      );
    }
  }
});

check("BR-10: paket 3 pack, bila dijual, selalu lebih murah daripada 3 x harga satuan", () => {
  for (const product of catalog.singleOriginProducts) {
    const saving = catalog.bundleSaving(product);
    if (saving === null) continue; // sejak 26 Nov 2026 single origin tanpa paket 3 pack
    assert.ok(saving > 0, `${product.slug}: penghematan paket ${saving}`);
  }
});

/* ---------------------------------------------------------------- */
/* Harga 200 gr per biji (owner, 30 Nov 2026)                         */
/*                                                                    */
/* Invarian, bukan angka: lolos dengan maupun tanpa baris             */
/* `single.<slug>.pack1` di sheet, dan tetap lolos ketika owner        */
/* mengubah angkanya.                                                 */
/* ---------------------------------------------------------------- */

const tierPack1 = {
  signature: managedCatalog.harga["single.signature.pack1"],
  reguler: managedCatalog.harga["single.reguler.pack1"],
};

check("harga 200 gr single origin = harga khusus bila ada, selain itu harga tier", () => {
  for (const product of catalog.singleOriginProducts) {
    const own = managedCatalog.harga[`single.${product.slug}.pack1`];
    const expected = own ?? tierPack1[product.tier];
    const pack = product.variants.find((variant) => variant.unit === "pack");
    assert.equal(
      pack.unitPrice,
      expected,
      `${product.slug}: 200 gr Rp${pack.unitPrice}, seharusnya Rp${expected} ` +
        (own === undefined ? "(harga tier)" : "(harga khusus dari sheet)"),
    );
    // Harga yang sampai ke keranjang (dan dari sana ke pesan WhatsApp) sama.
    const inCart = catalog.cartCatalogIndex[product.slug].variants.find(
      (variant) => variant.id === pack.id,
    );
    assert.equal(inCart.unitPrice, expected, `${product.slug}: harga keranjang berbeda`);
  }
});

check("V-11: biji tanpa harga khusus tetap wajib seragam dengan tiernya", () => {
  // Salinan sintetis, tidak bergantung pada baris harga khusus di sheet hari
  // itu: seluruh 200 gr disamakan dulu ke harga tiernya, lalu satu biji
  // dimundurkan Rp1.000 supaya pasti menyimpang. Katalog asli tidak disentuh.
  const copy = structuredClone(catalog.products);
  const singles = copy.filter((product) => product.category === "single-origin");
  for (const product of singles) {
    product.variants.find((variant) => variant.unit === "pack").unitPrice =
      tierPack1[product.tier];
  }
  const target = singles.find(
    (product) => singles.filter((other) => other.tier === product.tier).length > 1,
  );
  target.variants.find((variant) => variant.unit === "pack").unitPrice -= 1_000;

  assert.throws(() => validate.assertCatalogValid(copy), /\[V-11\]/, "V-11 tidak menolak");
  // Dengan pengecualian yang sah, V-11 diam (pemeriksaan lain tidak dipicu).
  assert.doesNotThrow(() =>
    validate.assertCatalogValid(copy, { ownPack1PriceSlugs: new Set([target.slug]) }),
  );
});

check("single origin hanya dijual 200 gr (owner, 26 Nov 2026)", () => {
  for (const product of catalog.singleOriginProducts) {
    assert.deepEqual(
      product.variants.map((variant) => variant.unit),
      ["pack"],
      `${product.slug} masih menawarkan kemasan selain 200 gr`,
    );
  }
});

/* ---------------------------------------------------------------- */
/* Satu sumber produk                                                 */
/* ---------------------------------------------------------------- */

/**
 * Seluruh produk yang dijual situs, disalin ulang dari lembar `Product` pada
 * `assets/brand/Kopi from heart.xlsx`.
 *
 * Sengaja diketik ulang, bukan diimpor: pemeriksaan yang membandingkan data
 * dengan dirinya sendiri selalu lulus. Ini salinan kedua dari daftar yang
 * owner tetapkan, jadi produk yang muncul tanpa ada di lembar itu — atau
 * hilang darinya — terlihat di sini.
 *
 * Lembar `Product` juga memuat kolom "Tier 2" yang isinya baru sebuah catatan
 * tanpa satu pun nama biji. Selama masih begitu, tidak ada yang boleh muncul
 * di situs atas namanya.
 */
const LEMBAR_PRODUCT = {
  singleOrigin: [
    "Oelbiteno",
    "Sabin",
    "Abmisibil",
    "Pyramid",
    "Palimping",
    "Kerinci",
    "Pondok Baru",
    "Sindoro",
    // Ditambahkan owner 30 Nov 2026 (dipindah dari "segera hadir", stok ada).
    // Baris kelimanya belum ada di `Kopi from heart.xlsx`; owner yang
    // menambahkannya di sana, bukan kode.
    "Gunung Tilu",
    "Manglayang Honey",
    "Yellow Bourbon",
    "Solok Honey & Wash",
    "Blueberry Infused",
    // Ditambahkan owner 15 Des 2026.
    "Peach Infused",
    "Guava Infused",
  ],
  // Biji yang punya baris pada kolom "Mini Packs" lembar itu.
  denganKemasanMini: [
    "Oelbiteno",
    "Sabin",
    "Abmisibil",
    "Pyramid",
    "Palimping",
    "Kerinci",
    "Pondok Baru",
  ],
  houseblend: ["Houseblend BOLD", "Houseblend BRIGHT", "Houseblend Full Robusta"],
};

check("seluruh produk berasal dari lembar Product, tidak lebih dan tidak kurang", () => {
  assert.deepEqual(
    catalog.singleOriginProducts.map((p) => p.name).sort(),
    [...LEMBAR_PRODUCT.singleOrigin].sort(),
    "daftar single origin menyimpang dari lembar Product",
  );
  assert.deepEqual(
    catalog.houseblendProducts.map((p) => p.name).sort(),
    [...LEMBAR_PRODUCT.houseblend].sort(),
    "daftar houseblend menyimpang dari lembar Product",
  );
  // Termasuk keranjang: apa pun yang bisa dipesan harus berupa produk.
  const slugProduk = new Set(catalog.products.map((p) => p.slug));
  for (const slug of Object.keys(catalog.cartCatalogIndex)) {
    assert.ok(
      slugProduk.has(slug),
      `"${slug}" bisa ditambahkan ke keranjang tetapi bukan produk dari lembar Product`,
    );
  }
});

check("kemasan mini 100 gr hanya pada biji yang punya barisnya di lembar Product", () => {
  const punyaMini = catalog.singleOriginProducts
    .filter((p) => p.variants.some((v) => v.unit === "gram-100"))
    .map((p) => p.name)
    .sort();
  // Lembar Product masih punya baris 100 gr (LEMBAR_PRODUCT.denganKemasanMini),
  // tetapi sejak 26 Nov 2026 kemasan itu disembunyikan dari situs.
  assert.deepEqual(punyaMini, []);
});

/* ---------------------------------------------------------------- */
/* FR-14 — status stok yang benar-benar berpengaruh                   */
/* ---------------------------------------------------------------- */

check("FR-14: setiap produk membawa status yang dikenal", () => {
  for (const product of catalog.products) {
    assert.ok(
      product.status === "available" || product.status === "out-of-stock",
      `${product.slug} berstatus "${product.status}"`,
    );
  }
});

/**
 * DEF-15 — barang yang ditandai kosong TIDAK boleh ikut terkirim.
 *
 * Perbaikan pertama FR-14 hanya menahan penambahan BARU: halaman produk
 * menolak, tetapi keranjang yang sudah berisi barang itu tetap menghitungnya,
 * memasukkannya ke pesan WhatsApp, dan lewat KD-06 menuliskannya sebagai baris
 * pesanan sungguhan di buku order. Keranjang bertahan tujuh hari, jadi jendela
 * antara owner menandai kosong dan pembeli menekan kirim bukan teoretis.
 *
 * Diuji dengan indeks buatan, bukan dengan mengubah katalog sungguhan: yang
 * diperiksa adalah PERILAKUNYA saat ada barang kosong, dan itu harus benar
 * berapa pun isi tab stok hari ini.
 */
check("DEF-15: baris berstok kosong tetap tampil tetapi tidak ikut dipesan", () => {
  const index = {
    ada: {
      slug: "ada",
      name: "Kopi Ada",
      categoryLabel: "Single Origin, Reguler",
      href: "/produk/ada",
      status: "available",
      variants: [
        { id: "ada-pack1", label: "1 pack", unit: "pack", unitPrice: 100_000, minQty: 1, step: 1 },
      ],
    },
    habis: {
      slug: "habis",
      name: "Kopi Habis",
      categoryLabel: "Single Origin, Reguler",
      href: "/produk/habis",
      status: "out-of-stock",
      variants: [
        { id: "habis-pack1", label: "1 pack", unit: "pack", unitPrice: 200_000, minQty: 1, step: 1 },
      ],
    },
  };

  const cart = resolveCart(
    [
      { slug: "ada", variantId: "ada-pack1", qty: 2 },
      { slug: "habis", variantId: "habis-pack1", qty: 3 },
    ],
    "",
    index,
  );

  // Tetap tampil — dibuang diam-diam membuat pembeli mengira keranjang rusak.
  assert.equal(cart.lines.length, 2);
  assert.equal(cart.droppedCount, 0);
  assert.equal(cart.soldOutCount, 1);
  assert.equal(cart.lines.find((l) => l.slug === "habis").soldOut, true);
  assert.equal(cart.lines.find((l) => l.slug === "ada").soldOut, false);

  // Tetapi tidak ikut dihitung, dan tidak ikut dikirim.
  assert.equal(cart.orderableLines.length, 1);
  assert.equal(cart.orderableLines[0].slug, "ada");
  assert.equal(cart.subtotal, 200_000, "barang kosong ikut subtotal");
  assert.equal(cart.itemCount, 2, "barang kosong ikut jumlah item");
});

check("DEF-15: keranjang yang isinya kosong semua tidak bisa dipesan", () => {
  const index = {
    habis: {
      slug: "habis",
      name: "Kopi Habis",
      categoryLabel: "Single Origin, Reguler",
      href: "/produk/habis",
      status: "out-of-stock",
      variants: [
        { id: "habis-pack1", label: "1 pack", unit: "pack", unitPrice: 200_000, minQty: 1, step: 1 },
      ],
    },
  };
  const cart = resolveCart([{ slug: "habis", variantId: "habis-pack1", qty: 1 }], "", index);
  // Tombol pesan menonaktifkan diri saat daftar yang dikirim kosong, jadi
  // inilah yang menahan checkout — tanpa cabang khusus di komponennya.
  assert.equal(cart.orderableLines.length, 0);
  assert.equal(cart.subtotal, 0);
});

check("DEF-15: setiap entri indeks keranjang membawa status", () => {
  // Medan inilah yang hilang dan membuat kebocoran itu mungkin. Kalau ia
  // hilang lagi, `soldOut` diam-diam menjadi false untuk semua barang.
  for (const entry of Object.values(catalog.cartCatalogIndex)) {
    assert.ok(
      entry.status === "available" || entry.status === "out-of-stock",
      `entri "${entry.slug}" tidak membawa status`,
    );
  }
});

check("FR-14: status owner sampai ke produk, bukan berhenti di data", () => {
  // Sampai 9 September 2026 `status` mengalir ke `Product` lalu tidak dibaca
  // satu komponen pun: owner menandai kosong di sheet, memercayainya, dan situs
  // tetap menerima pesanan. Pemeriksaan ini menjaga rantainya tetap tersambung
  // dari sheet sampai ke tipe yang dipakai UI.
  const managed = catalog.products.map((product) => product.slug);
  for (const slug of Object.keys(managedCatalog.stok)) {
    assert.ok(
      managed.includes(slug),
      `slug "${slug}" ada di tab stok tetapi bukan produk mana pun`,
    );
  }
  for (const product of catalog.products) {
    assert.equal(
      product.status,
      managedCatalog.stok[product.slug] ?? "available",
      `${product.slug}: status di katalog tidak sama dengan tab stok`,
    );
  }
});

/* ---------------------------------------------------------------- */
/* Reducer                                                            */
/* ---------------------------------------------------------------- */

check("FR-16: menambah varian yang sama menambah jumlah, bukan baris baru", () => {
  let state = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "abmisibil",
    variantId: "abmisibil-pack1",
    qty: 2,
  });
  state = cartReducer(state, {
    type: "ADD_ITEM",
    slug: "abmisibil",
    variantId: "abmisibil-pack1",
    qty: 3,
  });
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].qty, 5);
});

check("varian berbeda pada produk sama menghasilkan dua baris", () => {
  let state = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "abmisibil",
    variantId: "abmisibil-pack1",
    qty: 1,
  });
  state = cartReducer(state, {
    type: "ADD_ITEM",
    slug: "abmisibil",
    variantId: "abmisibil-pack3",
    qty: 1,
  });
  assert.equal(state.items.length, 2);
});

check("kuantitas pecahan dan NaN dijepit ke bilangan bulat 1..99", () => {
  const fractional = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "bold",
    variantId: "bold-1kg",
    qty: 2.7,
  });
  assert.equal(fractional.items[0].qty, 2);

  const nan = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "bold",
    variantId: "bold-1kg",
    qty: Number.NaN,
  });
  assert.equal(nan.items[0].qty, 1);

  const huge = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "bold",
    variantId: "bold-1kg",
    qty: 5000,
  });
  assert.equal(huge.items[0].qty, MAX_QTY_PER_LINE);
});

check("FR-18: SET_QTY dengan nilai <= 0 menghapus baris", () => {
  const added = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "sabin",
    variantId: "sabin-pack1",
    qty: 2,
  });
  const removed = cartReducer(added, {
    type: "SET_QTY",
    slug: "sabin",
    variantId: "sabin-pack1",
    qty: 0,
  });
  assert.equal(removed.items.length, 0);
});

check("FR-23: catatan dipotong tepat 200 karakter", () => {
  const state = cartReducer(EMPTY_CART, {
    type: "SET_NOTE",
    note: "x".repeat(500),
  });
  assert.equal(state.note.length, MAX_NOTE_LENGTH);
});

check("PRUNE membuang baris yang kuncinya tidak ada di katalog", () => {
  let state = cartReducer(EMPTY_CART, {
    type: "ADD_ITEM",
    slug: "abmisibil",
    variantId: "abmisibil-pack1",
    qty: 1,
  });
  state = cartReducer(state, {
    type: "ADD_ITEM",
    slug: "produk-yang-sudah-dihapus",
    variantId: "varian-hantu",
    qty: 1,
  });
  const validKeys = new Set(catalogValidKeys(catalog.cartCatalogIndex));
  const pruned = cartReducer(state, { type: "PRUNE", validKeys });
  assert.equal(pruned.items.length, 1);
  assert.equal(pruned.items[0].slug, "abmisibil");
});

check("lineKey berbentuk slug::variantId", () => {
  assert.equal(lineKey("abmisibil", "abmisibil-pack3"), "abmisibil::abmisibil-pack3");
});

/* ---------------------------------------------------------------- */
/* Penyimpanan — seluruh keadaan tidak normal (Bagian 6.2)           */
/* ---------------------------------------------------------------- */

const now = Date.UTC(2026, 8, 7, 10, 0, 0);
const fresh = (items, note = "") =>
  JSON.stringify({ v: 1, items, note, updatedAt: now - 1000 });

check("localStorage kosong menghasilkan keranjang kosong", () => {
  assert.deepEqual(parseStoredCart(null, now), {
    items: [],
    note: "",
    updatedAt: 0,
  });
});

check("JSON rusak tidak melempar, menghasilkan keranjang kosong", () => {
  assert.doesNotThrow(() => parseStoredCart('{"v":1,"items":[', now));
  assert.equal(parseStoredCart('{"v":1,"items":[', now).items.length, 0);
});

check("versi skema tidak dikenal dibuang (lebih tua maupun lebih baru)", () => {
  const older = JSON.stringify({ v: 0, items: [], note: "", updatedAt: now });
  const newer = JSON.stringify({ v: 2, items: [], note: "", updatedAt: now });
  assert.equal(parseStoredCart(older, now).updatedAt, 0);
  assert.equal(parseStoredCart(newer, now).updatedAt, 0);
});

check("FR-20: keranjang lebih dari 7 hari dikosongkan", () => {
  const stale = JSON.stringify({
    v: 1,
    items: [{ slug: "abmisibil", variantId: "abmisibil-pack1", qty: 1 }],
    note: "",
    updatedAt: now - CART_TTL_MS - 1,
  });
  assert.equal(parseStoredCart(stale, now).items.length, 0);

  const justInside = JSON.stringify({
    v: 1,
    items: [{ slug: "abmisibil", variantId: "abmisibil-pack1", qty: 1 }],
    note: "",
    updatedAt: now - CART_TTL_MS + 1000,
  });
  assert.equal(parseStoredCart(justInside, now).items.length, 1);
});

check("item bentuknya salah dibuang, item sah dipertahankan", () => {
  const mixed = fresh([
    { slug: "abmisibil", variantId: "abmisibil-pack1", qty: 1 },
    { slug: "bold", variantId: "bold-1kg", qty: 1.5 },
    { slug: 42, variantId: "x", qty: 1 },
    { slug: "sabin", variantId: "sabin-pack1", qty: 0 },
    null,
  ]);
  const parsed = parseStoredCart(mixed, now);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].slug, "abmisibil");
});

/* ---------------------------------------------------------------- */
/* Resolusi harga (ADR-04) — inti NFR-12                             */
/* ---------------------------------------------------------------- */

/* Uji aritmetika memakai indeks dengan SEMUA produk tersedia. Status stok
   adalah data owner yang berubah dari sheet (KD-08); kalau uji uang
   bergantung padanya, menandai satu kopi kosong menggagalkan pemeriksaan
   yang tidak ada hubungannya dengan stok. Perilaku stok kosong diuji
   terpisah di blok FR-14/DEF-15 di atas. */
const index = Object.fromEntries(
  Object.entries(catalog.cartCatalogIndex).map(([slug, entry]) => [
    slug,
    { ...entry, status: "available" },
  ]),
);

check("ADR-04: slug tidak dikenal dibuang tanpa melempar", () => {
  let resolved;
  assert.doesNotThrow(() => {
    resolved = resolveCart(
      [
        { slug: "abmisibil", variantId: "abmisibil-pack1", qty: 1 },
        { slug: "kopi-yang-tidak-ada", variantId: "apa-saja", qty: 3 },
      ],
      "",
      index,
    );
  });
  assert.equal(resolved.lines.length, 1);
  assert.equal(resolved.droppedCount, 1);
  assert.equal(resolved.subtotal, resolved.lines[0].lineTotal);
});

check("varianId tidak dikenal pada produk yang ada juga dibuang", () => {
  const resolved = resolveCart(
    [{ slug: "abmisibil", variantId: "varian-lama-yang-dihapus", qty: 2 }],
    "",
    index,
  );
  assert.equal(resolved.lines.length, 0);
  assert.equal(resolved.droppedCount, 1);
  assert.equal(resolved.subtotal, 0);
});

check("keranjang kosong menghasilkan subtotal 0 tanpa melempar", () => {
  const resolved = resolveCart([], "", index);
  assert.equal(resolved.itemCount, 0);
  assert.equal(resolved.subtotal, 0);
  assert.equal(resolved.droppedCount, 0);
});

/**
 * INVARIAN UANG — pemeriksaan yang seharusnya ada sejak awal.
 *
 * Cacat 9 September 2026 lolos karena setiap pemeriksaan menegaskan sebuah
 * NILAI ("subtotal 1.150.000"), dan nilai itu diperbarui agar cocok dengan
 * keluaran yang sudah salah. Yang berikut ini menegaskan HUBUNGANNYA: berapa
 * pun harganya, jumlah kemasan dikalikan harga satu kemasan wajib sama dengan
 * subtotal baris, dan jumlah seluruh baris wajib sama dengan subtotal pesanan.
 *
 * Dijalankan atas keranjang campuran yang memuat setiap jenis kemasan yang
 * dijual situs, karena di situlah satuan bisa tertukar diam-diam.
 */
check("qty x harga satuan == subtotal baris, dan jumlah baris == subtotal pesanan", () => {
  const oneOfEachUnit = [];
  const seenUnits = new Set();
  for (const entry of Object.values(index)) {
    for (const variant of entry.variants) {
      if (seenUnits.has(variant.unit)) continue;
      seenUnits.add(variant.unit);
      oneOfEachUnit.push({ slug: entry.slug, variantId: variant.id, qty: 3 });
    }
  }
  assert.equal(seenUnits.size, 4, "belum semua jenis kemasan terwakili");

  const resolved = resolveCart(oneOfEachUnit, "", index);
  assert.equal(resolved.lines.length, oneOfEachUnit.length);

  let expected = 0;
  for (const line of resolved.lines) {
    assert.equal(
      line.lineTotal,
      line.qty * line.unitPrice,
      `${line.slug}/${line.variantId}: subtotal baris tidak sama dengan qty x harga satuan`,
    );
    assert.ok(Number.isInteger(line.lineTotal));
    expected += line.lineTotal;
  }
  assert.equal(resolved.subtotal, expected);
  assert.equal(
    resolved.itemCount,
    oneOfEachUnit.reduce((total, item) => total + item.qty, 0),
  );
});

check("tidak ada baris keranjang yang membawa harga kedua", () => {
  // `pricePerKg` dihapus dari `ResolvedCartLine` 9 September 2026. Selama ia
  // ada, keranjang menampilkan tarif di sebelah total yang dihitung dari harga
  // lain, dan pembeli yang mengalikan mendapat angka yang bukan tagihannya.
  const all = Object.values(index).flatMap((entry) =>
    entry.variants.map((variant) => ({
      slug: entry.slug,
      variantId: variant.id,
      qty: 2,
    })),
  );
  for (const line of resolveCart(all, "", index).lines) {
    assert.equal(line.pricePerKg, undefined, `${line.variantId} membawa harga kedua`);
  }
});

/**
 * Angkanya sengaja tetap eksplisit, bukan diturunkan dari `index` — kalau
 * dihitung dari data yang sedang diuji, katalog yang menyusut diam-diam akan
 * tetap lulus.
 *
 *   15 biji single origin x 1 kemasan 200 gr = 15 (15 Des 2026: Peach dan Guava
 *   Infused ditambahkan; sejak 30 Nov 2026: lima biji
 *     baru dari owner; 26 Nov 2026 8; sebelumnya 23),
 * + BOLD dan BRIGHT x 3 ukuran (100 gr, 200 gr, 1 kg) = 6,
 * + Full Robusta x 2 ukuran (1 kg, 0,5 kg) = 2.
 *
 * Tidak ada lini lain. Sejak 9 September 2026 seluruh produk situs berasal
 * dari `assets/brand/Kopi from heart.xlsx`; lini "Katalog Kopi 100 gram" dari
 * poster dihapus seluruhnya.
 */
const EXPECTED_VARIANT_COUNT = 23;

check("seluruh subtotal baris bilangan bulat untuk setiap varian katalog", () => {
  const items = Object.values(index).flatMap((entry) =>
    entry.variants.map((variant) => ({
      slug: entry.slug,
      variantId: variant.id,
      qty: 3,
    })),
  );
  const resolved = resolveCart(items, "", index);
  assert.equal(resolved.lines.length, EXPECTED_VARIANT_COUNT);
  for (const line of resolved.lines) {
    assert.ok(
      Number.isInteger(line.lineTotal),
      `${line.slug}/${line.variantId} menghasilkan ${line.lineTotal}`,
    );
    assert.equal(line.lineTotal, line.qty * line.unitPrice);
  }
});

check(`catalogValidKeys mencakup seluruh ${EXPECTED_VARIANT_COUNT} varian katalog`, () => {
  assert.equal(catalogValidKeys(index).length, EXPECTED_VARIANT_COUNT);
});

summary("Keranjang");
