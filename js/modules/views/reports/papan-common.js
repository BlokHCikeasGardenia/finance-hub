// Papan Status Bayar - Logika Bersama
// Matrix rumah (baris) x periode/bulan (kolom) untuk monitoring status pembayaran IPL & Air
//
// Warna cell ditentukan oleh resolveCellState():
//   - Rumah kosong            -> abu-abu  (bi-dash)
//   - Tidak ada tagihan       -> abu-abu muda (bi-dash), TIDAK dihitung tunggakan
//   - status 'lunas'          -> hijau    (bi-check-lg)
//   - status 'belum_bayar'    -> kuning   (bi-clock)
//   - status 'sebagian'       -> kuning   (bi-clock)
//
// Semua data diproses client-side: tagihan ditarik sekali, filter/sort di memori.

import { supabase } from '../../config.js';
import { formatCurrency, formatDate, debounce, resolveItemsPerPage } from '../../utils.js';
import { renderPager } from '../utils.js';
import { loadNominalIplKosong, isIplKosongBill } from '../../utils/ipl-kosong.js';

// Kolom dasar yang ada di SEMUA tabel tagihan.
// Jangan taruh kolom spesifik tabel di sini - tagihan_ipl punya tarif_per_bulan,
// sedangkan meteran_air_billing punya tarif_per_kubik (bukan tarif_per_bulan).
//
// Join penghuni:penghuni_id pulled - BUKAN penghuni_saat_ini milik rumah.
// Nama penghuni di baris papan mengikuti penghuni yang tinggal sekarang, tapi
// nama di modal detail harus mengikuti siapa yang benar-benar ditagih pada
// periode itu. Keduanya sering beda kalau rumah sudah ganti penghuni, jadi
// modal memakai penghuni tagihan sebagai nilai utama. 499 tagihan IPL lama
// punya penghuni_id null, makanya penghuni_saat_ini tetap dipakai sebagai cadangan.
const BILL_SELECT_COMMON = `
    id,
    hunian_id,
    periode_id,
    penghuni_id,
    penghuni:penghuni_id (nama_kepala_keluarga),
    nominal_tagihan,
    total_pembayaran,
    sisa_tagihan,
    status,
    tanggal_tagihan,
    tanggal_jatuh_tempo,
    keterangan`;

// ---------------------------------------------------------------------------
// CSS papan
//
// CATATAN: styles.css repo ini sama sekali tidak di-link dari index.html
// (hanya disalin ke dist/ oleh rollup), sehingga isinya tidak aktif.
// Agar papan tetap tampil benar tanpa mengaktifkan CSS global yang belum pernah
// diuji, CSS-nya disuntik sendiri di sini.
// ---------------------------------------------------------------------------

const PAPAN_CSS = `
.papan-table { font-size: 0.75rem; table-layout: fixed; }
.papan-table th, .papan-table td { white-space: nowrap; vertical-align: middle; }
.papan-period-head { min-width: 70px; width: 70px; }

.papan-sticky-col { position: sticky; left: 0; z-index: 2; background-color: #fff; }
.papan-table thead .papan-sticky-col { z-index: 3; background-color: #f8f9fa; }
.papan-table tfoot .papan-sticky-col { background-color: #f8f9fa; }
.papan-table .papan-sticky-col:nth-child(2) { left: 40px; min-width: 90px; }
.papan-table .papan-sticky-col:nth-child(3) { left: 130px; width: 150px; overflow: hidden; text-overflow: ellipsis; }
.papan-table .papan-sticky-col:nth-child(4) { left: 280px; min-width: 100px; }
.papan-table .papan-sticky-col:nth-child(5) { left: 380px; min-width: 120px; }
.papan-table tbody tr:hover .papan-sticky-col { background-color: #f1f3f5; }

.papan-cell { cursor: default; text-align: center; }
.papan-cell[role="button"] { cursor: pointer; }
.papan-cell[role="button"]:hover { filter: brightness(0.92); }

/* Satu warna abu-abu untuk semua kondisi "tidak ada yang harus dibayar":
   belum ada tagihan, tagihan 0 rupiah, dan (IPL) IPL Rumah Kosong.
   Dipakai abu-abu tengah, bukan bg-light (nyaris putih, tak terlihat bedanya
   dengan background baris) dan bukan bg-secondary (terlalu dominan).
   SELEKTOR DIULANG (.papan-table td.papan-grey = 0,2,1) karena aturan
   .table > :not(caption) > * > * milik Bootstrap punya spesifisitas sama
   dan akan menang kalau specificity kita lebih rendah. */
.papan-table td.papan-grey { background-color: #e9ecef; color: #6c757d; }
.papan-table td.papan-grey i { color: #6c757d; }
.papan-swatch.papan-grey { background-color: #e9ecef; }

.papan-amount { display: block; font-size: 0.62rem; opacity: 0.85; line-height: 1.1; }

.papan-legend { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; font-size: 0.78rem; }
.papan-legend-item { display: inline-flex; align-items: center; gap: 0.3rem; }
.papan-swatch { display: inline-block; width: 14px; height: 14px; border-radius: 3px; vertical-align: middle; }
`;

