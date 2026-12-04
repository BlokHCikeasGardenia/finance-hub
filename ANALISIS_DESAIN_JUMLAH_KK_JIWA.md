# Analisis & Rancangan Pembaruan: Jumlah KK dan Jiwa pada Penghuni

Dokumen ini berisi analisis kondisi saat ini dan rancangan pembaruan untuk menambahkan
kolom **Jumlah KK** dan **Jumlah Jiwa** pada tabel `penghuni`, serta menampilkannya pada
tabel `hunian`.

---

## 1. Tujuan

1. Setiap data penghuni memiliki dua nilai baru:
   - `jumlah_kk` — jumlah kepala keluarga (contoh: 1)
   - `jumlah_jiwa` — jumlah jiwa/anggota rumah tangga (contoh: 3)
2. Kedua nilai tersebut tampil pada tabel **Master Data Penghuni**.
3. Kedua nilai tersebut juga tampil pada tabel **Master Data Hunian** (mengikuti
   penghuni yang sedang menempati rumah tersebut).
4. Tersedia fitur **penghitungan total KK dan total jiwa** yang ditampilkan pada
   **Master Data Hunian** dan hanya menghitung penghuni yang benar-benar masih
   menempati hunian (penghuni yang sudah pindah tidak ikut terhitung).

---

## 2. Analisis Kondisi Saat Ini

### 2.1 Skema Database (`database-schema.sql`)

```sql
CREATE TABLE penghuni (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nama_kepala_keluarga VARCHAR(100) NOT NULL,
    agama VARCHAR(50),
    status VARCHAR(20) CHECK (status IN ('pemilik', 'pengontrak', 'lainnya')),
    kondisi_khusus BOOLEAN DEFAULT FALSE
);

CREATE TABLE hunian (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nomor_urut INTEGER NOT NULL,
    nomor_blok_rumah VARCHAR(20) NOT NULL UNIQUE,
    status VARCHAR(20) CHECK (status IN ('berpenghuni', 'kosong')),
    pelanggan_air BOOLEAN DEFAULT FALSE,
    lorong_id UUID REFERENCES lorong(id),
    penghuni_saat_ini_id UUID REFERENCES penghuni(id),
    penghuni_sebelumnya_1_id UUID REFERENCES penghuni(id),
    penghuni_sebelumnya_2_id UUID REFERENCES penghuni(id)
);
```

**Kesimpulan:** kolom `jumlah_kk` dan `jumlah_jiwa` belum ada. Karena `hunian` hanya
menyimpan relasi `penghuni_saat_ini_id`, data KK/Jiwa cukup disimpan **di tabel `penghuni`**
dan diambil melalui relasi (join) saat menampilkan tabel hunian — tidak perlu duplikasi
kolom di tabel `hunian`.

### 2.2 File Frontend yang Terkait

| File | Peran | Relevansi |
|---|---|---|
| `js/modules/entities/master/penghuni-data.js` | Load data (`select('*')`) & CRUD penghuni | Otomatis tercakup (pakai `*`), tanpa perubahan |
| `js/modules/entities/master/penghuni-form.js` | Form tambah/edit penghuni | **Perlu diubah** — tambah input KK & Jiwa |
| `js/modules/entities/master/penghuni-table.js` | Render tabel penghuni | **Perlu diubah** — tambah 2 kolom |
| `js/modules/entities/master/penghuni-filters.js` | Search/filter penghuni | Tanpa perubahan |
| `js/modules/entities/master/hunian-data.js` | Query select hunian (join `penghuni_saat_ini`) | **Perlu diubah** — tambah field di select |
| `js/modules/entities/master/hunian-table.js` | Definisi kolom & render tabel hunian | **Perlu diubah** — tambah 2 kolom |
| `js/modules/entities/master/hunian-form.js` | Form hunian | Tanpa perubahan (hanya pilih penghuni) |
| `js/modules/section-loader.js` | Kerangka UI tiap section | Tanpa perubahan |
| `js/modules/crud.js` | Helper `applySorting`/`getNestedValue` | Mendukung nested key (mis. `penghuni_saat_ini.jumlah_kk`) |

### 2.3 Temuan Penting

- `loadPenghuni()` memakai `select('*')` → kolom baru otomatis terbaca tanpa ubah query.
- `loadHunian()` memakai select eksplisit; nested select `penghuni_saat_ini` saat ini hanya
  mengambil `nama_kepala_keluarga, kondisi_khusus` → **harus ditambah** `jumlah_kk, jumlah_jiwa`.
