import { api } from "../api.js";
import { bertanda, esc, gramUkuran, hitungKas, parseRupiah, pesanGalat, rupiah, stokKiloan, varianKemasBawaan } from "../lib.js";
import { nav, toast, topbar } from "../ui.js";

const KATEGORI = ["Kopi", "Peralatan & kemasan", "Lainnya"];
const STATUS_PO = ["Dalam proses", "Berjalan", "Habis terjual"];
const SATUAN_PO = ["pcs", "kg"];
const angkaID = (n) => Number(n).toLocaleString("id-ID");
const TAB = [
  ["ringkasan", "Ringkasan"],
  ["belanja", "Belanja"],
  ["setoran", "Setoran"],
  ["talangan", "Talangan"],
  ["kiloan", "Kiloan"],
];
const JENIS_KG = [["opname", "Opname"], ["masuk", "Masuk"], ["keluar", "Keluar"], ["kemas", "Dikemas jadi bungkus"]];
const kg = (gram) => `${angkaID(gram / 1000)} kg`;

const hariIni = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const tgl = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "");
const opsi = (list, pilih) =>
  list.map((v) => `<option value="${esc(v)}"${v === pilih ? " selected" : ""}>${esc(v)}</option>`).join("");
const pillStatus = (s) =>
  `<span class="pill ${s === "Lunas" ? "lunas" : s === "Kurang setor" ? "kurang" : "balik"}">${esc(s)}</span>`;

function kv(baris) {
  return `<dl class="kv">${baris
    .map(([k, v, tot]) => `<dt${tot ? ' class="tot"' : ""}>${esc(k)}</dt><dd${tot ? ' class="tot"' : ""}>${esc(v)}</dd>`)
    .join("")}</dl>`;
}

function hapusBtn(tabel, id, label) {
  return `<button type="button" class="btn icon outline x" data-hapus="${tabel}:${id}" aria-label="Hapus ${esc(label)}">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>`;
}