function ensurePapanStyles() {
    if (document.getElementById('papan-styles')) return;
    const style = document.createElement('style');
    style.id = 'papan-styles';
    style.textContent = PAPAN_CSS;
    document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// Master data
// ---------------------------------------------------------------------------

// Ambil data periode dan seluruh data hunian (dipakai kedua halaman)
async function loadPapanMasterData() {
    const [periodeResult, hunianResult] = await Promise.all([
        supabase
            .from('periode')
            .select('id, nama_periode, tanggal_awal, tanggal_akhir, nomor_urut')
            .order('tanggal_awal', { ascending: true }),
        supabase
            .from('hunian')
            .select(`
                id,
                nomor_urut,
                nomor_blok_rumah,
                status,
                pelanggan_air,
                penghuni_saat_ini:penghuni_saat_ini_id (nama_kepala_keluarga),
                lorong:lorong_id (nama_lorong)
            `)
            .order('nomor_urut', { ascending: true })
    ]);

    if (periodeResult.error) throw periodeResult.error;
    if (hunianResult.error) throw hunianResult.error;

    return {
        periods: periodeResult.data || [],
        houses: hunianResult.data || []
    };
}

// Ambil seluruh tagihan dalam chunk agar tidak terpotong limit 1000 baris Supabase
async function loadAllBills(tableName, extraSelect = '') {
    const rows = [];
    const chunkSize = 1000;
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
        const query = supabase
            .from(tableName)
            .select(`${BILL_SELECT_COMMON}${extraSelect}`)
            .range(offset, offset + chunkSize - 1);

        const { data, error } = await query;
        if (error) throw error;

        if (!data || data.length === 0) break;

        rows.push(...data);
        offset += chunkSize;

        if (data.length < chunkSize) hasMore = false;
    }

    return rows;
}

// Tagihan IPL Rumah Kosong dikenali lewat helper utils/ipl-kosong.js, yang
// membaca seluruh nominal yang PERNAH dipakai tarif IPL_RUMAH_KOSONG.
// Jangan filter `aktif = true` dan jangan hardcode 30000: tagihan_ipl tidak
// punya kolom type_tarif, dan begitu tarif lamanya dinonaktifkan, tagihan tahun
// lama akan ikut lolos sebagai tagihan biasa.
// exported ulang supaya papan-ipl.js / papan-air.js cukup import dari satu tempat.
const loadIplKosongNominals = loadNominalIplKosong;

// ---------------------------------------------------------------------------
// Indexing
// ---------------------------------------------------------------------------

// Group tagihan per hunian, lalu index per (hunian_id, periode_id) supaya lookup O(1)
function indexBills(bills) {
    const byHouse = new Map();
    const key = (h, p) => `${h}|${p}`;

    bills.forEach(bill => {
        const houseId = bill.hunian_id;
        if (!bill.periode_id || !houseId) return;

        if (!byHouse.has(houseId)) byHouse.set(houseId, new Map());
        byHouse.get(houseId).set(key(houseId, bill.periode_id), bill);
    });

    return byHouse;
}

// ---------------------------------------------------------------------------
// Periode & tahun
// ---------------------------------------------------------------------------

function periodYear(period) {
    if (!period || !period.tanggal_awal) return null;
    const d = new Date(period.tanggal_awal);
    return Number.isNaN(d.getTime()) ? null : d.getFullYear();
}

// Opsi dropdown tahun, terbesar di atas, plus "Semua Tahun" di akhir
function buildYearOptions(periods) {
    const years = [...new Set(periods.map(periodYear).filter(y => y !== null))].sort((a, b) => b - a);
    const options = years.map(y => ({ value: String(y), label: String(y) }));
    options.push({ value: 'all', label: 'Semua Tahun' });
    return { options, defaultYear: years.length > 0 ? String(years[0]) : 'all' };
}

// Periode milik tahun terpilih, tetap urut kronologis (terlama di kiri)
function filterPeriodsByYear(periods, year) {
    if (year === 'all') return [...periods];
    return periods.filter(p => String(periodYear(p)) === String(year));
}

// ---------------------------------------------------------------------------
// Status cell
// ---------------------------------------------------------------------------