- `hunian-table.js` sudah mendukung nested key (helper `getNestedValue`) dan sorting nested
  (via `crud.js`), sehingga kolom baru langsung bisa sortable.
- `schema terupdate.json` dan `database-schema.sql` adalah dokumentasi skema — perlu
  disinkronkan agar tidak menyesatkan pengembang berikutnya.

---

## 3. Rancangan Pembaruan

### 3.1 Migrasi Database

Buat file baru `migration-add-jumlah-kk-jiwa.sql` (mengikuti pola file migrasi yang sudah
ada, mis. `database-migration-ipl-type.sql`):

```sql
-- Migration: Tambah kolom jumlah_kk dan jumlah_jiwa pada tabel penghuni
-- Jalankan di Supabase SQL Editor

-- Step 1: Tambah kolom dengan default 0 (data lama otomatis terisi 0)
ALTER TABLE penghuni ADD COLUMN jumlah_kk INTEGER NOT NULL DEFAULT 0;
ALTER TABLE penghuni ADD COLUMN jumlah_jiwa INTEGER NOT NULL DEFAULT 0;

-- Step 2: Constraint agar nilai tidak negatif
ALTER TABLE penghuni
    ADD CONSTRAINT chk_penghuni_jumlah_kk CHECK (jumlah_kk >= 0);
ALTER TABLE penghuni
    ADD CONSTRAINT chk_penghuni_jumlah_jiwa CHECK (jumlah_jiwa >= 0);

-- Step 3: Dokumentasi kolom
COMMENT ON COLUMN penghuni.jumlah_kk IS 'Jumlah kepala keluarga (KK) pada rumah tangga penghuni';
COMMENT ON COLUMN penghuni.jumlah_jiwa IS 'Jumlah jiwa (anggota) pada rumah tangga penghuni';

-- Step 4: Verifikasi
SELECT id, nama_kepala_keluarga, jumlah_kk, jumlah_jiwa
FROM penghuni
ORDER BY nama_kepala_keluarga;
```

> Catatan: `DEFAULT 0` + `NOT NULL` membuat data lama tetap valid tanpa perlu UPDATE manual.

### 3.2 Perubahan `penghuni-form.js`

**a. Form Tambah** (`showAddForm`) — tambahkan dua input setelah field Agama:

```html
<div class="mb-3">
    <label for="jumlah_kk" class="form-label required-field">Jumlah KK:</label>
    <input type="number" class="form-control" id="jumlah_kk" min="0" value="0" required>
</div>
<div class="mb-3">
    <label for="jumlah_jiwa" class="form-label required-field">Jumlah Jiwa:</label>
    <input type="number" class="form-control" id="jumlah_jiwa" min="0" value="0" required>
</div>
```

**b. Form Edit** (`editPenghuni`) — tambahkan input yang sama dengan nilai dari data:

```html
<div class="mb-3">
    <label for="jumlah_kk" class="form-label">Jumlah KK:</label>
    <input type="number" class="form-control" id="jumlah_kk"
           value="${data.jumlah_kk ?? 0}" min="0" required>
</div>
<div class="mb-3">
    <label for="jumlah_jiwa" class="form-label">Jumlah Jiwa:</label>
    <input type="number" class="form-control" id="jumlah_jiwa"
           value="${data.jumlah_jiwa ?? 0}" min="0" required>
</div>
```

**c. `handleFormSubmit`** — masukkan ke `formData`:

```js
const formData = {
    nama_kepala_keluarga: document.getElementById('nama_kepala_keluarga').value,
    agama: document.getElementById('agama').value || null,
    status: document.getElementById('status').value || null,
    kondisi_khusus: document.getElementById('kondisi_khusus').checked,
    jumlah_kk: parseInt(document.getElementById('jumlah_kk').value, 10) || 0,
    jumlah_jiwa: parseInt(document.getElementById('jumlah_jiwa').value, 10) || 0
};
```

### 3.3 Perubahan `penghuni-table.js`

Tambahkan header dan cell (posisi: setelah kolom **Status**, sebelum **Kondisi Khusus**):

```js
// header
<th>Status</th>
<th>Jumlah KK</th>
<th>Jumlah Jiwa</th>
<th>Kondisi Khusus</th>

// cell (di dalam map paginatedData)
<td>${item.status || '-'}</td>
<td>${item.jumlah_kk ?? '-'}</td>
<td>${item.jumlah_jiwa ?? '-'}</td>
<td><span class="badge bg-${item.kondisi_khusus ? 'warning' : 'secondary'}">${item.kondisi_khusus ? 'Ya' : 'Tidak'}</span></td>
```

