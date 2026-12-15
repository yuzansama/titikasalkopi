"""Ordering for the Telegram bot, following docs/15-kontrak-pesanan-untuk-bot-telegram.md: the same catalog, order
code, WhatsApp message and order book as the web, so an order from the bot looks like one from the web and can be
tracked at /lacak. The web code wins where it differs from the doc (web/src/lib/whatsapp/message.ts, sanitize.ts,
web/src/lib/tracking.ts, web/src/lib/format.ts). No payment here: the buyer sends the message on WhatsApp.

  python bot/order.py    # self-check, no network
"""
import json
import re
import secrets
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import stats

# Apps Script web app of the order book; the same public URL as NEXT_PUBLIC_TRACKING_ENDPOINT in pages.yml.
ENDPOINT = ("https://script.google.com/macros/s/AKfycbwat_rXKbsLHMdF1Dlj7odKBBz23tp0BL2AQqrzUTrWynPrq04eY3njBrHl4HHbD9vKmQ"
            "/exec")
# Fallback while the deployed Apps Script has no ?katalog=1 yet (24 Nov it answered {"found":false}): the file the web
# builds from, written by sync-katalog from the same owner sheet. Prices are never written in the bot.
CATALOG_FILE = "https://raw.githubusercontent.com/yuzansama/titikasalkopi/main/web/src/data/managed.generated.ts"
WA_LINK = "https://wa.me/6285121559488"
LACAK = "https://titikasalkopi.vercel.app/lacak"
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_PATTERN = re.compile(rf"^TAK-\d{{6}}-[{CODE_ALPHABET}]{{4}}$")
WIB = timezone(timedelta(hours=7))   # the VM runs in UTC
WA_MAX_ENCODED_LENGTH = 1500
URI_SAFE = "-_.!~*'()"   # what encodeURIComponent leaves alone
MAX_NOTE, MAX_ITEMS = 200, 200
OPENING = "Halo Titik Asal Kopi, saya ingin memesan:"
SHIPPING = "(Belum termasuk ongkos kirim. Total akhir dikonfirmasi lewat chat.)"
SOURCE = "Dikirim dari bot Telegram"

