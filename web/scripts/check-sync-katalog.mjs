/**
 * Pemeriksaan gerbang sinkronisasi katalog (KD-08).
 *
 *   node scripts/check-sync-katalog.mjs
 *
 * `validateCatalogPayload()` adalah satu-satunya hal yang berdiri antara isi
 * spreadsheet dan harga yang tayang ke pembeli. Kalau ia meloloskan data yang
 * salah, situs mengiklankan angka yang keliru atas nama brand — dan tidak ada
 * gerbang lain di belakangnya.
 *
 * Karena itu yang diuji di sini bukan "jalur bahagia" melainkan setiap cara
 * spreadsheet bisa rusak: tab hilang, tab kosong, salah ketik nol, slug
 * bentrok, kolom salah nama.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check, loadTs, summary } from "./_ts-load.mjs";
import {
  KNOWN_STOCK_SLUGS,
  OPTIONAL_PRICE_KEYS,
  SINGLE_ORIGIN_SLUGS,
  render,
  validateCatalogPayload,
} from "./sync-katalog.mjs";

const catalogModule = await loadTs("src/data/catalog.ts");

const HARGA = {
  "single.signature.pack1": 140_000,
  "single.signature.pack3": 392_000,
  "single.signature.mini1": 85_000,
  "single.reguler.pack1": 125_000,
  "single.reguler.pack3": 352_000,
  "single.reguler.mini1": 70_000,
  "houseblend.bold.mini1": 45_000,
  "houseblend.bold.pack1": 80_000,
  "houseblend.bold.kg": 320_000,
  "houseblend.bold.kg.promo": 300_000,
  "houseblend.bright.mini1": 55_000,
  "houseblend.bright.pack1": 95_000,
  "houseblend.bright.kg": 400_000,
  "houseblend.bright.kg.promo": 380_000,
  "houseblend.full-robusta": 180_000,
  "houseblend.full-robusta.half": 100_000,
};

const STOK = {
  oelbiteno: "available",
  abmisibil: "available",
  sabin: "available",
  pyramid: "available",
  palimping: "available",
  kerinci: "available",
  "pondok-baru": "available",
  sindoro: "available",
  bold: "available",
  bright: "available",
  "full-robusta": "available",
};

const good = (overrides = {}) => ({
  harga: { ...HARGA },
  stok: { ...STOK },
  ...overrides,
});

const failsWith = (payload, pattern) => {
  const problems = validateCatalogPayload(payload);
  assert.ok(
    problems.some((problem) => pattern.test(problem)),
    `tidak ada masalah yang cocok ${pattern}. Didapat: ${JSON.stringify(problems)}`,
  );
};

check("KD-08: data sheet yang sehat diterima tanpa keluhan", () => {
  assert.deepEqual(validateCatalogPayload(good()), []);
});

/* ------------------------------------------------------------------ */
/* Tab hilang versus tab kosong                                        */
/* ------------------------------------------------------------------ */

check("KD-08: tab yang hilang ditolak, satu per satu", () => {
  failsWith(good({ harga: null }), /Tab "harga" tidak ditemukan/);
  failsWith(good({ stok: null }), /Tab "stok" tidak ditemukan/);
});

check("KD-08: tab tambahan di sheet diabaikan, bukan ikut diterbitkan", () => {
  // Seluruh produk situs berasal dari `assets/brand/Kopi from heart.xlsx`.
  // Lini "Katalog Kopi 100 gram" dari poster dihapus 9 September 2026, dan
  // tab `katalog100` yang mungkin masih tertinggal di spreadsheet owner tidak
  // boleh punya efek apa pun.
  const problems = validateCatalogPayload(
    good({ picks: [{ slug: "lawu", name: "Lawu", price: 65_000 }] }),
  );
  assert.deepEqual(problems, []);
});

check("KD-08: jawaban rusak sama sekali tetap ditolak, bukan melempar", () => {
  for (const payload of [null, undefined, "teks", 42, {}]) {
    const problems = validateCatalogPayload(payload);
    assert.ok(problems.length > 0, `${JSON.stringify(payload)} lolos gerbang`);
  }
});

/* ------------------------------------------------------------------ */
/* Harga — tempat kesalahan paling mahal                               */
/* ------------------------------------------------------------------ */