### 3.4 Perubahan `hunian-data.js`

Ubah `selectQuery` pada `loadHunian()` — tambahkan `jumlah_kk, jumlah_jiwa` pada nested
select `penghuni_saat_ini`:

```js
const selectQuery = `
    id,
    nomor_urut,
    nomor_blok_rumah,
    status,
    pelanggan_air,
    lorong_id,
    penghuni_saat_ini_id,
    lorong:lorong_id (nama_lorong),
    penghuni_saat_ini:penghuni_saat_ini_id (nama_kepala_keluarga, kondisi_khusus, jumlah_kk, jumlah_jiwa)
`;
```

### 3.5 Perubahan `hunian-table.js`

Tambahkan dua entri pada `hunianTableColumns` (posisi: setelah kolom
`penghuni_saat_ini.nama_kepala_keluarga`):

```js
{ key: 'penghuni_saat_ini.nama_kepala_keluarga', label: 'Penghuni/Pemilik Saat Ini', sortable: true },
{ key: 'penghuni_saat_ini.jumlah_kk', label: 'Jumlah KK', sortable: true },
{ key: 'penghuni_saat_ini.jumlah_jiwa', label: 'Jumlah Jiwa', sortable: true },
{ key: 'pelanggan_air', label: 'Pelanggan Air', sortable: true, render: renderAirBadge },
```

Nilai kosong (rumah kosong / belum ada penghuni) otomatis tampil `-` karena
`getNestedValue` mengembalikan `null` → `|| '-'`.

### 3.6 Sinkronisasi Dokumentasi Skema

- `database-schema.sql` — tambahkan `jumlah_kk INTEGER NOT NULL DEFAULT 1` dan
  `jumlah_jiwa INTEGER NOT NULL DEFAULT 1` pada `CREATE TABLE penghuni`.
- `schema terupdate.json` — tambahkan dua entri `COLUMNS` untuk `penghuni`
  (`jumlah_kk integer default(1)`, `jumlah_jiwa integer default(1)`).

### 3.7 Fitur Perhitungan Total KK/Jiwa

**Tujuan:** menampilkan ringkasan jumlah KK dan jiwa di **Master Data Hunian**, yang
hanya menghitung hunian berstatus **`berpenghuni`**. Hunian berstatus `kosong` dan
penghuni yang sudah pindah tidak ikut terhitung.

**a. `hunian-data.js`** — tambah helper agregasi dengan filter status + dedupe per
`penghuni_saat_ini_id` (aman meski data existing belum ternormalisasi 1:1):

```js
// Hitung total KK & jiwa hanya dari hunian berstatus 'berpenghuni'.
// Dedupe per penghuni_saat_ini_id agar 1 penghuni yang menempati > 1 hunian
// tidak terhitung dobel.
function getHunianTotals() {
    const seen = new Set();
    return hunianData.reduce((acc, h) => {
        if (h.status !== 'berpenghuni') return acc;
        const pid = h.penghuni_saat_ini_id;
        if (!pid || seen.has(pid)) return acc;
        seen.add(pid);
        return {
            total_kk: acc.total_kk + (Number(h.penghuni_saat_ini?.jumlah_kk) || 0),
            total_jiwa: acc.total_jiwa + (Number(h.penghuni_saat_ini?.jumlah_jiwa) || 0)
        };
    }, { total_kk: 0, total_jiwa: 0 });
}
```

Lalu ekspor `getHunianTotals` pada blok `export`.

**b. `section-loader.js`** — pada case `hunian`, tambahkan kartu ringkasan di atas tabel
(di bawah tombol "Tambah Hunian"):

```html
<div id="hunian-totals" class="alert alert-info d-flex gap-4 mb-3">
    <span>Total KK: <strong id="hunian-total-kk">0</strong></span>
    <span>Total Jiwa: <strong id="hunian-total-jiwa">0</strong></span>
</div>
```

**c. `hunian-table.js`** — render total di akhir `displayHunianTable()` agar kartu
selalu sinkron dengan data hunian (termasuk setelah tambah/edit/hapus hunian):

```js
import { getHunianTotals } from './hunian-data.js';

// di akhir displayHunianTable(), setelah attachHunianSortListeners():
renderHunianTotals();

function renderHunianTotals() {
    const totals = getHunianTotals();
    const kkEl = document.getElementById('hunian-total-kk');
    const jiwaEl = document.getElementById('hunian-total-jiwa');
    if (kkEl) kkEl.textContent = totals.total_kk;
    if (jiwaEl) jiwaEl.textContent = totals.total_jiwa;
}
```