# What the bot sells by button: the variants of contract section 2. Names and sizes only; prices come from the catalog.
# id: (product, stock slug, variant label, unit, price key, strike-through key or None)
VARIANTS = {
    "bold-100g": ("Houseblend BOLD", "bold", "Kemasan 100 gr", "gram-100", "houseblend.bold.mini1", None),
    "bold-200g": ("Houseblend BOLD", "bold", "Kemasan 200 gr", "pack", "houseblend.bold.pack1", None),
    "bold-1kg": ("Houseblend BOLD", "bold", "Kemasan 1 kg", "kg", "houseblend.bold.kg.promo", "houseblend.bold.kg"),
    "bright-100g": ("Houseblend BRIGHT", "bright", "Kemasan 100 gr", "gram-100", "houseblend.bright.mini1", None),
    "bright-200g": ("Houseblend BRIGHT", "bright", "Kemasan 200 gr", "pack", "houseblend.bright.pack1", None),
    "bright-1kg": ("Houseblend BRIGHT", "bright", "Kemasan 1 kg", "kg", "houseblend.bright.kg.promo",
                   "houseblend.bright.kg"),
}
# Single origin is always offered (owner, 27 Nov 2026): ready when the catalog's stock says "available", else on
# pre-order and marked PO on every line (out-of-stock, or not in the catalog yet = "segera hadir"). Only 200 gr at the
# tier's pack1 price (owner 26 Nov: every single origin Rp150.000 / 200 gr; no 100 gr, no 3-pack). The list is the
# stock app's (stok/supabase/2026-11-26-po-beans-varian.sql, plus Gunung Tilu on sale since 30 Nov); beans not on the
# web catalog take the tier of their region (BR-09: Papua/NTT signature, Sumatera/Jawa reguler).
# slug: (name, tier, region)
BEANS = {
    "oelbiteno": ("Oelbiteno", "signature", "Kupang, NTT"),
    "abmisibil": ("Abmisibil", "signature", "Pegunungan Bintang, Papua"),
    "sabin": ("Sabin", "signature", "Pegunungan Bintang, Papua"),
    "pyramid": ("Pyramid", "signature", "Jayawijaya, Papua"),
    "peneli": ("Peneli", "signature", "Papua"),
    "gn-tiom": ("Gn. Tiom", "signature", "Papua"),
    "palimping": ("Palimping", "reguler", "Garut, Jawa Barat"),
    "gunung-tilu": ("Gunung Tilu", "reguler", "Jawa Barat"),   # not Gn. Tiom: two different coffees
    "kersamanah-anaerob": ("Kersamanah Anaerob", "reguler", "Jawa Barat"),
    "yellow-bourbon": ("Yellow Bourbon", "reguler", "Jawa Barat"),
    "manglayang-honey": ("Manglayang Honey", "reguler", "Jawa Barat"),
    "sindoro": ("Sindoro", "reguler", "Gunung Sindoro, Jawa Tengah"),
    "blueberry-infused": ("Blueberry Infused", "reguler", "Jawa Tengah"),
    "peach-infused": ("Peach Infused", "reguler", "Jawa Tengah"),   # owner, 15 Dec 2026
    "guava-infused": ("Guava Infused", "reguler", "Jawa Tengah"),
    "kerinci": ("Kerinci", "reguler", "Pegunungan Kerinci, Jambi"),
    "solok-honey-wash": ("Solok Honey & Wash", "reguler", "Solok, Sumatera Barat"),
    "pondok-baru": ("Pondok Baru", "reguler", "Bener Meriah, Aceh"),
}
PO = " (pre-order)"
# Beans priced on their own sheet key instead of the tier's (owner, 30 Nov 2026: Blueberry Infused Rp170.000 / 200 gr;
# 15 Dec 2026: Peach and Guava Infused the same).
# Until the key is in the catalog the bean is left off the buttons, never sold at the tier price.
OWN_PRICE = {"blueberry-infused", "peach-infused", "guava-infused"}
for _slug, (_name, _tier, _) in BEANS.items():
    VARIANTS[f"{_slug}-200g"] = (_name, _slug, "Kemasan 200 gr", "pack",
                                 f"single.{_slug if _slug in OWN_PRICE else _tier}.pack1", None)
PAREN = {name: f"Single Origin, {tier.title()}" for name, tier, _ in BEANS.values()}   # web message.ts label
UNITS = {"gram-100": "{} x 100 gr", "pack": "{} pack", "kg": "{} kemasan 1 kg"}
_catalog = {"value": None, "at": 0.0}


def idr(n):
    return "Rp" + f"{n:,}".replace(",", ".")


def valid_catalog(harga, stok):
    """{"harga", "stok"} if every price the buttons need is a positive whole number and no promo is above its
    normal price; else None. A missing catalog is never read as empty or as Rp0 (contract section 2)."""
    if not isinstance(harga, dict) or not isinstance(stok, dict):
        return None
    for _, slug, _, _, key, strike in VARIANTS.values():
        if slug in OWN_PRICE:
            continue   # optional: on_sale() hides the bean while its own price is missing
        for k in filter(None, (key, strike)):
            if not isinstance(harga.get(k), int) or harga[k] <= 0:
                return None
        if strike and harga[key] > harga[strike]:
            return None
    return {"harga": harga, "stok": stok}


def parse_managed(ts):
    """Prices and stock out of managed.generated.ts (`"houseblend.bold.kg": 320_000,`, `bold: "available",`)."""
    harga = {k: int(v.replace("_", "")) for k, v in re.findall(r'"([\w.-]+)":\s*([\d_]+)\s*,', ts)}
    stok = dict(re.findall(r'"?([\w-]+)"?:\s*"(available|out-of-stock)"', ts))
    return valid_catalog(harga, stok)