// Tentukan warna + ikon cell. Satu-satunya tempat logika status berada.
// ACUANNYA TAGIHANNYA SENDIRI - hunian.status (berpenghuni/kosong) sengaja
// TIDAK dipakai lagi, karena status itu cuma kondisi saat ini, bukan riwayat.
// Objek hasil SIMPAN discriminant status di field `state` sebagai string, supaya
// bisa dibandingkan langsung (cell.state === 'lunas') tanpa membongkar objek.
function resolveCellState(bill, ctx) {
    const context = ctx || {};

    // 1. Tidak ada tagihan sama sekali untuk periode ini
    if (!bill) {
        return { state: 'abu', cls: 'papan-grey', icon: 'bi-dash', label: 'Belum ada tagihan' };
    }

    // 2. Tagihan nol rupiah: record-nya ada, tapi tidak ada yang harus dibayar.
    //    Number(null) juga 0, jadi nominal NULL ikut tertangani di sini.
    if (Number(bill.nominal_tagihan) === 0) {
        return { state: 'abu', cls: 'papan-grey', icon: 'bi-dash', label: 'Tagihan nol rupiah' };
    }

    // 3. Hanya IPL: tarif IPL_RUMAH_KOSONG
    if (context.isIplKosongBill) {
        return { state: 'abu', cls: 'papan-grey', icon: 'bi-dash', label: 'IPL Rumah Kosong' };
    }

    // 4. Lunas
    if (bill.status === 'lunas') {
        return { state: 'lunas', cls: 'bg-success', icon: 'bi-check-lg', label: 'Lunas' };
    }

    // 5. 'belum_bayar' dan 'sebagian' keduanya ditunggakan.
    //    Status di luar 3 nilai yang dikenal juga jatuh ke sini (fail-safe, jangan cell putih).
    return {
        state: 'belum',
        cls: 'bg-warning',
        icon: 'bi-clock',
        label: bill.status === 'sebagian' ? 'Belum lunas (sebagian)' : 'Belum bayar'
    };
}

// Hanya cell kuning yang dihitung sebagai tunggakan.
// Abu-abu (tidak ada tagihan / 0 rupiah / IPL rumah kosong) TIDAK ikut dihitung.
function isOutstanding(state) {
    return state === 'belum';
}

// ---------------------------------------------------------------------------
// Baris tabel
// ---------------------------------------------------------------------------

// Susun baris per rumah untuk tahun terpilih, sekaligus hitung total tunggakan.
// SEMUA rumah ikut ditampilkan, termasuk yang tidak punya tagihan sama sekali
// (barisnya jadi full abu-abu) - itu footer "Total Tunggakan"-nya jadi "-".
// ctxForCell dipanggil per cell karena tagihan tiap periode berdiri sendiri.
function buildRows({ houses, billsByHouse, periods, ctxForCell }) {
    return houses.map(house => {
        const houseBills = billsByHouse.get(house.id) || new Map();

        const cells = periods.map(period => {
            const bill = houseBills.get(`${house.id}|${period.id}`) || null;
            const ctx = ctxForCell ? ctxForCell(house, period, bill) : {};
            // Spread hasil resolveCellState agar cell.state adalah string discriminant,
            // bukan objek - penting supaya renderCellHtml bisa membandingkannya.
            return { periodId: period.id, bill, ...resolveCellState(bill, ctx) };
        });

        const totalTunggakan = cells.reduce((sum, cell) => {
            if (!isOutstanding(cell.state)) return sum;
            return sum + (Number(cell.bill?.sisa_tagihan) || 0);
        }, 0);

        return {
            id: house.id,
            nomor_blok_rumah: house.nomor_blok_rumah || '-',
            penghuni_nama: house.penghuni_saat_ini?.nama_kepala_keluarga || '-',
            status: house.status || '-',
            area: house.lorong?.nama_lorong || '-',
            pelanggan_air: !!house.pelanggan_air,
            totalTunggakan,
            cells
        };
    });
}

// Filter baris tanpa menyentuh server
function filterRows(rows, filters) {
    const f = filters || {};
    let out = [...rows];

    if (f.search) {
        const q = String(f.search).toLowerCase();
        out = out.filter(row =>
            row.nomor_blok_rumah.toLowerCase().includes(q) ||
            String(row.penghuni_nama).toLowerCase().includes(q) ||
            row.area.toLowerCase().includes(q)
        );
    }

    if (f.status) {
        out = out.filter(row => row.status === f.status);
    }

    if (f.area) {
        out = out.filter(row => row.area === f.area);
    }

    if (f.hideLunasOnly) {
        out = out.filter(row => row.totalTunggakan > 0);
    }

    return out;
}

// ---------------------------------------------------------------------------
// Render tabel
// ---------------------------------------------------------------------------

function renderCellHtml(cell, opts) {
    const options = opts || {};
    const showNominal = !!options.showNominal;

    // Tanpa tagihan / 0 rupiah / IPL rumah kosong: satu warna abu-abu, tidak bisa diklik
if (cell.state === 'abu') {
        return `
            <td class="papan-cell ${cell.cls}" title="${cell.label}">
                <i class="bi ${cell.icon}"></i>
            </td>
        `;
    }

    const amount = showNominal
        ? `<span class="papan-amount">${formatCurrency(cell.bill.nominal_tagihan)}</span>`
        : '';

    const sisa = Number(cell.bill.sisa_tagihan) || 0;
    const title = cell.state === 'lunas'
        ? `Lunas - ${formatCurrency(cell.bill.nominal_tagihan)}`
        : `Belum lunas - sisa ${formatCurrency(sisa)} dari ${formatCurrency(cell.bill.nominal_tagihan)}`;

    const textColor = cell.state === 'belum' ? 'text-dark' : 'text-white';

    return `
        <td class="papan-cell ${cell.cls} ${textColor} text-center"
            onclick="showPapanDetail('${cell.bill.id}')"
            title="${title}"
            role="button">
            <i class="bi ${cell.icon}"></i>
            ${amount}
        </td>
    `;
}

