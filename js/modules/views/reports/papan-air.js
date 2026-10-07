// Papan Bayar Air
// Matrix rumah (baris) x periode (kolom) dari tabel meteran_air_billing.
// Berbeda dari IPL, cell Air selalu menampilkan nominal tagihan - lunas maupun belum.
// Cell hijau = lunas, kuning + jam = belum bayar, abu-abu = rumah kosong / belum ada tagihan.

import { showToast } from '../../utils.js';
import { renderPager } from '../utils.js';
import {
    loadPapanMasterData,
    loadAllBills,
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

const PAGE_TYPE = 'air';

const AIR_PAYMENT_SELECT = `,
    meteran_periode_ini,
    meteran_periode_sebelumnya,
    pemakaian_m3,
    tarif_per_kubik,
    billing_type,
    meteran_air_billing_pembayaran (
        nominal_dialokasikan,
        tanggal_alokasi,
        pemasukan:pemasukan_id (tanggal)
    )`;

let papanAirState = null;

// Halaman aktif dan jumlah baris per halaman untuk papan ini.
function initPapanAirPaging() {
    papanAirState.perPage = loadPapanPerPage();
    papanAirState.page = 1;
    registerPapanRenderer({
        render: renderPapanAir,
        getPage: () => papanAirState?.page || 1,
        setPage: (page) => { if (papanAirState) papanAirState.page = page; }
    });
}

async function fetchPapanAirData() {
    const [{ periods, houses }, bills] = await Promise.all([
        loadPapanMasterData(),
        loadAllBills('meteran_air_billing', AIR_PAYMENT_SELECT)
    ]);

    console.log(`Papan Air: ${periods.length} periode, ${houses.length} rumah, ${bills.length} tagihan`);

    const billsByHouse = indexBills(bills);
    const periodById = new Map(periods.map(p => [p.id, p]));
    const houseById = new Map(houses.map(h => [h.id, h]));

    // Row list = union dari pelanggan air aktif + semua rumah yang punya tagihan air.
    // Pelanggan yang berhenti berlangganan (pelanggan_air = false sekarang) tetap perlu
    // tampil karena riwayat tagihannya masih relevan untuk monitoring.
    const rowHouses = houses.filter(house => {
        if (house.pelanggan_air === true) return true;
        return billsByHouse.has(house.id);
    });

    const billIndex = new Map();
    bills.forEach(bill => {
        const period = periodById.get(bill.periode_id);
        const house = houseById.get(bill.hunian_id);
        if (!period || !house) return;

        // Sama seperti papan IPL: nama di modal mengikuti penghuni yang
        // ditagih, bukan penghuni yang tinggal sekarang.
        const penghuniDitagih = bill.penghuni?.nama_kepala_keluarga || null;
        const penghuniSekarang = house.penghuni_saat_ini?.nama_kepala_keluarga || null;

        billIndex.set(bill.id, {
            ...bill,
            periode_nama: period.nama_periode,
            nomor_blok_rumah: house.nomor_blok_rumah || '-',
            penghuni_nama: penghuniDitagih || penghuniSekarang || '-',
            penghuni_saat_ini_nama: penghuniSekarang,
            penghuni_berbeda: !!(penghuniDitagih && penghuniSekarang && penghuniDitagih !== penghuniSekarang),
            has_meteran: true,
            pembayaran: bill.meteran_air_billing_pembayaran || []
        });
    });

    return { periods, houses: rowHouses, billsByHouse, billIndex };
}

async function loadViewPapanAir() {
    const dashboardContent = document.getElementById('dashboard-content');
    if (dashboardContent) dashboardContent.innerHTML = '';

    const contentDiv = document.getElementById('views-content');
    if (!contentDiv) return;

    if (contentDiv.dataset.papan !== PAGE_TYPE) {
        contentDiv.dataset.papan = PAGE_TYPE;
        contentDiv.innerHTML = renderPapanShell(PAGE_TYPE, {
            title: 'Papan Bayar Air',
            subtitle: 'Status pembayaran Air per rumah per bulan'
        });
    }

    renderLoadingState('papan-container', 'Memuat data tagihan Air...');

    try {
        papanAirState = await fetchPapanAirData();

        const yearInfo = buildYearOptions(papanAirState.periods);
        const yearSelect = document.getElementById('papan-year');
        if (yearSelect) {
            yearSelect.innerHTML = yearInfo.options
                .map(o => `<option value="${o.value}">${o.label}</option>`)
                .join('');
            yearSelect.value = yearInfo.defaultYear;
        }

        papanAirState.defaultYear = yearInfo.defaultYear;
        initPapanAirPaging();

        populateAreaOptions(papanAirState.houses.map(h => h.lorong?.nama_lorong || '-'));

        bindPapanFilters({
            onPerPageChange: (value) => { papanAirState.perPage = value; },
            onChange: (options = {}) => {
                if (options.resetPage) papanAirState.page = 1;
                if (options.resetYear && yearSelect) yearSelect.value = yearInfo.defaultYear;
                if (options.reload) {
                    refreshPapanAir();
                    return;
                }
                renderPapanAir();
            }
        });

        renderPapanAir();
    } catch (error) {
        console.error('Error loading papan Air:', error?.message || error);
        const container = document.getElementById('papan-container');
        if (container) {
            container.innerHTML = `
                <div class="alert alert-danger">
                    <i class="bi bi-exclamation-triangle"></i> Gagal memuat data Air.
                    <br><small>${error?.message || String(error)}</small>
                </div>
            `;
        }
    }
}

function renderPapanAir() {
    if (!papanAirState) return;

    const container = document.getElementById('papan-container');
    const summary = document.getElementById('papan-summary');
    if (!container) return;

    if (papanAirState.perPage === undefined) initPapanAirPaging();

    const filters = readPapanFilters();
    const periods = filterPeriodsByYear(papanAirState.periods, filters.year);

    // Air tidak punya konsep IPL Rumah Kosong. Aturan abu-abunya hanya
    // "tidak ada tagihan" dan "tagihan 0 rupiah", keduanya sudah ditangani
    // resolveCellState(). Tidak perlu ctx sama sekali.
    const ctxForCell = () => ({});

    const rows = buildRows({
        houses: papanAirState.houses,
        billsByHouse: papanAirState.billsByHouse,
        periods,
        ctxForCell
    });

    // Ringkasan dan footer memakai himpunan yang sama - seluruh baris yang lolos
    // filter, bukan hanya baris di halaman ini.
    const filteredRows = filterRows(rows, filters);
    const paging = resolvePageSlice(filteredRows, papanAirState.page, papanAirState.perPage);
    papanAirState.page = paging.page;

    setActiveBillIndex(papanAirState.billIndex);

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
        showNominal: true,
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

async function refreshPapanAir() {
    const container = document.getElementById('papan-container');
    renderLoadingState('papan-container', 'Memuat ulang data tagihan Air...');
    showToast('Memuat ulang papan Air...', 'info');

    try {
        papanAirState = await fetchPapanAirData();
        initPapanAirPaging();
        renderPapanAir();
        showToast('Papan Air diperbarui', 'success');
    } catch (error) {
        console.error('Error refreshing papan Air:', error);
        if (container) {
            container.innerHTML = `<div class="alert alert-danger"><small>${error.message}</small></div>`;
        }
        showToast('Gagal memperbarui papan Air', 'danger');
    }
}

export {
    loadViewPapanAir,
    refreshPapanAir
};

window.loadViewPapanAir = loadViewPapanAir;
window.refreshPapanAir = refreshPapanAir;