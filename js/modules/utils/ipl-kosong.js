// Deteksi tagihan IPL Rumah Kosong.
//
// Satu-satunya sumber kebenaran untuk pengenalan IPL Rumah Kosong di seluruh
// aplikasi: Papan Bayar IPL, Rekap IPL, dan Dashboard semuanya pakai helper ini
// supaya angkanya tidak pernah berbeda antar layar.
//
// Kenapa tidak pakai `type_tarif` langsung: tabel tagihan_ipl tidak punya kolom
// type_tarif. Satu-satunya cara adalah mencocokkan nominal tagihan ke tarif_ipl.
// Itu sebabnya helper ini wajib dipakai, bukan angka 30000 yang ditulis manual.

import { supabase } from '../config.js';

// Nominal yang PERNAH dipakai untuk IPL_RUMAH_KOSONG.
//
// PENTING: jangan filter `aktif = true`. Deteksi ini bersifat historis - tagihan
// tahun lalu harus tetap dikenali sebagai rumah kosong meskipun tarifnya sudah
// dinonaktifkan saat tarif baru berlaku. Kalau difilter `aktif`, begitu tarif
// 30000 dimatikan, seluruh tagihan rumah kosong tahun lama akan otomatis lolos
// dan warna papannya berubah diam-diam.
//
// Nominal null/NaN dibuang supaya tidak ikut mencocokkan apa pun.
export async function loadNominalIplKosong() {
    try {
        const { data, error } = await supabase
            .from('tarif_ipl')
            .select('nominal')
            .eq('type_tarif', 'IPL_RUMAH_KOSONG');

        if (error) throw error;

        return new Set((data || [])
            .map(t => Number(t.nominal))
            .filter(n => !Number.isNaN(n) && n > 0));
    } catch (error) {
        // Gagal memuat tarif tidak boleh membuat semua tagihan dianggap normal,
        // tapi juga tidak boleh mematikan papan. Set kosong = tidak ada yang
        // terdeteksi, sama seperti perilaku sebelum helper ini ada.
        console.warn('Gagal memuat tarif IPL_RUMAH_KOSONG:', error?.message || error);
        return new Set();
    }
}

// Tagihan dianggap IPL Rumah Kosong kalau nominal_tagihan ATAU tarif_per_bulan-nya
// cocok dengan salah satu nominal IPL_RUMAH_KOSONG.
//
// Dua-duanya wajib dicek: tagihan menyimpan tarif yang berlaku saat dibuat, dan
// tarif itu belum tentu sama dengan nominal akhir tagihan (mis. ada koreksi atau
// tarif naik di tengah periode). Kalau hanya salah satu yang dicek, sebagian
// tagihan rumah kosong lolos sebagai tagihan biasa.
//
// `kosongNominals` boleh berupa Set atau Array - pemanggil yang sudah punya
// array tidak perlu mengubahnya jadi Set.
export function isIplKosongBill(bill, kosongNominals) {
    if (!bill) return false;
    if (!kosongNominals) return false;

    const list = kosongNominals instanceof Set
        ? kosongNominals
        : new Set((kosongNominals || []).map(Number));

    if (list.size === 0) return false;

    return list.has(Number(bill.nominal_tagihan))
        || list.has(Number(bill.tarif_per_bulan));
}