function renderFooterCell(periodId, rows, opts) {
    const options = opts || {};

    let lunas = 0;
    let belum = 0;
    let totalNominal = 0;

    rows.forEach(row => {
        const cell = row.cells.find(c => c.periodId === periodId);
        if (!cell || !cell.bill) return;

        if (cell.state === 'lunas') {
            lunas++;
        } else if (cell.state === 'belum') {
            belum++;
            totalNominal += Number(cell.bill.sisa_tagihan) || 0;
        }
    });

    if (!options.showNominal) {
        totalNominal = 0;
    }

    const belumCell = belum > 0
        ? `<span class="badge bg-warning text-dark">${belum}</span>`
        : '<span class="text-muted">0</span>';

    const nominalHtml = options.showNominal && belum > 0
        ? `<small class="d-block text-danger">${formatCurrency(totalNominal)}</small>`
        : '';

    return `
        <td class="text-center align-middle">
            <span class="badge bg-success">${lunas}</span>
            ${belumCell}
            ${nominalHtml}
        </td>
    `;
}

function renderMatrixTable({ periods, rows, footerRows, startNumber, showNominal, pageType, pager }) {
    const opts = { showNominal, pageType };

    // Footer dihitung dari SELURUH baris hasil filter, bukan dari baris yang
    // kebetulan sedang tampil di halaman ini. Kalau ikut terpotong, angka di
    // footer akan berubah tiap ganti halaman dan tidak bisa dipakai untuk
    // mencocokkan dengan ringkasan di atas tabel.
    const footerSource = footerRows || rows;
    // Nomor baris tetap monotonis lintas halaman (global), bukan 1..N per halaman.
    const firstRowNumber = Number.isFinite(startNumber) ? startNumber : 1;

    const headCells = periods.map(period => `
        <th class="text-center papan-period-head" title="${formatDate(period.tanggal_awal)} - ${formatDate(period.tanggal_akhir)}">
            ${period.nama_periode}
        </th>
    `).join('');

    const bodyRows = rows.map((row, index) => {
        const outstanding = row.totalTunggakan > 0
            ? `<span class="text-danger fw-bold">${formatCurrency(row.totalTunggakan)}</span>`
            : '<span class="text-muted">-</span>';

        const statusBadge = row.status === 'berpenghuni'
            ? '<span class="badge bg-success">berpenghuni</span>'
            : '<span class="badge bg-secondary">kosong</span>';

        const cells = row.cells.map(cell => renderCellHtml(cell, opts)).join('');

        return `
            <tr>
                <td class="text-center papan-sticky-col">${firstRowNumber + index}</td>
                <td class="fw-bold papan-sticky-col">${row.nomor_blok_rumah}</td>
                <td class="papan-sticky-col papan-sticky-nama">${row.penghuni_nama}</td>
                <td class="text-center papan-sticky-col">${statusBadge}</td>
                <td class="text-end papan-sticky-col">${outstanding}</td>
                ${cells}
            </tr>
        `;
    }).join('');

    const footCells = periods.map(period =>
        renderFooterCell(period.id, footerSource, opts)
    ).join('');

    return `
        <div class="table-responsive papan-scroll">
            <table class="table table-sm table-bordered mb-0 papan-table align-middle">
                <thead class="table-light">
                    <tr>
                        <th class="text-center papan-sticky-col" style="width: 40px;">No</th>
                        <th class="papan-sticky-col" style="width: 90px;">No. Rumah</th>
                        <th class="papan-sticky-col papan-sticky-nama" style="width: 150px;">Penghuni</th>
                        <th class="text-center papan-sticky-col" style="width: 100px;">Status</th>
                        <th class="text-end papan-sticky-col" style="width: 120px;">Total Tunggakan</th>
                        ${headCells}
                    </tr>
                </thead>
                <tbody>
                    ${bodyRows || '<tr><td colspan="' + (periods.length + 5) + '" class="text-center text-muted py-4">Tidak ada rumah yang cocok dengan filter</td></tr>'}
                </tbody>
                <tfoot class="table-light">
                    <tr>
                        <td colspan="5" class="text-end fw-bold">Jumlah / periode</td>
                        ${footCells}
                    </tr>
                </tfoot>
            </table>
        </div>

<div class="papan-legend mt-2">
            <span class="papan-legend-item"><span class="papan-swatch bg-success"></span> Lunas</span>
            <span class="papan-legend-item"><span class="papan-swatch bg-warning"></span> Belum bayar / sebagian (ikon jam)</span>
            <span class="papan-legend-item"><span class="papan-swatch papan-grey"></span> Tidak ada yang harus dibayar - <strong>bukan tunggakan</strong></span>
            <small class="text-muted d-block mt-1">
                Total Tunggakan hanya menghitung cell kuning pada tahun yang dipilih.
                Cell abu-abu berarti tagihannya belum dibuat, tagihannya 0 rupiah, atau
                (di IPL) termasuk IPL Rumah Kosong - ketiganya bukan tunggakan.
            </small>
        </div>

        ${pager || ''}
    `;
}

