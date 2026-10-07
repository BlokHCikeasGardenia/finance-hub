// Papan Bayar IPL
// Matrix rumah (baris) x periode (kolom) dari tabel tagihan_ipl.
// Cell hijau = lunas, kuning + jam = belum bayar, abu-abu = rumah kosong / belum ada tagihan.

import { showToast } from '../../utils.js';
import { renderPager } from '../utils.js';
import { isIplKosongBill as isIplKosongBillFn } from '../../utils/ipl-kosong.js';
import {
    loadPapanMasterData,
    loadAllBills,
    loadIplKosongNominals,
    indexBills,
    buildYearOptions,
    filterPeriodsByYear,
    buildRows,
    filterRows,
    renderMatrixTable,
    renderPapanShell,
    renderPapanSummary,
    renderLoadingState,
    setActiveBillIndex,
    populateAreaOptions,
    bindPapanFilters,
    readPapanFilters,
    loadPapanPerPage,
    resolvePageSlice,
    registerPapanRenderer
} from './papan-common.js';

const PAGE_TYPE = 'ipl';

const IPL_PAYMENT_SELECT = `,
    tarif_per_bulan,
    tagihan_ipl_pembayaran (
        nominal_dialokasikan,
        tanggal_alokasi,
        pemasukan:pemasukan_id (tanggal)
    )`;

let papanIplState = null;

// Halaman aktif dan jumlah baris per halaman untuk papan ini.
// Disimpan di state (bukan module-level) supaya pindah ke Papan Air tidak
// mewarisi halaman yang tidak relevan.
function initPapanIplPaging() {
    papanIplState.perPage = loadPapanPerPage();
    papanIplState.page = 1;
    registerPapanRenderer({
        render: renderPapanIPL,
        getPage: () => papanIplState?.page || 1,
        setPage: (page) => { if (papanIplState) papanIplState.page = page; }
    });
}

async function fetchPapanIplData() {
    const [{ periods, houses }, bills, kosongNominals] = await Promise.all([
        loadPapanMasterData(),
        loadAllBills('tagihan_ipl', IPL_PAYMENT_SELECT),
        loadIplKosongNominals()
    ]);

    console.log(`Papan IPL: ${periods.length} periode, ${houses.length} rumah, ${bills.length} tagihan`);

    const billsByHouse = indexBills(bills);
    const periodById = new Map(periods.map(p => [p.id, p]));
    const houseById = new Map(houses.map(h => [h.id, h]));

    // Registry untuk modal detail (dipanggil dari onclick inline)
    const billIndex = new Map();
    bills.forEach(bill => {
        const period = periodById.get(bill.periode_id);
        const house = houseById.get(bill.hunian_id);
        if (!period || !house) return;

        // Nama di modal mengikuti penghuni yang benar-benar ditagih pada periode
        // itu (bill.penghuni), bukan penghuni yang tinggal sekarang - keduanya
        // bisa berbeda kalau rumah sudah ganti penghuni. Tagihan IPL lama
        // (sebelum ada penghuni_id) tidak punya data itu, jadi jatuh ke nama
        // penghuni saat ini.
        const penghuniDitagih = bill.penghuni?.nama_kepala_keluarga || null;
        const penghuniSekarang = house.penghuni_saat_ini?.nama_kepala_keluarga || null;

        billIndex.set(bill.id, {
            ...bill,
            periode_nama: period.nama_periode,
            nomor_blok_rumah: house.nomor_blok_rumah || '-',
            penghuni_nama: penghuniDitagih || penghuniSekarang || '-',
            penghuni_saat_ini_nama: penghuniSekarang,
            penghuni_berbeda: !!(penghuniDitagih && penghuniSekarang && penghuniDitagih !== penghuniSekarang),
            has_meteran: false,
            pembayaran: bill.tagihan_ipl_pembayaran || []
        });
    });

    return { periods, houses, billsByHouse, kosongNominals, billIndex };
}

