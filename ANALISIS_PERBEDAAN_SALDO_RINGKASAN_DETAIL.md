# Analisis Perbedaan Ringkasan Saldo vs Detail Saldo per Kategori

Ringkasan penyebab perbedaan angka antara **Tabel Ringkasan Saldo**
(`js/modules/views/reports/ringkasan.js`) dan **Tabel Detail Saldo per Kategori**
(`js/modules/admin/balance-consistency.js` + `js/modules/utils/balance-calculations.js`),
beserta perbaikan yang sudah diterapkan.

---

## 1. Penyebab Perbedaan

### 1.1 Ruang lingkup waktu berbeda (by design)

- **Ringkasan Saldo** secara default membuka tahun periode aktif (bukan semua tahun).
  - "Saldo Awal" = `saldo_awal` sistem + kumulatif transaksi tahun-tahun sebelumnya.
  - "Total Pemasukan/Pengeluaran" = hanya transaksi dalam rentang tanggal periode tahun terpilih.
  - "Saldo Saat Ini" = saldo akhir tahun terpilih.
- **Detail Saldo per Kategori** selalu kumulatif sepanjang masa, tanpa filter tahun:
  - "Saldo Awal" = `saldo_awal` mentah dari `kategori_saldo`.
  - "Pemasukan/Pengeluaran" = semua transaksi yang pernah tercatat.
  - "Saldo Akhir" = kumulatif total.

→ Pada mode tahun tertentu, kedua tabel memang dirancang menampilkan angka berbeda.

### 1.2 Batas 1000 baris Supabase (bug)

- Ringkasan mengambil data per kategori dengan **satu query** `.range(0, 999999)`.
  Server Supabase tetap membatasi jawaban maksimal **1000 baris per request**, sehingga
  kategori dengan > 1000 transaksi (mis. IPL: 120 rumah × 12 bulan × beberapa tahun)
  **kurang terhitung**.
- Detail memakai `loadDataInChunks` (`js/modules/utils.js:197`, dibuat khusus untuk
  "bypass Supabase 1000-record limit") yang memuat per-chunk 1000 baris dengan offset
  sampai habis → akurat.

→ Ini penyebab angka Ringkasan lebih kecil dari Detail bahkan di mode "Semua Tahun".

### 1.3 Transaksi di luar rentang tanggal periode tidak terhitung di Ringkasan

Ringkasan memfilter transaksi berdasarkan `tanggal` di antara `tanggal_awal` periode
pertama s/d `tanggal_akhir` periode terakhir (tahun terpilih, atau rentang gabungan
semua periode sebelumnya untuk saldo awal). Transaksi yang tanggalnya:

- sebelum periode pertama,
- sesudah periode terakhir,
- di celah antar-periode (mis. pergantian tahun),

tidak masuk hitungan Ringkasan sama sekali, sedangkan Detail menghitung **semua baris**
tanpa filter tanggal.

### 1.4 Tahun diekstrak dari teks nama periode

Ringkasan menentukan tahun periode lewat regex pada `nama_periode` (`2026` atau `'26`).
Periode yang namanya tidak mengandung tahun tidak masuk bucket tahun mana pun —
transaksinya hilang dari Ringkasan (mode tahun), tetapi tetap dihitung Detail.

### 1.5 Kapan angka seharusnya sama?

Ringkasan mode "Semua Tahun" = Detail hanya jika tidak ada kategori yang transaksinya
melebihi 1000 baris. Pada praktiknya syarat ini hampir tidak pernah terpenuhi untuk
kategori IPL/Air, sehingga selisih di mode tersebut hampir selalu berasal dari
penyebab 1.2.

---

## 2. Perbaikan yang Sudah Dilakukan

Seluruh perbaikan ada di `js/modules/views/reports/ringkasan.js`:

### 2.1 Mode "Semua Tahun" — sumber tunggal

Blok perhitungan mode `all` (query per kategori dengan `.range(0, 999999)`) diganti
dengan pemanggilan langsung:

```js
const detailed = await calculateDetailedKategoriSaldo();
```

Fungsi yang sama dipakai tabel Detail (`balance-calculations.js:94`), sehingga angka
Ringkasan mode "Semua Tahun" kini **identik** dengan Detail Saldo per Kategori —
termasuk bebas dari batas 1000 baris karena fungsi tersebut memakai `loadDataInChunks`.

### 2.2 Mode per-tahun — chunked loading + filter di memori

Query berulang per kategori (hingga 4 query × N kategori, semuanya berpotensi kena
batas 1000 baris) diganti satu kali pemuatan:

```js
const [allPemasukan, allPengeluaran] = await Promise.all([
    loadDataInChunks('pemasukan',   { select: 'kategori_id, nominal, tanggal', orderBy: 'id', filters: { kategori_id: kategoriIds } }),
    loadDataInChunks('pengeluaran', { select: 'kategori_id, nominal, tanggal', orderBy: 'id', filters: { kategori_id: kategoriIds } })
]);
```

Setelah itu transaksi dikelompokkan per `kategori_id` di memori dan difilter
berdasarkan rentang tanggal periode. Semantik perhitungan **sama persis** dengan
sebelumnya (saldo awal tahun = saldo sistem + kumulatif tahun sebelumnya; transaksi
hanya dalam rentang periode tahun terpilih), hanya kini tidak terpotong batas 1000 baris.

### 2.3 Helper baru

- `parsePeriodYear(namaPeriode)` — ekstrak tahun dari nama periode (4 digit / `'2 digit`);
  menggantikan tiga blok regex duplikat.
- `getPeriodDateRange(periods)` — rentang `[tanggal_awal, tanggal_akhir]` gabungan
  periode (menghitung min/max tanpa sort in-place).
- `sumNominalInRange(rows, start, end)` — jumlah nominal dengan tanggal dalam rentang
  (normalisasi ke `YYYY-MM-DD` agar aman untuk kolom DATE maupun timestamp).

### 2.4 Build & verifikasi

- Import `calculateDetailedKategoriSaldo` sempat salah path (`../utils/...`),
  diperbaiki menjadi `../../utils/balance-calculations.js`.
- `npm run build` berhasil; `dist/bundle.js` terverifikasi memuat kode baru.
- Server dev dijalan­kan di http://localhost:3000 (HTTP 200 terverifikasi).

---

## 3. Yang Sengaja Tidak Diubah (by design)

- Perbedaan cakupan mode tahun (Ringkasan) vs kumulatif (Detail) **tetap ada dan memang
  disengaja** — Ringkasan adalah laporan per-tahun dengan banner penjelas.
- Transaksi di luar rentang periode tetap tidak masuk hitungan tahunan Ringkasan
  (penyebab 1.3), sesuai definisi "transaksi tahun berjalan" berbasis periode.
  Transaksi semacam itu hanya terlihat di Detail/kumulatif.

## 4. Status

- Kode: selesai (`ringkasan.js`).
- Build: berhasil, bundle terbaru terverifikasi.
- Server: berjalan di http://localhost:3000.
- Git: **belum di-commit/push** — menunggu instruksi upload.