check("KD-08: harga yang hilang ditolak, bukan diisi nol", () => {
  const payload = good();
  delete payload.harga["houseblend.bold.kg"];
  failsWith(payload, /houseblend\.bold\.kg" tidak ada/);
});

check("KD-08: salah ketik jumlah nol tertangkap di kedua arah", () => {
  // Rp1.250.000 dan Rp12.500 sama-sama bilangan bulat positif yang sah, jadi
  // pemeriksaan bilangan bulat saja tidak akan pernah melihat keduanya.
  failsWith(
    good({ harga: { ...HARGA, "single.signature.pack1": 1_250 } }),
    /di luar batas wajar/,
  );
  failsWith(
    good({ harga: { ...HARGA, "single.signature.pack1": 12_500_000 } }),
    /di luar batas wajar/,
  );
});

check("KD-08: harga pecahan, nol, dan negatif ditolak (BR-03)", () => {
  for (const price of [125_000.5, 0, -125_000]) {
    failsWith(
      good({ harga: { ...HARGA, "single.reguler.pack1": price } }),
      /di luar batas wajar/,
    );
  }
});

check("KD-08: kunci harga yang salah ketik dilaporkan, bukan diabaikan", () => {
  // Diabaikan diam-diam berarti owner mengubah harga, melihat sinkronisasi
  // sukses, dan situs tetap menayangkan angka lama.
  failsWith(
    good({ harga: { ...HARGA, "houseblend.bold.kg2": 210_000 } }),
    /tidak dikenali kode/,
  );
});

/* ------------------------------------------------------------------ */
/* Stok                                                                */
/* ------------------------------------------------------------------ */

check("KD-08: status stok yang hilang atau tidak dikenal ditolak", () => {
  const missing = good();
  delete missing.stok.abmisibil;
  failsWith(missing, /Status stok "abmisibil" tidak ada/);

  failsWith(
    good({ stok: { ...STOK, abmisibil: "habis" } }),
    /hanya boleh available atau out-of-stock/,
  );
});

/* ------------------------------------------------------------------ */
/* Slug stok opsional — lima single origin baru (30 Nov 2026)          */
/* ------------------------------------------------------------------ */

const BARU = [
  "gunung-tilu",
  "manglayang-honey",
  "yellow-bourbon",
  "solok-honey-wash",
  "blueberry-infused",
  "peach-infused",
  "guava-infused",
];

check("Stok opsional: sheet TANPA baris kelima biji baru tetap diterima", () => {
  // Inilah keadaan sheet saat PR ini digabung. Sinkronisasi malam tidak boleh
  // merah hanya karena owner belum sempat menambah lima baris.
  assert.deepEqual(validateCatalogPayload(good()), []);
});

check("Stok opsional: sheet DENGAN baris kelima biji baru juga diterima", () => {
  const stok = { ...STOK, ...Object.fromEntries(BARU.map((s) => [s, "available"])) };
  stok["yellow-bourbon"] = "out-of-stock";
  assert.deepEqual(validateCatalogPayload(good({ stok })), []);
});

check("Stok opsional: status salah ketik pada biji baru tetap ditolak", () => {
  failsWith(
    good({ stok: { ...STOK, "gunung-tilu": "habis" } }),
    /"gunung-tilu" bernilai "habis"/,
  );
});

check("Stok: slug yang benar-benar asing tetap ditolak", () => {
  failsWith(
    good({ stok: { ...STOK, "gunung-tiluu": "available" } }),
    /Slug "gunung-tiluu" di tab "stok" tidak dikenali kode/,
  );
});

check("Stok opsional: baris yang tidak ada TIDAK ditulis sebagai undefined", () => {
  const previous = readFileSync(
    join(import.meta.dirname, "..", "src", "data", "managed.generated.ts"),
    "utf8",
  );
  const tanpa = render(HARGA, STOK, previous);
  // Hanya blok stok: di bawah blok data ada helper yang sah menyebut `undefined`.
  const stokMulai = tanpa.indexOf("stok: {");
  const stokBlok = tanpa.slice(stokMulai, tanpa.indexOf("\n};", stokMulai));
  assert.ok(!/undefined/.test(stokBlok), "slug opsional tertulis undefined");
  for (const slug of BARU) {
    assert.ok(!tanpa.includes(`"${slug}":`), `${slug} tertulis padahal tidak ada di sheet`);
  }

  const dengan = render(HARGA, { ...STOK, "solok-honey-wash": "out-of-stock" }, previous);
  assert.ok(
    dengan.includes(`"solok-honey-wash": "out-of-stock",`),
    "status biji baru dari sheet tidak ditulis",
  );
});

check("Stok: setiap managedStatus() di products.ts dikenali sinkronisasi", () => {
  // Slug yang dipakai kode tetapi tidak dikenal skrip berarti owner tidak bisa
  // menandainya kosong: barisnya di sheet akan ditolak sebagai slug asing.
  const products = readFileSync(
    join(import.meta.dirname, "..", "src", "data", "products.ts"),
    "utf8",
  );
  const used = [...products.matchAll(/managedStatus\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 16, `hanya ${used.length} managedStatus ditemukan`);
  const missing = used.filter((slug) => !KNOWN_STOCK_SLUGS.includes(slug));
  assert.deepEqual(missing, [], `slug dipakai products.ts tapi tidak dikenal sync: ${missing.join(", ")}`);
});

/* ------------------------------------------------------------------ */
/* Harga 200 gr per biji, opsional (owner, 30 Nov 2026)                */
/* ------------------------------------------------------------------ */

const BLUEBERRY = "single.blueberry-infused.pack1";

check("Harga per biji: sheet TANPA baris harga khusus tetap diterima", () => {
  // Keadaan sheet saat PR ini digabung: sinkronisasi malam tidak boleh merah.
  assert.deepEqual(validateCatalogPayload(good()), []);
});

check("Harga per biji: sheet DENGAN baris harga khusus diterima", () => {
  assert.deepEqual(
    validateCatalogPayload(good({ harga: { ...HARGA, [BLUEBERRY]: 170_000 } })),
    [],
  );
  // Setiap single origin boleh diberi harga khusus, bukan hanya Blueberry.
  const semua = Object.fromEntries(OPTIONAL_PRICE_KEYS.map((key) => [key, 160_000]));
  assert.deepEqual(validateCatalogPayload(good({ harga: { ...HARGA, ...semua } })), []);
});

check("Harga per biji: batas wajar yang sama berlaku", () => {
  for (const price of [17_000_000, 1_700, 0, -170_000, 170_000.5]) {
    failsWith(
      good({ harga: { ...HARGA, [BLUEBERRY]: price } }),
      /"single\.blueberry-infused\.pack1" bernilai .* di luar batas wajar/,
    );
  }
});

check("Harga per biji: slug asing, lini houseblend, dan ukuran lain ditolak", () => {
  for (const key of [
    "single.blueberry-infusedd.pack1", // salah ketik slug
    "single.bold.pack1", // houseblend bukan single origin
    "single.blueberry-infused.pack3", // hanya 200 gr yang boleh per biji
    "single.blueberry-infused.mini1",
  ]) {
    failsWith(
      good({ harga: { ...HARGA, [key]: 170_000 } }),
      new RegExp(`Kunci harga "${key.replaceAll(".", "\\.")}" tidak dikenali kode`),
    );
  }
});

check("Harga per biji: ditulis bila ada di sheet, dilewati bila tidak", () => {
  const previous = readFileSync(
    join(import.meta.dirname, "..", "src", "data", "managed.generated.ts"),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const tanpa = render(HARGA, STOK, previous);
  const hargaBlok = (text) => text.slice(text.indexOf("harga: {"), text.indexOf("stok: {"));
  assert.ok(!/undefined/.test(hargaBlok(tanpa)), "harga opsional tertulis undefined");
  for (const key of OPTIONAL_PRICE_KEYS) {
    assert.ok(!tanpa.includes(`"${key}":`), `${key} tertulis padahal tidak ada di sheet`);
  }

  const dengan = render({ ...HARGA, [BLUEBERRY]: 170_000 }, STOK, previous);
  assert.ok(
    hargaBlok(dengan).includes(`"${BLUEBERRY}": 170000,`),
    "harga khusus dari sheet tidak ditulis ke blok harga",
  );
});

check("Harga per biji: slug single origin sinkronisasi = single origin di katalog", () => {
  // Biji baru di products.ts yang tidak dikenal sync tidak bisa diberi harga
  // khusus: barisnya di sheet akan ditolak. Biji yang dikenal sync tetapi
  // tidak ada di katalog berarti daftar ini basi.
  const { singleOriginProducts } = catalogModule;
  assert.deepEqual(
    [...SINGLE_ORIGIN_SLUGS].sort(),
    singleOriginProducts.map((product) => product.slug).sort(),
  );
});

check("KD-08: setiap managedPrice() di products.ts punya kunci wajib", () => {
  // Kunci yang dipakai kode tetapi tidak diwajibkan skrip akan lolos
  // sinkronisasi lalu MENGGAGALKAN BUILD — gagal di tempat yang salah, jauh
  // dari sebabnya.
  const products = readFileSync(
    join(import.meta.dirname, "..", "src", "data", "products.ts"),
    "utf8",
  );
  const used = [...products.matchAll(/managedPrice\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 13, `hanya ${used.length} managedPrice ditemukan`);

  const sync = readFileSync(
    join(import.meta.dirname, "sync-katalog.mjs"),
    "utf8",
  );
  const missing = used.filter((key) => !sync.includes(`"${key}"`));
  assert.deepEqual(
    missing,
    [],
    `kunci dipakai products.ts tapi tidak diwajibkan sync: ${missing.join(", ")}`,
  );
});

check("KD-08: berkas hasil sinkronisasi menyatakan dirinya tidak boleh disunting", () => {
  const generated = readFileSync(
    join(import.meta.dirname, "..", "src", "data", "managed.generated.ts"),
    "utf8",
  );
  assert.ok(
    /JANGAN DISUNTING TANGAN/.test(generated),
    "peringatan hilang; suntingan tangan akan lenyap tanpa jejak",
  );
});

summary("Sinkronisasi katalog");
