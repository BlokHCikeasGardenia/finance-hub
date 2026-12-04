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