async function loadViewPapanIPL() {
    const dashboardContent = document.getElementById('dashboard-content');
    if (dashboardContent) dashboardContent.innerHTML = '';

    const contentDiv = document.getElementById('views-content');
    if (!contentDiv) return;

    if (contentDiv.dataset.papan !== PAGE_TYPE) {
        contentDiv.dataset.papan = PAGE_TYPE;
        contentDiv.innerHTML = renderPapanShell(PAGE_TYPE, {
            title: 'Papan Bayar IPL',
            subtitle: 'Status pembayaran IPL per rumah per bulan'
        });
    }

    renderLoadingState('papan-container', 'Memuat data tagihan IPL...');

    try {
        papanIplState = await fetchPapanIplData();

        const yearInfo = buildYearOptions(papanIplState.periods);
        const yearSelect = document.getElementById('papan-year');
        if (yearSelect) {
            yearSelect.innerHTML = yearInfo.options
                .map(o => `<option value="${o.value}">${o.label}</option>`)
                .join('');
            yearSelect.value = yearInfo.defaultYear;
        }

        papanIplState.defaultYear = yearInfo.defaultYear;
        initPapanIplPaging();

        // Opsi Area dari seluruh rumah yang dimuat, supaya tetap sinkron
        // walaupun user sedang memfilter baris
        populateAreaOptions(papanIplState.houses.map(h => h.lorong?.nama_lorong || '-'));

        bindPapanFilters({
            onPerPageChange: (value) => { papanIplState.perPage = value; },
            onChange: (options = {}) => {
                if (options.resetPage) papanIplState.page = 1;
                if (options.resetYear && yearSelect) yearSelect.value = yearInfo.defaultYear;
                if (options.reload) {
                    refreshPapanIPL();
                    return;
                }
                renderPapanIPL();
            }
        });

        renderPapanIPL();
    } catch (error) {
        console.error('Error loading papan IPL:', error?.message || error);
        const container = document.getElementById('papan-container');
        if (container) {
            container.innerHTML = `
                <div class="alert alert-danger">
                    <i class="bi bi-exclamation-triangle"></i> Gagal memuat data IPL.
                    <br><small>${error?.message || String(error)}</small>
                </div>
            `;
        }
    }
}

function renderPapanIPL() {
    if (!papanIplState) return;

    const container = document.getElementById('papan-container');
    const summary = document.getElementById('papan-summary');
    if (!container) return;

    if (papanIplState.perPage === undefined) initPapanIplPaging();

    const filters = readPapanFilters();
    const periods = filterPeriodsByYear(papanIplState.periods, filters.year);
    const kosongNominals = papanIplState.kosongNominals;

    // Deteksi IPL Rumah Kosong per periode dari tagihannya, bukan dari
    // status hunian saat ini. Status hunian sengaja tidak dipakai: kolom Status
    // dan filter Status Hunian tetap ada, tapi tidak lagi memengaruhi warna cell.
    // Tagihan tidak punya kolom type_tarif, jadi pencocokan ke tarif_ipl (lewat
    // helper isIplKosongBill) adalah satu-satunya opsi.
    const ctxForCell = (house, period, bill) => ({
        isIplKosongBill: isIplKosongBillFn(bill, kosongNominals)
    });

    const rows = buildRows({
        houses: papanIplState.houses,
        billsByHouse: papanIplState.billsByHouse,
        periods,
        ctxForCell
    });

    // Ringkasan DAN footer memakai himpunan yang sama: seluruh baris yang lolos
    // filter, bukan hanya baris di halaman ini. Kalau ringkasan dihitung dari
    // semua rumah sementara footer dari hasil filter, keduanya akan/show
    // angka berbeda begitu user memakai filter.
    const filteredRows = filterRows(rows, filters);
    const paging = resolvePageSlice(filteredRows, papanIplState.page, papanIplState.perPage);
    papanIplState.page = paging.page;

    setActiveBillIndex(papanIplState.billIndex);

    if (summary) {
        summary.innerHTML = renderPapanSummary(filteredRows, periods, filters.year === 'all' ? 'semua' : filters.year);
    }

    if (periods.length === 0) {
        container.innerHTML = '<div class="alert alert-warning">Belum ada data periode.</div>';
        return;
    }

    container.innerHTML = renderMatrixTable({
        periods,
        rows: paging.slice,
        footerRows: filteredRows,
        startNumber: paging.startNumber,
        showNominal: false,
        pageType: PAGE_TYPE,
        pager: renderPager({
            currentPage: paging.page,
            totalPages: paging.totalPages,
            totalItems: filteredRows.length,
            startItem: paging.startItem,
            endItem: paging.endItem,
            goToFn: 'gotoPapanPage'
        })
    });
}

async function refreshPapanIPL() {
    const container = document.getElementById('papan-container');
    renderLoadingState('papan-container', 'Memuat ulang data tagihan IPL...');
    showToast('Memuat ulang papan IPL...', 'info');

    try {
        papanIplState = await fetchPapanIplData();
        initPapanIplPaging();
        renderPapanIPL();
        showToast('Papan IPL diperbarui', 'success');
    } catch (error) {
        console.error('Error refreshing papan IPL:', error);
        if (container) {
            container.innerHTML = `<div class="alert alert-danger"><small>${error.message}</small></div>`;
        }
        showToast('Gagal memperbarui papan IPL', 'danger');
    }
}

export {
    loadViewPapanIPL,
    refreshPapanIPL
};

window.loadViewPapanIPL = loadViewPapanIPL;
window.refreshPapanIPL = refreshPapanIPL;