> Catatan: total tidak berubah saat filter/pencarian diterapkan karena dihitung dari
> seluruh `hunianData`, bukan data yang sedang tampil.

### 3.8 (Opsional) Laporan/Report

Query report (`billing-queries.js`, `financial-queries.js`, `operational-queries.js`) hanya
mengambil `nama_kepala_keluarga`. Jika laporan perlu menampilkan KK/Jiwa, tambahkan
`jumlah_kk, jumlah_jiwa` pada nested select `penghuni_saat_ini` / `penghuni` di file
tersebut. Di luar lingkup inti permintaan.

---

## 4. Urutan Implementasi

1. Jalankan `migration-add-jumlah-kk-jiwa.sql` di Supabase SQL Editor.
2. Ubah `penghuni-form.js` (form tambah, form edit, `handleFormSubmit`).
3. Ubah `penghuni-table.js` (header + cell).
4. Ubah `hunian-data.js` (select query).
5. Ubah `hunian-table.js` (kolom tabel).
6. Sinkronkan `database-schema.sql` dan `schema terupdate.json`.
7. Tambah `getHunianTotals()` pada `hunian-data.js` (helper + export).
8. Tambah kartu ringkasan pada `section-loader.js` (case `hunian`) dan render total
   pada `hunian-table.js`.
9. Uji sesuai bagian 5.

---

## 5. Rencana Pengujian

| # | Skenario | Hasil yang Diharapkan |
|---|---|---|
| 1 | Tambah penghuni baru "Jon", KK=1, Jiwa=3 | Tersimpan; muncul di tabel penghuni dengan kolom KK=1, Jiwa=3 |
| 2 | Edit penghuni "Jon" → Jiwa=4 | Nilai terupdate di tabel penghuni |
| 3 | Assign "Jon" sebagai penghuni suatu rumah | Tabel hunian menampilkan KK=1, Jiwa=4 pada baris rumah tersebut |
| 4 | Rumah dengan status `kosong` / tanpa penghuni | Kolom KK & Jiwa menampilkan `-` |
| 5 | Validasi input KK/Jiwa negatif | Form menolak (HTML `min=0` + `required`) |
| 6 | Sort kolom "Jumlah Jiwa" di tabel hunian | Terurut naik/turun dengan benar |
| 7 | Data penghuni lama (sebelum migrasi) | Terbaca KK=0, Jiwa=0 (default) |
| 8 | Buka section hunian dengan 3 rumah berpenghuni (KK 1/2/1, Jiwa 3/4/2) | Kartu total menampilkan Total KK=4 dan Total Jiwa=9 |
| 9 | Tambah/edit/hapus hunian lalu lihat kartu total | Total terupdate otomatis tanpa reload manual |
| 10 | Penghuni yang sudah pindah (tidak menempati hunian mana pun) | Tidak ikut terhitung pada kartu total |
| 11 | Hunian berstatus `kosong` (meski `penghuni_saat_ini_id` masih terisi) | Tidak ikut terhitung pada kartu total |
| 12 | 1 penghuni menempati 2 hunian (data belum ternormalisasi) | Tetap terhitung 1x (dedupe per `penghuni_saat_ini_id`) |

---

## 6. Catatan & Risiko

- **Tidak ada duplikasi data**: KK/Jiwa hanya disimpan di `penghuni`; tabel `hunian`
  menampilkan melalui relasi. Jika di masa depan hunian perlu menyimpan KK/Jiwa berbeda
  per rumah (mis. penghuni yang sama tinggal di 2 rumah), baru diperlukan kolom di `hunian`.
- **Normalisasi data existing**: data lama akan dirapikan menjadi 1 penghuni : maksimal
  1 hunian (lihat pembahasan kasus dobel-hitung). Kartu total dihitung dari sisi hunian
  dengan filter status `berpenghuni` + dedupe per `penghuni_saat_ini_id`, sehingga tetap
  aman meski normalisasi belum dijalankan.
- **Default 0/0** dipilih agar data lama tidak menimbulkan nilai kosong.
- **Temuan di luar lingkup**: `penghuni-filters.js` baris ~78 memfilter
  `item.pelanggan_air` pada data `penghuni`, padahal kolom `pelanggan_air` berada di tabel
  `hunian` — filter ini tidak berfungsi sebagaimana mestinya (bug lama, tidak terkait
  perubahan ini).
- Perubahan hanya menyentuh layer master data; tidak memengaruhi modul transaksi
  (pemasukan, tagihan, dll.) karena tidak ada perubahan relasi.