function tabRingkasan(d, k) {
  return `
    <div class="card tile"><span class="k">Uang di tangan</span><span class="v" id="k-uang" style="font-size:30px">${rupiah(k.uang)}</span>
      <span class="small">Setoran + penjualan − belanja dari kas − talangan yang sudah dikembalikan</span></div>
    <div class="grid2">
      <div class="card tile"><span class="k">Saldo usaha</span><span class="v" id="k-saldo">${bertanda(k.saldo)}</span><span class="small">Setelah semua talangan balik</span></div>
      <div class="card tile"><span class="k">Penjualan</span><span class="v" id="k-jual">${rupiah(k.jual)}</span><span class="small">${k.jualCount} transaksi</span></div>
      <div class="card tile"><span class="k">Belanja usaha</span><span class="v" id="k-usaha">${rupiah(k.usaha)}</span><span class="small">Belanja bersama</span></div>
      <div class="card tile"><span class="k">Modal pemodal</span><span class="v" id="k-modal">${rupiah(k.modalTotal)}</span><span class="small">${d.pemodal.length} pemodal</span></div>
    </div>

    <section class="stack"><span class="eyebrow">Posisi tiap pemodal</span>
      <div class="list" id="k-rekap">${k.rekap
        .map(
          (r) => `<div class="stack" style="gap:4px">
            <div class="row" style="justify-content:space-between"><b>${esc(r.nama)}</b>
              <span class="row" style="gap:8px"><b class="num">${r.selisih ? bertanda(r.selisih) : "Rp0"}</b>${pillStatus(r.status)}</span></div>
            <span class="small">Modal ${rupiah(r.modal)}${r.pribadi ? ` + kopi pribadi ${rupiah(r.pribadi)}` : ""} · setor ${rupiah(r.setor)} · talangan ${rupiah(r.talangan)} · dikembalikan ${rupiah(r.kembali)}</span>
          </div>`,
        )
        .join("")}</div>
      <p class="small" style="margin:0">Plus = talangan yang belum dikembalikan ke orang itu. Minus = kurang setor.</p>
    </section>

    <section class="card stack" style="gap:10px"><span class="eyebrow">Penjualan dan belanja</span>
      ${kv([
        [`Penjualan (${k.jualCount} transaksi)`, rupiah(k.jual)],
        ["Belanja kopi", rupiah(k.kopiTotal)],
        ["Belanja peralatan & kemasan", rupiah(k.alat)],
        ["Total belanja", rupiah(k.totalBelanja), true],
        ["Kopi pribadi (dibayar sendiri)", rupiah(k.pribadi)],
        ["Belanja usaha", rupiah(k.usaha), true],
      ])}</section>

    <section class="card stack" style="gap:10px"><span class="eyebrow">Stok awal + batch 1</span>
      ${kv([
        ["Modal kopi stok awal + batch 1", rupiah(k.kopi1)],
        ["Penjualan tercatat", rupiah(k.jual)],
        ["Untung kotor stok awal + batch 1", bertanda(k.untungKotor1), true],
        ["Kopi batch lain (belum habis)", rupiah(k.stok2)],
        ["Peralatan & kemasan (aset)", rupiah(k.alat)],
      ])}</section>

    <section class="stack"><span class="eyebrow">Daftar PO</span>
      <div class="box"><table><thead><tr><th scope="col">Batch</th><th scope="col" class="r">Berat</th><th scope="col" class="r">Belanja</th><th scope="col" style="padding-left:8px">Status</th></tr></thead>
      <tbody>${k.po
        .map(
          (p) => `<tr><td>Batch ${esc(p.batch)}</td><td class="r">${p.kg == null ? "–" : `${angkaID(p.kg)} kg`}</td><td class="r">${rupiah(p.belanja)}</td>
          <td style="padding-left:8px"><select class="input" style="min-height:44px;padding:0 26px 0 6px;font-size:14px" data-po="${esc(p.batch)}" aria-label="Status batch ${esc(p.batch)}">${opsi(STATUS_PO, p.status)}</select></td></tr>
          ${d.poItem
            .filter((i) => i.batch === p.batch)
            .map(
              (i) => `<tr><td colspan="3" class="small" style="padding-left:16px">${esc(i.beans)} · ${angkaID(i.qty)} ${esc(i.satuan)}</td>
              <td style="padding-left:8px">${hapusBtn("po_item", i.id, `${i.beans} batch ${p.batch}`)}</td></tr>`,
            )
            .join("")}`,
        )
        .join("")}</tbody></table></div>
      <form class="row" id="f-po" style="gap:8px" novalidate>
        <input class="input" name="batch" maxlength="20" placeholder="Batch" aria-label="Batch baru" style="width:96px">
        <input class="input" name="kg" inputmode="decimal" placeholder="kg (opsional)" aria-label="Berat (kg), opsional" style="width:120px">
        <button class="btn small" type="submit">Tambah PO</button></form>
      ${k.po.length ? `<form class="row" id="f-po-item" style="gap:8px;flex-wrap:wrap" novalidate>
        <select class="input" name="batch" aria-label="Batch" style="width:110px">${opsi(k.po.map((p) => p.batch), k.po[k.po.length - 1].batch)}</select>
        <input class="input" name="beans" maxlength="60" placeholder="Beans" aria-label="Nama beans" style="flex:1;min-width:140px">
        <input class="input" name="qty" inputmode="decimal" placeholder="Qty" aria-label="Jumlah" style="width:72px">
        <select class="input" name="satuan" aria-label="Satuan" style="width:80px">${opsi(SATUAN_PO, "pcs")}</select>
        <button class="btn small" type="submit">Tambah beans</button></form>` : ""}
    </section>

    <section class="stack"><span class="eyebrow">Penjualan terakhir</span>
      <div class="list">${d.penjualan
        .slice(0, 10)
        .map(
          (p) => `<div class="row" style="justify-content:space-between;align-items:flex-start;font-size:13px">
            <span class="grow">${esc(p.catatan ?? "Dicatat lewat app")}<br><span class="small">${esc(new Date(p.waktu).toLocaleDateString("id-ID", { day: "numeric", month: "short" }))}</span></span>
            <b class="num">${rupiah(p.uang_diterima)}</b></div>`,
        )
        .join("")}</div>
    </section>`;
}