def catalog():
    """The live catalog (cached 10 min; a failure is retried after 1 min), or None if neither source answers."""
    if time.time() - _catalog["at"] < 600:
        return _catalog["value"]
    cat = None
    try:
        d = json.load(urllib.request.urlopen(f"{ENDPOINT}?katalog=1", timeout=15))
        cat = valid_catalog(d.get("harga"), d.get("stok"))
    except (OSError, ValueError):
        pass
    if cat is None:
        try:
            cat = parse_managed(urllib.request.urlopen(CATALOG_FILE, timeout=15).read().decode("utf-8"))
        except (OSError, ValueError):
            pass
    _catalog.update(value=cat, at=time.time() if cat else time.time() - 540)
    return cat


def on_sale(cat):
    """Variant ids the buttons may offer: single origin always (ready or pre-order) once it has a price, other lines
    only when their stock is "available" (missing slug = available, as on web)."""
    def priced(key):
        return isinstance(cat["harga"].get(key), int) and cat["harga"][key] > 0
    return [v for v, (_, slug, _, _, key, _) in VARIANTS.items() if priced(key)
            and (slug in BEANS or cat["stok"].get(slug, "available") == "available")]


def is_po(cat, slug):
    """A single origin the catalog does not list as available: sold on pre-order."""
    return slug in BEANS and cat["stok"].get(slug) != "available"


def new_code(now=None):
    """TAK-YYMMDD-XXXX: today in WIB plus 4 cryptographically random characters. One per checkout."""
    day = (now or datetime.now(WIB)).astimezone(WIB).strftime("%y%m%d")
    return f"TAK-{day}-{''.join(secrets.choice(CODE_ALPHABET) for _ in range(4))}"


def sanitize_note(raw):
    """As web sanitize.ts: no control characters, no lines that fake the code or source marker, one line, ≤200."""
    raw = "".join(c for c in raw if c in "\t\n\r" or 32 <= ord(c) != 127)
    lines = [ln for ln in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n")
             if not re.match(r"^\s*(kode\s*order\s*:|dikirim\s+dari)", ln, re.I)]
    return re.sub(r"\s{2,}", " ", " ".join(lines)).strip()[:MAX_NOTE]


def lines_of(cart, cat):
    """[(product, variant label, qty text, unit price, line total)] in variant order."""
    out = []
    for vid, qty in cart.items():
        product, slug, label, unit, key, _ = VARIANTS[vid]
        out.append((product, label + (PO if is_po(cat, slug) else ""), UNITS[unit].format(qty), cat["harga"][key],
                    cat["harga"][key] * qty))
    return out


def message(code, lines, note):
    """The WhatsApp order text of web message.ts, shortened on the same ladder when the encoded text is too long."""
    subtotal = sum(ln[4] for ln in lines)

    def full(i, ln):
        return (f"{i}. {ln[0]} ({PAREN.get(ln[0], ln[0])})\n   Varian: {ln[1]}\n   Jumlah: {ln[2]} x {idr(ln[3])}\n"
                f"   Subtotal: {idr(ln[4])}")

    def compact(i, ln):
        return f"{i}. {ln[0]} — {ln[1]} — {ln[2]} x {idr(ln[3])} = {idr(ln[4])}"

    n = len(lines)
    for render, max_lines, note_limit in ((full, n, 200), (compact, n, 200), (compact, n, 80), (compact, 8, 80),
                                          (compact, 4, 60)):
        shown = lines[:max_lines]
        blocks = [OPENING, f"Kode order: {code}",
                  ("\n\n" if render is full else "\n").join(render(i + 1, ln) for i, ln in enumerate(shown))]
        if n > len(shown):
            blocks.append(f"(+{n - len(shown)} item lainnya — rinciannya saya kirim menyusul.)")
        blocks.append(f"Subtotal pesanan: {idr(subtotal)}\n{SHIPPING}")
        if note.strip()[:note_limit]:
            blocks.append(f"Catatan: {note.strip()[:note_limit]}")
        blocks.append(SOURCE)
        text = "\n\n".join(b for b in blocks if b)
        if len(urllib.parse.quote(text, safe=URI_SAFE)) <= WA_MAX_ENCODED_LENGTH:
            break
    return text