// ---------------------------------------------------------------------------
// Modal detail
// ---------------------------------------------------------------------------

function renderPapanShell(pageType, opts) {
    const options = opts || {};
    const title = options.title || 'Papan Status Bayar';
    const subtitle = options.subtitle || '';

    ensurePapanStyles();

    return `
        <div class="row">
            <div class="col-12">
                <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                    <div>
                        <h4 class="mb-0">${title}</h4>
                        <p class="text-muted mb-0">${subtitle}</p>
                    </div>
                    <button class="btn btn-warning text-dark btn-sm" onclick="loadViewsSection()">
                        <i class="bi bi-arrow-left"></i> Back
                    </button>
                </div>

                <div class="card mb-3">
                    <div class="card-body py-2">
                        <div class="row g-2 align-items-end">
                            <div class="col-md-2">
                                <label class="form-label mb-1" for="papan-year">Tahun:</label>
                                <select class="form-select form-select-sm" id="papan-year"></select>
                            </div>
                            <div class="col-md-2">
                                <label class="form-label mb-1" for="papan-search">Cari Rumah/Penghuni:</label>
                                <input type="text" class="form-control form-control-sm" id="papan-search"
                                    placeholder="No. rumah / penghuni / area...">
                            </div>
                            <div class="col-md-2">
                                <label class="form-label mb-1" for="papan-status">Status Hunian:</label>
                                <select class="form-select form-select-sm" id="papan-status">
                                    <option value="">Semua Status</option>
                                    <option value="berpenghuni">Berpenghuni</option>
                                    <option value="kosong">Kosong</option>
                                </select>
                            </div>
                            <div class="col-md-2">
                                <label class="form-label mb-1" for="papan-area">Area:</label>
                                <select class="form-select form-select-sm" id="papan-area">
                                    <option value="">Semua Area</option>
                                </select>
                            </div>
                            <div class="col-md-2 d-flex align-items-center pb-1">
                                <div class="form-check">
                                    <input class="form-check-input" type="checkbox" id="papan-hide-lunas">
                                    <label class="form-check-label" for="papan-hide-lunas">
                                        Hanya yang menunggak
                                    </label>
                                </div>
                            </div>
                            <div class="col-md-2">
                                <label class="form-label mb-1" for="papan-per-page">Baris per halaman:</label>
                                <select class="form-select form-select-sm" id="papan-per-page">
                                    <option value="25">25</option>
                                    <option value="50">50</option>
                                    <option value="100">100</option>
                                    <option value="all">Semua</option>
                                </select>
                            </div>
                            <div class="col-md-2 d-flex gap-2">
                                <button class="btn btn-outline-secondary btn-sm" id="papan-reset">Reset</button>
                                <button class="btn btn-outline-primary btn-sm" id="papan-refresh">
                                    <i class="bi bi-arrow-clockwise"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <div id="papan-summary" class="mb-2"></div>
                <div id="papan-container"></div>

                <div class="modal fade" id="papanDetailModal" tabindex="-1"
                    aria-labelledby="papanDetailModalLabel" aria-hidden="true">
                    <div class="modal-dialog modal-lg modal-dialog-scrollable">
                        <div class="modal-content">
                            <div class="modal-header">
                                <h5 class="modal-title" id="papanDetailModalLabel">Detail Tagihan</h5>
                                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                            </div>
                            <div class="modal-body" id="papanDetailBody"></div>
                            <div class="modal-footer">
                                <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Tutup</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function renderPapanSummary(rows, periods, yearLabel) {
    const totalTunggakan = rows.reduce((sum, row) => sum + row.totalTunggakan, 0);
    const rumahTunggak = rows.filter(row => row.totalTunggakan > 0).length;
    const cellLunas = rows.reduce(
        (sum, row) => sum + row.cells.filter(c => c.state === 'lunas').length, 0
    );
    const cellBelum = rows.reduce(
        (sum, row) => sum + row.cells.filter(c => c.state === 'belum').length, 0
    );

    return `
        <div class="row g-2">
            <div class="col-6 col-md-3">
                <div class="border rounded p-2 text-center bg-white">
                    <strong class="d-block">${rows.length}</strong>
                    <small class="text-muted">Rumah</small>
                </div>
            </div>
            <div class="col-6 col-md-3">
                <div class="border rounded p-2 text-center bg-white">
                    <strong class="d-block">${periods.length}</strong>
                    <small class="text-muted">Periode (${yearLabel})</small>
                </div>
            </div>
            <div class="col-6 col-md-3">
                <div class="border rounded p-2 text-center bg-white">
                    <strong class="d-block text-success">${cellLunas}</strong>
                    <small class="text-muted">Tagihan Lunas</small>
                </div>
            </div>
            <div class="col-6 col-md-3">
                <div class="border rounded p-2 text-center bg-white">
                    <strong class="d-block text-danger">${cellBelum}</strong>
                    <small class="text-muted">Belum Lunas</small>
                </div>
            </div>
        </div>
        ${totalTunggakan > 0 ? `
            <div class="alert alert-danger py-2 mb-2 d-flex justify-content-between align-items-center">
                <span><i class="bi bi-exclamation-triangle"></i>
                    <strong>${rumahTunggak}</strong> rumah menunggak total
                    <strong class="ms-2">${formatCurrency(totalTunggakan)}</strong>
                </span>
            </div>
        ` : ''}
    `;
}

// ---------------------------------------------------------------------------
// Paginasi baris
// ---------------------------------------------------------------------------

// Preferensi jumlah baris per halaman disimpan per papan supaya pilihan user
// tidak hilang saat pindah halaman atau reload. Nilai 'all' disimpan sebagai
// string 'all' oleh resolveItemsPerPage -> Infinity.
const PER_PAGE_STORAGE_KEY = 'papanItemsPerPage';
const DEFAULT_PER_PAGE = 50;

function loadPapanPerPage() {
    try {
        const saved = localStorage.getItem(PER_PAGE_STORAGE_KEY);
        if (saved === 'all') return Infinity;
        const parsed = parseInt(saved, 10);
        if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    } catch (error) {
        console.warn('Gagal membaca preferensi baris per halaman papan:', error);
    }
    return DEFAULT_PER_PAGE;
}

function persistPapanPerPage(perPage) {
    try {
        localStorage.setItem(PER_PAGE_STORAGE_KEY, perPage === Infinity ? 'all' : String(perPage));
    } catch (error) {
        console.warn('Gagal menyimpan preferensi baris per halaman papan:', error);
    }
}

// Hitung halaman valid untuk sebuah himpunan baris hasil filter.
// Caller responsible meng-clamp halaman ke rentang ini setelah filter berubah.
function resolvePageSlice(rows, page, perPage) {
    const total = rows.length;
    const size = perPage === Infinity ? total : Math.max(1, perPage);

    if (total === 0) {
        return { slice: [], page: 1, totalPages: 1, startNumber: 1, startItem: 0, endItem: 0, size };
    }

    const totalPages = Math.max(1, Math.ceil(total / size));
    const current = Math.min(Math.max(1, page || 1), totalPages);
    const startIndex = (current - 1) * size;
    const endIndex = Math.min(startIndex + size, total);

    return {
        slice: rows.slice(startIndex, endIndex),
        page: current,
        totalPages,
        startNumber: startIndex + 1,
        startItem: startIndex + 1,
        endItem: endIndex,
        size
    };
}

// Renderer yang sedang aktif, dipasang tiap render oleh masing-masing papan.
// Dipakai supaya gotoPapanPage() (onclick inline) tahu harus merender ulang
// papan IPL atau papan Air - keduanya memakai shell dan markup yang sama.
let activePapanRenderer = null;
let activePapanPage = 1;

function registerPapanRenderer({ render, getPage, setPage }) {
    activePapanRenderer = { render, getPage, setPage };
}

window.gotoPapanPage = function (page) {
    if (!activePapanRenderer) return;
    activePapanRenderer.setPage(page);
    activePapanRenderer.render();
};

// ---------------------------------------------------------------------------
// Modal detail per bill
// ---------------------------------------------------------------------------

// Registry bill aktif, diisi tiap render supaya onclick inline bisa menemukan datanya
let activeBillIndex = new Map();

function setActiveBillIndex(index) {
    activeBillIndex = index || new Map();
}

function findActiveBill(billId) {
    return activeBillIndex.get(billId) || null;
}

function showPapanDetail(billId) {
    const bill = findActiveBill(billId);
    const body = document.getElementById('papanDetailBody');
    const modalEl = document.getElementById('papanDetailModal');
    if (!body || !modalEl) return;

    const titleEl = document.getElementById('papanDetailModalLabel');

    if (!bill) {
        if (titleEl) titleEl.textContent = 'Detail Tagihan';
        body.innerHTML = '<div class="text-center text-muted py-4">Data tagihan tidak ditemukan.</div>';
        new bootstrap.Modal(modalEl).show();
        return;
    }

    // Nama penghuni sengaja tidak ikut di judul: sudah ada blok "Ditagih ke"
    // sendiri di body, jadi di sini cukup periode dan nomor rumah.
    if (titleEl) {
        titleEl.textContent = `Tagihan ${bill.periode_nama} - ${bill.nomor_blok_rumah}`;
    }

    const nominal = Number(bill.nominal_tagihan) || 0;
    const totalBayar = Number(bill.total_pembayaran) || 0;
    const sisa = Number(bill.sisa_tagihan) || 0;

    const statusBadge = bill.status === 'lunas'
        ? '<span class="badge bg-success">Lunas</span>'
        : `<span class="badge bg-warning text-dark">${bill.status === 'sebagian' ? 'Sebagian' : 'Belum Bayar'}</span>`;

    // Blok khusus air: info meteran yang menjelaskan kenapa nominalnya berbeda
    const meterHtml = bill.has_meteran ? `
        <div class="row g-2 mb-3">
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block">${bill.meteran_periode_sebelumnya ?? '-'}</strong>
                    <small class="text-muted">Meteran sebelumnya</small>
                </div>
            </div>
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block">${bill.meteran_periode_ini ?? '-'}</strong>
                    <small class="text-muted">Meteran ini</small>
                </div>
            </div>
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block">${bill.pemakaian_m3 ?? '-'}</strong>
                    <small class="text-muted">Pemakaian (m&sup3;)</small>
                </div>
            </div>
        </div>
        <p class="text-muted small">
            Tarif: ${formatCurrency(bill.tarif_per_kubik)}/m&sup3;
            ${bill.billing_type ? ` &middot; Tipe: ${bill.billing_type}` : ''}
        </p>
    ` : '';

    const allocations = bill.pembayaran || [];
    const allocationRows = allocations.length > 0
        ? allocations.map(p => `
            <tr>
                <td><small>${formatDate(p.tanggal_alokasi)}</small></td>
                <td class="text-end"><small>${formatCurrency(p.nominal_dialokasikan)}</small></td>
                <td><small>${p.pemasukan?.tanggal ? formatDate(p.pemasukan.tanggal) : '-'}</small></td>
            </tr>
        `).join('')
        : '<tr><td colspan="3" class="text-center text-muted py-3">Belum ada alokasi pembayaran</td></tr>';

    // Siapa yang ditagih pada periode ini. Sama seperti kartu di Administrasi
    // Hunian, nama diambil dari penghuni tagihan, bukan penghuni yang tinggal
    // sekarang - jadi kalau rumah ganti penghuni, nama di baris papan beda dari
    // nama yang benar-benar owe tagihan.
    const penghuniHtml = `
        <div class="d-flex justify-content-between align-items-start border rounded p-2 mb-2 bg-white">
            <div>
                <small class="text-muted d-block">Ditagih ke</small>
                <strong class="${bill.penghuni_berbeda ? 'text-warning' : ''}">${bill.penghuni_nama}</strong>
            </div>
            ${bill.penghuni_berbeda ? `
                <div class="text-end ms-3">
                    <small class="text-muted d-block">Penghuni saat ini</small>
                    <strong>${bill.penghuni_saat_ini_nama || '-'}</strong>
                </div>` : ''}
        </div>
        ${bill.penghuni_berbeda ? `
            <p class="text-muted small mb-3">
                <i class="bi bi-info-circle"></i>
                Pada periode ini tagihan dibuat atas nama penghuni di kiri,
                sedangkan penghuni saat ini sudah berbeda.
            </p>` : ''}
    `;

    body.innerHTML = `
        ${meterHtml}
        ${penghuniHtml}

        <div class="row g-2 mb-3">
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block">${formatCurrency(nominal)}</strong>
                    <small class="text-muted">Nominal Tagihan</small>
                </div>
            </div>
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block text-success">${formatCurrency(totalBayar)}</strong>
                    <small class="text-muted">Total Dibayar</small>
                </div>
            </div>
            <div class="col-4">
                <div class="border rounded p-2 text-center">
                    <strong class="d-block ${sisa > 0 ? 'text-danger' : ''}">${formatCurrency(sisa)}</strong>
                    <small class="text-muted">Sisa Tagihan</small>
                </div>
            </div>
        </div>

        <div class="row g-2 mb-3">
            <div class="col-6 col-md-3">Status: ${statusBadge}</div>
            <div class="col-6 col-md-3"><small>Tanggal Tagihan: ${formatDate(bill.tanggal_tagihan)}</small></div>
            <div class="col-6 col-md-3"><small>Jatuh Tempo: ${formatDate(bill.tanggal_jatuh_tempo)}</small></div>
            <div class="col-6 col-md-3"><small>Periode: ${bill.periode_nama}</small></div>
        </div>

        ${bill.keterangan ? `<div class="alert alert-info py-2"><small><strong>Keterangan:</strong> ${bill.keterangan}</small></div>` : ''}

        <h6 class="mt-3">Alokasi Pembayaran</h6>
        <div class="table-responsive">
            <table class="table table-sm table-striped mb-0">
                <thead>
                    <tr>
                        <th>Tanggal Alokasi</th>
                        <th class="text-end">Nominal</th>
                        <th>Tanggal Pemasukan</th>
                    </tr>
                </thead>
                <tbody>${allocationRows}</tbody>
            </table>
        </div>

        <small class="text-muted d-block mt-3">
            Halaman ini read-only. Pembayaran dicatat dari menu Transaksi &rarr; Pembayaran.
        </small>
    `;

    new bootstrap.Modal(modalEl).show();
}

// ---------------------------------------------------------------------------
// Binding filter
// ---------------------------------------------------------------------------

function bindPapanFilters({ onChange, onPerPageChange }) {
    const yearSelect = document.getElementById('papan-year');
    const searchInput = document.getElementById('papan-search');
    const statusSelect = document.getElementById('papan-status');
    const areaSelect = document.getElementById('papan-area');
    const hideLunas = document.getElementById('papan-hide-lunas');
    const perPageSelect = document.getElementById('papan-per-page');
    const resetBtn = document.getElementById('papan-reset');
    const refreshBtn = document.getElementById('papan-refresh');

    // Setapkan nilai awal selector baris per halaman dari localStorage.
    // Shell hanya dirender sekali per jenis papan, jadi nilai lama bisa masih nempel.
    if (perPageSelect) {
        const saved = loadPapanPerPage();
        perPageSelect.value = saved === Infinity ? 'all' : String(saved);
    }

    if (searchInput) {
        searchInput.addEventListener('input', debounce(() => onChange({ resetPage: true }), 300));
    }
    if (yearSelect) {
        yearSelect.addEventListener('change', () => onChange({ resetPage: true }));
    }
    if (statusSelect) {
        statusSelect.addEventListener('change', () => onChange({ resetPage: true }));
    }
    if (areaSelect) {
        areaSelect.addEventListener('change', () => onChange({ resetPage: true }));
    }
    if (hideLunas) {
        hideLunas.addEventListener('change', () => onChange({ resetPage: true }));
    }
    if (perPageSelect) {
        perPageSelect.addEventListener('change', () => {
            const next = resolveItemsPerPage(perPageSelect.value, DEFAULT_PER_PAGE);
            persistPapanPerPage(next);
            // Minta papan update state-nya. Tanpa ini, render berikutnya masih
            // memakai perPage lama dan pilihan user tidak berlaku sampai papan
            // dimuat ulang.
            if (onPerPageChange) onPerPageChange(next);
            onChange({ resetPage: true });
        });
    }
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            if (statusSelect) statusSelect.value = '';
            if (areaSelect) areaSelect.value = '';
            if (hideLunas) hideLunas.checked = false;
            onChange({ resetYear: true, resetPage: true });
        });
    }
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => onChange({ reload: true }));
    }
}

function readPapanFilters() {
    const value = id => document.getElementById(id)?.value ?? '';
    const checked = id => !!document.getElementById(id)?.checked;

    return {
        year: value('papan-year') || 'all',
        search: value('papan-search'),
        status: value('papan-status'),
        area: value('papan-area'),
        hideLunasOnly: checked('papan-hide-lunas')
    };
}

// Isi opsi dropdown Filter Area dari data yang sudah termuat.
// Mengikuti loadIPLAreaOptionsForFilter() di reports/ipl.js - tidak query terpisah,
// supaya opsi tetap sinkron dengan data papan.
function populateAreaOptions(areas) {
    const select = document.getElementById('papan-area');
    if (!select) return;

    const unique = [...new Set((areas || []).filter(a => a && a !== '-'))].sort();
    select.innerHTML = '<option value="">Semua Area</option>' +
        unique.map(a => `<option value="${a}">${a}</option>`).join('');
}

function renderLoadingState(containerId, message) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = `
        <div class="text-center py-5">
            <div class="spinner-border text-primary" role="status">
                <span class="visually-hidden">Loading...</span>
            </div>
            <p class="mt-2">${message}</p>
        </div>
    `;
}

export {
    ensurePapanStyles,
    loadPapanMasterData,
    loadAllBills,
    loadIplKosongNominals,
    indexBills,
    buildYearOptions,
    filterPeriodsByYear,
    resolveCellState,
    isOutstanding,
    buildRows,
    filterRows,
    renderMatrixTable,
    renderPapanShell,
    renderPapanSummary,
    renderLoadingState,
    populateAreaOptions,
    showPapanDetail,
    setActiveBillIndex,
    loadPapanPerPage,
    persistPapanPerPage,
    resolvePageSlice,
    registerPapanRenderer,
    bindPapanFilters,
    readPapanFilters
};

// onclick inline di dalam cell memanggil fungsi ini lewat global, jadi harus di window
window.showPapanDetail = showPapanDetail;