function tabBelanja(d, k) {
  const pemodal = d.pemodal.map((p) => p.nama);
  return `
    <form class="card stack" id="f-belanja" style="gap:10px" novalidate>
      <span class="eyebrow">Catat belanja</span>
      <div class="field"><label class="lbl" for="b-item">Barang</label><input class="input" id="b-item" name="item" maxlength="120" placeholder="mis. House Blend Bright Arabica"></div>
      <div class="grid2">
        <div class="field"><label class="lbl" for="b-tgl">Tanggal</label><input class="input" id="b-tgl" name="tanggal" type="date" value="${hariIni()}"></div>
        <div class="field"><label class="lbl" for="b-kat">Kategori</label><select class="input" id="b-kat" name="kategori">${opsi(KATEGORI, "Kopi")}</select></div>
        <div class="field"><label class="lbl" for="b-qty">Qty</label><input class="input" id="b-qty" name="qty" inputmode="numeric" value="1"></div>
        <div class="field"><label class="lbl" for="b-harga">Harga satuan</label><input class="input" id="b-harga" name="harga" inputmode="numeric" placeholder="Rp0"></div>
        <div class="field"><label class="lbl" for="b-oleh">Dibayar oleh</label><select class="input" id="b-oleh" name="dibayar_oleh">${opsi(["Kas", ...pemodal], "Kas")}</select></div>
        <div class="field"><label class="lbl" for="b-untuk">Untuk</label><select class="input" id="b-untuk" name="dibebankan_ke">${opsi(["Bersama", ...pemodal], "Bersama")}</select></div>
        <div class="field"><label class="lbl" for="b-sumber">Sumber</label><input class="input" id="b-sumber" name="sumber" maxlength="120" placeholder="Toko / invoice"></div>
        <div class="field"><label class="lbl" for="b-batch">Batch</label><input class="input" id="b-batch" name="batch" maxlength="20" placeholder="mis. 3"></div>
      </div>
      <div class="field"><label class="lbl" for="b-cat">Catatan <span style="font-weight:400;color:var(--muted)">(opsional)</span></label><input class="input" id="b-cat" name="catatan" maxlength="200"></div>
      <p class="small" style="margin:0">"Dibayar oleh" selain Kas dihitung sebagai talangan orang itu. "Untuk" selain Bersama dihitung sebagai kopi pribadi.</p>
      <button class="btn" type="submit">Simpan belanja</button>
    </form>

    <section class="stack"><span class="eyebrow">Belanja per kelompok</span>
      <div class="box"><table><thead><tr><th scope="col">Kelompok</th><th scope="col" class="r">Jumlah</th></tr></thead>
      <tbody>${k.grup.map((g) => `<tr><td>${esc(g.kelompok)}</td><td class="r">${rupiah(g.jumlah)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total</td><td class="r">${rupiah(k.totalBelanja)}</td></tr></tfoot></table></div></section>

    <section class="stack"><span class="eyebrow">Semua belanja (${d.belanja.length})</span>
      <div class="list">${d.belanja
        .map(
          (b) => `<div class="entry"><span><b>${esc(b.item)}</b>${b.catatan ? ` (${esc(b.catatan)})` : ""}</span>${hapusBtn("belanja", b.id, b.item)}
            <span class="small">${b.qty} × ${rupiah(b.harga)} = <b>${rupiah(b.jumlah)}</b> · ${esc(b.dibayar_oleh)}${b.dibebankan_ke !== "Bersama" ? ` · untuk ${esc(b.dibebankan_ke)}` : ""}${b.batch ? ` · batch ${esc(b.batch === "0" ? "awal" : b.batch)}` : ""}${b.tanggal ? ` · ${tgl(b.tanggal)}` : ""}</span></div>`,
        )
        .join("")}</div></section>`;
}

function tabSetoran(d) {
  return `
    <form class="card stack" id="f-setoran" style="gap:10px" novalidate>
      <span class="eyebrow">Catat setoran modal</span>
      <div class="grid2">
        <div class="field"><label class="lbl" for="s-nama">Pemodal</label><select class="input" id="s-nama" name="nama">${opsi(d.pemodal.map((p) => p.nama))}</select></div>
        <div class="field"><label class="lbl" for="s-jml">Jumlah</label><input class="input" id="s-jml" name="jumlah" inputmode="numeric" placeholder="Rp0"></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="lbl" for="s-tgl">Tanggal</label><input class="input" id="s-tgl" name="tanggal" type="date" value="${hariIni()}"></div>
        <div class="field"><label class="lbl" for="s-ket">Keterangan</label><input class="input" id="s-ket" name="keterangan" maxlength="200"></div>
      </div>
      <button class="btn" type="submit">Simpan setoran</button>
    </form>
    <section class="stack"><span class="eyebrow">Semua setoran (${d.setoran.length})</span>
      <div class="list">${d.setoran
        .map(
          (s) => `<div class="entry"><span><b>${esc(s.nama)}</b> · ${rupiah(s.jumlah)}</span>${hapusBtn("setoran", s.id, `setoran ${s.nama}`)}
            <span class="small">${esc(s.keterangan ?? "")}${s.tanggal ? ` · ${tgl(s.tanggal)}` : ""}</span></div>`,
        )
        .join("")}</div></section>
    <section class="stack"><span class="eyebrow">Pemodal dan modal per orang</span>
      <div class="list">${d.pemodal
        .map(
          (p) => `<div class="row" style="justify-content:space-between;gap:8px"><b class="grow">${esc(p.nama)}</b>
            <input class="input r" style="width:132px;min-height:44px" inputmode="numeric" value="${p.modal.toLocaleString("id-ID")}" data-modal="${esc(p.nama)}" aria-label="Modal ${esc(p.nama)}"></div>`,
        )
        .join("")}</div>
      <form class="row" id="f-pemodal" style="gap:8px" novalidate>
        <input class="input grow" name="nama" maxlength="40" placeholder="Nama pemodal baru" aria-label="Nama pemodal baru">
        <button class="btn small" type="submit">Tambah</button></form>
      <p class="small" style="margin:0">Pemodal juga diundang sebagai Owner di menu Atur supaya bisa melihat Kas.</p>
    </section>`;
}

function tabTalangan(d, k) {
  const belum = k.rekap.filter((r) => r.selisih > 0);
  return `
    <section class="stack"><span class="eyebrow">Talangan yang belum balik</span>
      ${
        belum.length
          ? `<div class="list">${belum
              .map((r) => `<div class="row" style="justify-content:space-between"><b>${esc(r.nama)}</b><b class="num">${rupiah(r.selisih)}</b></div>`)
              .join("")}</div>`
          : `<p class="small">Semua talangan sudah dikembalikan.</p>`
      }
    </section>
    <form class="card stack" id="f-kembali" style="gap:10px" novalidate>
      <span class="eyebrow">Catat pengembalian talangan</span>
      <div class="grid2">
        <div class="field"><label class="lbl" for="t-nama">Kepada</label><select class="input" id="t-nama" name="nama">${opsi(
          d.pemodal.map((p) => p.nama),
          belum[0]?.nama,
        )}</select></div>
        <div class="field"><label class="lbl" for="t-jml">Jumlah</label><input class="input" id="t-jml" name="jumlah" inputmode="numeric" placeholder="Rp0"></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="lbl" for="t-tgl">Tanggal</label><input class="input" id="t-tgl" name="tanggal" type="date" value="${hariIni()}"></div>
        <div class="field"><label class="lbl" for="t-ket">Keterangan</label><input class="input" id="t-ket" name="keterangan" maxlength="200"></div>
      </div>
      <button class="btn" type="submit">Simpan pengembalian</button>
    </form>
    <section class="stack"><span class="eyebrow">Semua pengembalian (${d.pengembalian.length})</span>
      <div class="list">${d.pengembalian
        .map(
          (t) => `<div class="entry"><span><b>${esc(t.nama)}</b> · ${rupiah(t.jumlah)}</span>${hapusBtn("pengembalian", t.id, `pengembalian ${t.nama}`)}
            <span class="small">${esc(t.keterangan ?? "")}${t.tanggal ? ` · ${tgl(t.tanggal)}` : ""}</span></div>`,
        )
        .join("")}</div></section>`;
}

function tabKiloan(d) {
  const stok = stokKiloan(d.stokKg);
  return `
    <section class="stack"><span class="eyebrow">Stok kiloan sekarang</span>
      ${stok.length ? `<div class="box"><table><thead><tr><th scope="col">Beans</th><th scope="col" class="r">Stok</th><th scope="col" style="padding-left:8px">Opname</th></tr></thead>
        <tbody>${stok.map((s) => `<tr><td>${esc(s.beans)}</td><td class="r num">${kg(s.gram)}</td><td class="small" style="padding-left:8px">${s.opname ? tgl(s.opname) : "belum"}</td></tr>`).join("")}</tbody></table></div>`
        : '<p class="small" style="margin:0">Belum ada catatan. Mulai dengan opname: isi berat yang ada sekarang.</p>'}
      <p class="small" style="margin:0">Stok = opname terakhir + masuk − keluar sesudahnya. Bungkus 100/200 gr tetap dihitung di Ringkasan.</p>
    </section>
    <form class="card stack" id="f-kg" style="gap:10px" novalidate>
      <span class="eyebrow">Catat stok kiloan</span>
      <div class="grid2">
        <div class="field"><label class="lbl" for="g-beans">Beans</label>${
          // Pilih dari beans kiloan yang sudah ada; "Beans baru" membuka kolom nama (owner, 30 Nov 2026).
          stok.length
            ? `<select class="input" id="g-beans" name="beans">${stok.map((s) => `<option value="${esc(s.beans)}">${esc(s.beans)}</option>`).join("")}<option value="">+ Beans baru…</option></select>
          <input class="input" id="g-beans-baru" name="beansBaru" maxlength="60" placeholder="Nama beans baru" aria-label="Nama beans baru" hidden>`
            : '<input class="input" id="g-beans" name="beans" maxlength="60" placeholder="mis. Full Arabika">'
        }</div>
        <div class="field"><label class="lbl" for="g-jenis">Jenis</label><select class="input" id="g-jenis" name="jenis">${JENIS_KG.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></div>
      </div>
      <div class="grid2" id="g-kemas" hidden>
        <div class="field"><label class="lbl" for="g-varian">Jadi bungkus</label><select class="input" id="g-varian" name="kode">${d.varian
          .filter((v) => v.aktif && gramUkuran(v.ukuran) && /^(BOLD|BRIGHT|FULL ARABIKA)$/i.test(v.jenis))
          .map((v) => `<option value="${esc(v.kode)}"${v.kode === varianKemasBawaan(stok[0]?.beans ?? "", d.varian) ? " selected" : ""}>${esc(`${v.jenis} · ${v.ukuran}`)}</option>`)
          .join("")}</select></div>
        <div class="field"><label class="lbl" for="g-jml">Jumlah bungkus</label><input class="input" id="g-jml" name="jumlah" inputmode="numeric" placeholder="mis. 6"></div>
      </div>
      <div class="grid2">
        <div class="field" id="g-gram-field"><label class="lbl" for="g-gram">Berat (gram)</label><input class="input" id="g-gram" name="gram" inputmode="numeric" placeholder="mis. 3300"></div>
        <div class="field"><label class="lbl" for="g-tgl">Tanggal</label><input class="input" id="g-tgl" name="tanggal" type="date" value="${hariIni()}"></div>
      </div>
      <div class="field" id="g-uang-field"><label class="lbl" for="g-uang">Uang diterima <span style="font-weight:400;color:var(--muted)">(hanya kalau keluar karena dijual)</span></label><input class="input" id="g-uang" name="uang" inputmode="numeric" placeholder="Rp0"></div>
      <div class="field"><label class="lbl" for="g-cat">Catatan <span style="font-weight:400;color:var(--muted)">(opsional)</span></label><input class="input" id="g-cat" name="catatan" maxlength="200" placeholder="mis. dikemas 200 gr, kopi pribadi"></div>
      <p class="small" style="margin:0">Uang diterima diisi: tercatat juga sebagai penjualan di Kas.</p>
      <button class="btn" type="submit">Simpan</button>
    </form>
    <section class="stack"><span class="eyebrow">Semua catatan kiloan (${d.stokKg.length})</span>
      <div class="list">${d.stokKg
        .map(
          (r) => `<div class="entry"><span><b>${esc(r.beans)}</b> · ${r.jenis === "opname" ? "opname" : r.jenis === "masuk" ? "+" : "−"}${r.jenis === "opname" ? " " : ""}${kg(r.gram)}</span>${hapusBtn("stok_kg", r.id, `catatan kiloan ${r.beans}`)}
            <span class="small">${esc(r.catatan ?? "")}${r.catatan ? " · " : ""}${tgl(r.tanggal)}</span></div>`,
        )
        .join("")}</div></section>`;
}

export function layarKas(ctx) {
  let tab = "ringkasan";
  let data = null;

  return {
    html: `<main class="screen">
      ${topbar(ctx)}
      <div class="stack" style="gap:4px"><span class="eyebrow">Owner</span><h1>Kas</h1></div>
      <div class="tabs chips" role="group" aria-label="Bagian kas">${TAB.map(
        ([id, label]) => `<button type="button" class="chip" data-tab="${id}" aria-pressed="${id === tab}">${label}</button>`,
      ).join("")}</div>
      <div class="stack" id="isi" style="gap:16px"><p class="small">Memuat…</p></div>
    </main>${nav("owner", "#/owner/kas")}`,
    async mount(root) {
      const isi = root.querySelector("#isi");
      const render = () => {
        const k = hitungKas(data);
        root.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
        isi.innerHTML =
          tab === "ringkasan" ? tabRingkasan(data, k)
          : tab === "belanja" ? tabBelanja(data, k)
          : tab === "setoran" ? tabSetoran(data)
          : tab === "kiloan" ? tabKiloan(data)
          : tabTalangan(data, k);
      };
      const muat = async () => {
        data = await api.kas();
        render();
      };
      const gagal = (ex) => toast(pesanGalat(ex), { bad: true });
      const teks = (v) => (String(v ?? "").trim() || null);

      root.addEventListener("click", async (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.dataset.tab) {
          tab = t.dataset.tab;
          render();
        }
        if (t.dataset.hapus) {
          const [tabel, id] = t.dataset.hapus.split(":");
          if (!window.confirm("Hapus catatan ini? Tidak bisa dibatalkan.")) return;
          try {
            await api.hapus(tabel, Number(id));
            await muat();
            toast("Dihapus.");
          } catch (ex) {
            gagal(ex);
          }
        }
      });

      root.addEventListener("change", async (e) => {
        if (e.target.id === "g-beans") {
          const baru = root.querySelector("#g-beans-baru");
          if (baru) baru.hidden = e.target.value !== "";
          const kode = varianKemasBawaan(e.target.value, data.varian);
          if (kode) root.querySelector("#g-varian").value = kode;
          return;
        }
        if (e.target.id === "g-jenis") {
          // Dikemas: berat dihitung dari jumlah bungkus x ukuran, tanpa uang.
          const kemas = e.target.value === "kemas";
          root.querySelector("#g-kemas").hidden = !kemas;
          root.querySelector("#g-gram-field").hidden = kemas;
          root.querySelector("#g-uang-field").hidden = kemas;
          return;
        }
        try {
          if (e.target.dataset.po) {
            await api.ubah("po", "batch", e.target.dataset.po, { status: e.target.value });
            await muat();
            toast("Status PO disimpan.");
          }
          if (e.target.dataset.modal) {
            const modal = parseRupiah(e.target.value);
            if (modal === null) throw new Error("Modal harus berupa angka.");
            await api.ubah("pemodal", "nama", e.target.dataset.modal, { modal });
            await muat();
            toast("Modal disimpan.");
          }
        } catch (ex) {
          gagal(ex);
          await muat();
        }
      });

      root.addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.target;
        const btn = f.querySelector("button[type=submit]");
        btn.disabled = true;
        let pesan = "Disimpan.";
        try {
          if (f.id === "f-belanja") {
            const harga = parseRupiah(f.harga.value);
            const qty = parseRupiah(f.qty.value);
            if (!teks(f.item.value) || harga === null || !qty) throw new Error("Isi barang, qty, dan harga.");
            await api.tambah("belanja", {
              item: teks(f.item.value), tanggal: f.tanggal.value || null, kategori: f.kategori.value, qty, harga,
              dibayar_oleh: f.dibayar_oleh.value, dibebankan_ke: f.dibebankan_ke.value,
              sumber: teks(f.sumber.value), batch: teks(f.batch.value), catatan: teks(f.catatan.value),
            });
            pesan = `Belanja ${rupiah(qty * harga)} disimpan.`;
          }
          if (f.id === "f-setoran" || f.id === "f-kembali") {
            const jumlah = parseRupiah(f.jumlah.value);
            if (!jumlah) throw new Error("Isi jumlah.");
            await api.tambah(f.id === "f-setoran" ? "setoran" : "pengembalian", {
              nama: f.nama.value, jumlah, tanggal: f.tanggal.value || null, keterangan: teks(f.keterangan.value),
            });
            pesan = `${f.id === "f-setoran" ? "Setoran" : "Pengembalian"} ${rupiah(jumlah)} disimpan.`;
          }
          if (f.id === "f-pemodal") {
            if (!teks(f.nama.value)) throw new Error("Isi nama pemodal.");
            await api.tambah("pemodal", { nama: teks(f.nama.value), urutan: data.pemodal.length });
            pesan = "Pemodal ditambahkan.";
          }
          if (f.id === "f-po") {
            const kgTeks = String(f.kg.value).trim();
            const kg = kgTeks ? Number(kgTeks.replace(",", ".")) : null;
            if (!teks(f.batch.value) || (kg !== null && !(kg > 0))) throw new Error("Isi batch; berat (kg) boleh kosong.");
            await api.tambah("po", { batch: teks(f.batch.value), kg, status: "Dalam proses", urutan: data.po.length });
            pesan = "PO ditambahkan.";
          }
          if (f.id === "f-po-item") {
            const qty = Number(String(f.qty.value).replace(",", "."));
            if (!teks(f.beans.value) || !(qty > 0)) throw new Error("Isi nama beans dan jumlahnya.");
            await api.tambah("po_item", {
              batch: f.batch.value, beans: teks(f.beans.value), qty, satuan: f.satuan.value,
              urutan: data.poItem.filter((i) => i.batch === f.batch.value).length,
            });
            pesan = `${teks(f.beans.value)} masuk PO batch ${f.batch.value}.`;
          }
          if (f.id === "f-kg" && f.jenis.value === "kemas") {
            const beans = teks(f.beans.value) ?? teks(f.beansBaru?.value);
            const jumlah = parseRupiah(f.jumlah.value);
            if (!beans || !jumlah || !f.kode.value) throw new Error("Isi beans, varian bungkus, dan jumlah bungkus.");
            const gram = await api.kemasKiloan({ beans, kode: f.kode.value, jumlah, catatan: teks(f.catatan.value), tanggal: f.tanggal.value || null });
            const v = data.varian.find((x) => x.kode === f.kode.value);
            pesan = `${beans}: ${kg(gram)} dikemas jadi ${jumlah} × ${v.jenis} · ${v.ukuran}.`;
          } else if (f.id === "f-kg") {
            const gram = parseRupiah(f.gram.value);
            const uang = parseRupiah(f.uang.value);
            const beans = teks(f.beans.value) ?? teks(f.beansBaru?.value);
            const jenis = f.jenis.value;
            if (!beans || gram === null || (jenis !== "opname" && !gram)) throw new Error("Isi beans dan berat (gram).");
            if (uang && jenis !== "keluar") throw new Error("Uang diterima hanya untuk kopi yang keluar karena dijual.");
            const baris = { beans, gram, catatan: teks(f.catatan.value), tanggal: f.tanggal.value || null };
            if (uang) await api.jualKiloan({ ...baris, uang });
            else await api.tambah("stok_kg", { ...baris, jenis, tanggal: baris.tanggal ?? hariIni() });
            pesan = `${beans}: ${jenis === "opname" ? "opname" : jenis} ${kg(gram)} disimpan${uang ? `, penjualan ${rupiah(uang)}` : ""}.`;
          }
          // Muat ulang dulu, baru beri tahu: angka di layar sudah yang baru saat pesan muncul.
          await muat();
          toast(pesan);
        } catch (ex) {
          gagal(ex);
          btn.disabled = false;
        }
      });

      await muat();
    },
  };
}