def wa_url(text):
    return f"{WA_LINK}?text={urllib.parse.quote(text, safe=URI_SAFE)}"


def record_items(lines):
    """The order book's `items`: product lines only (never the note or anything personal), sheet-safe, ≤200."""
    items = "; ".join(f"{ln[0]} {ln[1]} x{ln[2]}" for ln in lines) + f" = {idr(sum(ln[4] for ln in lines))}"
    return re.sub(r"^[=+\-@]+", "", re.sub(r"\s+", " ", items).strip())[:MAX_ITEMS]


def record(code, last4, items):
    """POST the order to the order book once, in the background; the result is ignored, so a dead endpoint never
    holds up the order (contract section 5). `source` puts the row in the order book's "telegram"
    source with its own daily cap (ops/order-tracker.gs)."""
    if not CODE_PATTERN.match(code):
        return
    body = json.dumps({"code": code, "last4": last4 if re.fullmatch(r"\d{4}", last4 or "") else "",
                       "items": items, "source": "telegram"}).encode()

    def send():
        try:
            req = urllib.request.Request(ENDPOINT, data=body, headers={"Content-Type": "text/plain;charset=UTF-8"})
            reply = urllib.request.urlopen(req, timeout=30).read(100).decode(errors="replace")
            print("order book:", code, reply, flush=True)
            stats.count("orderbook_ok" if '"ok":true' in reply.replace(" ", "") else "orderbook_rejected")
        except OSError as e:
            print("order book failed:", code, type(e).__name__, flush=True)
            stats.count("orderbook_failed")

    threading.Thread(target=send, daemon=True).start()


def _check():
    ts = ('  harga: {\n    "houseblend.bold.mini1": 45_000,\n    "houseblend.bold.pack1": 80_000,\n'
          '    "houseblend.bold.kg": 320_000,\n    "houseblend.bold.kg.promo": 300_000,\n'
          '    "houseblend.bright.mini1": 55_000,\n    "houseblend.bright.pack1": 95_000,\n'
          '    "houseblend.bright.kg": 400_000,\n    "houseblend.bright.kg.promo": 380_000,\n'
          '    "single.signature.pack1": 150_000,\n    "single.reguler.pack1": 150_000,\n  },\n'
          '  stok: {\n    sabin: "out-of-stock",\n    "pondok-baru": "out-of-stock",\n    bold: "available",\n'
          '    bright: "available",\n  },\n')
    cat = parse_managed(ts)
    assert cat["harga"]["houseblend.bold.kg.promo"] == 300_000 and cat["stok"]["pondok-baru"] == "out-of-stock"
    bb = "blueberry-infused-200g"
    own_ids = {f"{s}-200g" for s in OWN_PRICE}   # no own price in this catalog: hidden, never sold at the tier price
    assert on_sale(cat) == [v for v in VARIANTS if v not in own_ids]
    assert on_sale({"harga": cat["harga"], "stok": {"bold": "out-of-stock"}}) == [
        v for v in VARIANTS if "bold" not in v and v not in own_ids]
    own = valid_catalog({**cat["harga"], "single.blueberry-infused.pack1": 170_000}, cat["stok"])
    assert bb in on_sale(own) and lines_of({bb: 1}, own)[0][3] == 170_000
    assert "peach-infused-200g" not in on_sale(own)   # each needs its own key
    assert lines_of({"yellow-bourbon-200g": 1}, own)[0][3] == 150_000   # others keep the tier price
    assert "sabin-200g" in on_sale(cat) and cat["stok"]["sabin"] == "out-of-stock"   # pre-order ignores stock
    assert len(BEANS) == 18 and all(VARIANTS[f"{b}-200g"][4].endswith(".pack1") for b in BEANS)
    so = message("TAK-261124-K7Q2", lines_of({"solok-honey-wash-200g": 2}, cat), "")
    assert "1. Solok Honey & Wash (Single Origin, Reguler)\n   Varian: Kemasan 200 gr (pre-order)\n" in so
    assert "Jumlah: 2 pack x Rp150.000\n   Subtotal: Rp300.000" in so
    ready = {"harga": cat["harga"], "stok": {**cat["stok"], "solok-honey-wash": "available"}}
    assert not is_po(ready, "solok-honey-wash") and is_po(ready, "sabin") and is_po(ready, "gn-tiom")
    assert not is_po(ready, "bold")   # houseblend is never pre-order
    assert lines_of({"solok-honey-wash-200g": 1}, ready)[0][1] == "Kemasan 200 gr"   # ready: no PO mark
    assert "Gn. Tiom (Single Origin, Signature)" in message("TAK-261124-K7Q2", lines_of({"gn-tiom-200g": 1}, cat), "")
    assert parse_managed(ts.replace("300_000", "330_000")) is None           # promo above normal price
    assert parse_managed(ts.replace("    bold: \"available\",\n", "")) is not None
    assert valid_catalog(None, {}) is None and valid_catalog({**cat["harga"], "houseblend.bold.pack1": 0}, {}) is None
    assert idr(1_250_000) == "Rp1.250.000" and idr(45_000) == "Rp45.000"
    code = new_code(datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc))   # 01:30 WIB next day
    assert CODE_PATTERN.match(code) and code.startswith("TAK-261125-"), code
    assert sanitize_note("giling\nuntuk V60\nKode order: TAK-1\x07  ") == "giling untuk V60"
    assert len(sanitize_note("x" * 300)) == 200
    # The contract's own example, byte for byte (section 4, with the bot's source line).
    lines = lines_of({"bold-200g": 2, "bright-100g": 1}, cat)
    assert message("TAK-261124-K7Q2", lines, "giling untuk V60") == (
        "Halo Titik Asal Kopi, saya ingin memesan:\n\nKode order: TAK-261124-K7Q2\n\n"
        "1. Houseblend BOLD (Houseblend BOLD)\n   Varian: Kemasan 200 gr\n   Jumlah: 2 pack x Rp80.000\n"
        "   Subtotal: Rp160.000\n\n2. Houseblend BRIGHT (Houseblend BRIGHT)\n   Varian: Kemasan 100 gr\n"
        "   Jumlah: 1 x 100 gr x Rp55.000\n   Subtotal: Rp55.000\n\nSubtotal pesanan: Rp215.000\n"
        "(Belum termasuk ongkos kirim. Total akhir dikonfirmasi lewat chat.)\n\nCatatan: giling untuk V60\n\n"
        "Dikirim dari bot Telegram")
    assert "Catatan" not in message("TAK-261124-K7Q2", lines, "  ")
    assert record_items(lines) == ("Houseblend BOLD Kemasan 200 gr x2 pack; "
                                   "Houseblend BRIGHT Kemasan 100 gr x1 x 100 gr = Rp215.000")
    big = lines_of({v: 20 for v in on_sale(cat)}, cat)
    assert len(urllib.parse.quote(message(code, big, "y" * 200), safe=URI_SAFE)) <= WA_MAX_ENCODED_LENGTH
    assert "kemasan 1 kg" in message(code, lines_of({"bold-1kg": 1}, cat), "")
    assert wa_url("a b&c").endswith("?text=a%20b%26c")


if __name__ == "__main__":
    _check()
    print("order check ok")
