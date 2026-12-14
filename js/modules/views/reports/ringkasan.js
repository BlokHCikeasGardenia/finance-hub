// Ringkasan (Financial Summary) Reports Module
// Financial summary reports by category

import { supabase } from '../../config.js';
import { showToast, formatCurrency, loadDataInChunks } from '../../utils.js';
import { calculateDetailedKategoriSaldo } from '../../utils/balance-calculations.js';

// Ekstrak tahun dari nama periode, mis. "Jan 2026" -> 2026, "Jan '26" -> 2026
function parsePeriodYear(namaPeriode) {
    const match4Digit = namaPeriode.match(/(\d{4})/);
    if (match4Digit) return parseInt(match4Digit[1], 10);

    const match2Digit = namaPeriode.match(/'(\d{2})/);
    if (match2Digit) return parseInt('20' + match2Digit[1], 10);

    return null;
}

// Rentang tanggal [awal, akhir] dari daftar periode (null bila kosong)
function getPeriodDateRange(periods) {
    if (!periods || periods.length === 0) return null;

    let start = periods[0].tanggal_awal;
    let end = periods[0].tanggal_akhir;
    for (const p of periods) {
        if (p.tanggal_awal < start) start = p.tanggal_awal;
        if (p.tanggal_akhir > end) end = p.tanggal_akhir;
    }

    return { start: String(start).slice(0, 10), end: String(end).slice(0, 10) };
}

// Jumlah nominal transaksi dengan tanggal dalam [start, end] (inklusif, format YYYY-MM-DD)
function sumNominalInRange(rows, start, end) {
    return rows.reduce((sum, r) => {
        const d = String(r.tanggal || '').slice(0, 10);
        return (d >= start && d <= end) ? sum + (r.nominal || 0) : sum;
    }, 0);
}

// Load Ringkasan View
async function loadViewRingkasan(selectedYear = null) {
    // Clear dashboard content when showing individual view
    const dashboardContent = document.getElementById('dashboard-content');
    if (dashboardContent) {
        dashboardContent.innerHTML = '';
    }

    const contentDiv = document.getElementById('views-content');

    // Aggressive content clearing to prevent showing dashboard cards
    contentDiv.innerHTML = '';
    contentDiv.innerHTML = '<div class="text-center"><div class="spinner-border" role="status"></div><p>Loading Ringkasan data...</p></div>';

    try {
        // Get all periods for year filtering
        const { data: allPeriods, error: periodsError } = await supabase
            .from('periode')
            .select('id, nama_periode, nomor_urut, tanggal_awal, tanggal_akhir')
            .order('nomor_urut');

        if (periodsError) throw periodsError;

        // Extract unique years from period names for filter
        const availableYears = [...new Set(allPeriods.map(p => {
            // Cari tahun dalam format 4 digit (2026) atau 2 digit ('26)
            const match4Digit = p.nama_periode.match(/(\d{4})/);
            const match2Digit = p.nama_periode.match(/'(\d{2})/);

            if (match4Digit) {
                return match4Digit[1];
            } else if (match2Digit) {
                return '20' + match2Digit[1]; // Konversi 2 digit ke 4 digit dengan awalan 20
            }

            return null;
        }).filter(year => year !== null))].sort((a, b) => b - a);

        // Find current active period
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const activePeriod = allPeriods.find(p => {
            const startDate = new Date(p.tanggal_awal);
            const endDate = new Date(p.tanggal_akhir);
            return today >= startDate && today <= endDate;
        });

        let defaultYear;
        if (activePeriod) {
            const yearMatch4 = activePeriod.nama_periode.match(/(\d{4})/);
            const yearMatch2 = activePeriod.nama_periode.match(/'(\d{2})/);

            if (yearMatch4) {
                defaultYear = yearMatch4[1];
            } else if (yearMatch2) {
                defaultYear = '20' + yearMatch2[1];
            } else {
                defaultYear = new Date().getFullYear().toString();
            }
        } else {
            defaultYear = new Date().getFullYear().toString();
        }

        // Normalize selectedYear: null/undefined means current active period year
        if (selectedYear == null) {
            selectedYear = defaultYear; // Use current active period year as default
        }

        // filterYear is used for selector selection and display
        const filterYear = selectedYear;

        // Filter periods by selected year (for transaction filtering)
        let periodsToFilter = allPeriods;
        if (selectedYear !== 'all') {
            periodsToFilter = allPeriods.filter(p => {
                // Cari tahun dalam format 4 digit (2026) atau 2 digit ('26)
                const yearMatch4 = p.nama_periode.match(/(\d{4})/);
                const yearMatch2 = p.nama_periode.match(/'(\d{2})/);

                let periodYear;
                if (yearMatch4) {
                    periodYear = yearMatch4[1];
                } else if (yearMatch2) {
                    periodYear = '20' + yearMatch2[1];
                } else {
                    return false; // Skip jika tidak ada tahun yang ditemukan
                }

                return periodYear === selectedYear;
            });
        }

        // Get all categories with their current balances
        const { data: kategoriData, error: kategoriError } = await supabase
            .from('kategori_saldo')
            .select('id, nama_kategori, saldo_awal, keterangan');

        if (kategoriError) throw kategoriError;

        // Calculate current balance for each category
        const ringkasanData = [];

        if (selectedYear === 'all') {
            // Sumber tunggal: perhitungan detail kumulatif (sama dengan tabel Detail Saldo per Kategori)
            const detailed = await calculateDetailedKategoriSaldo();
            for (const item of detailed) {
                ringkasanData.push({
                    nama_kategori: item.nama_kategori,
                    saldo_awal: item.saldo_awal,
                    total_pemasukan: item.total_pemasukan,
                    total_pengeluaran: item.total_pengeluaran,
                    saldo_saat_ini: item.saldo_akhir,
                    keterangan: item.keterangan || '-'
                });
            }
        } else {
            // Mode per tahun: muat semua transaksi sekali via chunked loading
            // (hindari batas 1000 baris per query), lalu filter per kategori di memori.
            const kategoriIds = (kategoriData || []).map(k => k.id);

            const [allPemasukan, allPengeluaran] = await Promise.all([
                loadDataInChunks('pemasukan', { select: 'kategori_id, nominal, tanggal', orderBy: 'id', filters: { kategori_id: kategoriIds } }),
                loadDataInChunks('pengeluaran', { select: 'kategori_id, nominal, tanggal', orderBy: 'id', filters: { kategori_id: kategoriIds } })
            ]);

            const pemasukanByKategori = {};
            const pengeluaranByKategori = {};
            (allPemasukan || []).forEach(item => {
                if (!pemasukanByKategori[item.kategori_id]) pemasukanByKategori[item.kategori_id] = [];
                pemasukanByKategori[item.kategori_id].push(item);
            });
            (allPengeluaran || []).forEach(item => {
                if (!pengeluaranByKategori[item.kategori_id]) pengeluaranByKategori[item.kategori_id] = [];
                pengeluaranByKategori[item.kategori_id].push(item);
            });

            const targetYear = parseInt(selectedYear, 10);

            // Saldo awal tahun terpilih = saldo sistem + kumulatif tahun-tahun sebelumnya
            const periodsUntilPreviousYear = allPeriods.filter(p => {
                const y = parsePeriodYear(p.nama_periode);
                return y !== null && y < targetYear;
            });
            const prevRange = getPeriodDateRange(periodsUntilPreviousYear);

            // Transaksi hanya dalam rentang periode tahun terpilih
            const yearRange = getPeriodDateRange(periodsToFilter);

            for (const kategori of kategoriData || []) {
                const pemasukanRows = pemasukanByKategori[kategori.id] || [];
                const pengeluaranRows = pengeluaranByKategori[kategori.id] || [];

                let saldoAwalTahunIni = kategori.saldo_awal || 0;
                if (prevRange) {
                    saldoAwalTahunIni += sumNominalInRange(pemasukanRows, prevRange.start, prevRange.end)
                                        - sumNominalInRange(pengeluaranRows, prevRange.start, prevRange.end);
                }

                let totalPemasukan = 0;
                let totalPengeluaran = 0;
                if (yearRange) {
                    totalPemasukan = sumNominalInRange(pemasukanRows, yearRange.start, yearRange.end);
                    totalPengeluaran = sumNominalInRange(pengeluaranRows, yearRange.start, yearRange.end);
                }

                ringkasanData.push({
                    nama_kategori: kategori.nama_kategori,
                    saldo_awal: saldoAwalTahunIni,  // Kolom "Saldo Awal" = saldo awal tahun ini
                    total_pemasukan: totalPemasukan,
                    total_pengeluaran: totalPengeluaran,
                    saldo_saat_ini: saldoAwalTahunIni + totalPemasukan - totalPengeluaran,  // Kolom "Saldo Saat Ini" = saldo akhir tahun ini
                    keterangan: kategori.keterangan || '-'
                });
            }
        }

        // Sort data by custom order: IPL, Air, Aula, Lainnya
        const categoryOrder = ['IPL', 'Air', 'Aula', 'Lainnya'];
        ringkasanData.sort((a, b) => {
            const orderA = categoryOrder.indexOf(a.nama_kategori);
            const orderB = categoryOrder.indexOf(b.nama_kategori);
            return orderA - orderB;
        });

        // Calculate total summary
        const totalSaldoAwal = ringkasanData.reduce((sum, item) => sum + item.saldo_awal, 0);
        const totalPemasukanAll = ringkasanData.reduce((sum, item) => sum + item.total_pemasukan, 0);
        const totalPengeluaranAll = ringkasanData.reduce((sum, item) => sum + item.total_pengeluaran, 0);
        const totalSaldoSaatIni = ringkasanData.reduce((sum, item) => sum + item.saldo_saat_ini, 0);

        // Create dynamic title and info text based on selected year
        const isAllYearsMode = selectedYear === 'all';

        const displayYear = isAllYearsMode ? null : selectedYear;

        const dynamicTitle = 'Ringkasan Saldo';

        const titleBadge = isAllYearsMode
            ? '<span class="badge bg-secondary ms-2">Semua Tahun</span>'
            : `<span class="badge bg-primary ms-2">${displayYear}</span>`;

        const infoText = isAllYearsMode
            ? 'Ringkasan saldo kumulatif dari semua periode'
            : `Ringkasan saldo tahun ${displayYear} (saldo awal dari akhir ${parseInt(displayYear) - 1} + transaksi ${displayYear})`;

        const selectorClass = selectedYear === 'all'
            ? 'form-select form-select-sm'
            : 'form-select form-select-sm border-primary';

        const html = `
            <div class="row">
                <div class="col-12">
                    <div class="d-flex justify-content-between align-items-center mb-3">
                        <h4>${dynamicTitle}${titleBadge}</h4>
                        <div class="d-flex gap-2 align-items-center">
                            <div class="d-flex align-items-center gap-2">
                                <i class="bi bi-calendar3 text-primary"></i>
                                <label for="ringkasan-year-select" class="form-label mb-0 fw-bold">Filter Tahun:</label>
                                <select class="${selectorClass}" id="ringkasan-year-select" style="width: auto;">
                                    <option value="all">📊 Semua Tahun</option>
                                    ${availableYears.map(year => `<option value="${year}" ${year === filterYear ? 'selected' : ''}>📅 ${year}</option>`).join('')}
                                </select>
                            </div>
                        <button class="btn btn-warning text-dark" onclick="loadViewsSection()">
                            <i class="bi bi-arrow-left"></i> Back
                        </button>
                        </div>
                    </div>

                    <!-- Info Banner -->
                    <div class="alert alert-info d-flex align-items-center mb-3">
                        <i class="bi bi-info-circle-fill me-2"></i>
                        <div>
                            <strong>Periode Data:</strong> ${infoText}
                        </div>
                    </div>

                    <!-- Detailed Table -->
                    <div class="table-responsive">
                        <table class="table table-striped table-hover">
                            <thead class="table-secondary">
                                <tr>
                                    <th>Kategori</th>
                                    <th class="text-end">Saldo Awal</th>
                                    <th class="text-end">Total Pemasukan</th>
                                    <th class="text-end">Total Pengeluaran</th>
                                    <th class="text-end">Saldo Saat Ini</th>
                                    <th>Keterangan</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${ringkasanData.map(item => `
                                    <tr>
                                        <td><strong>${item.nama_kategori}</strong></td>
                                        <td class="text-end">${formatCurrency(item.saldo_awal)}</td>
                                        <td class="text-end text-success fw-bold">${formatCurrency(item.total_pemasukan)}</td>
                                        <td class="text-end text-danger fw-bold">${formatCurrency(item.total_pengeluaran)}</td>
                                        <td class="text-end fw-bold ${item.saldo_saat_ini >= 0 ? 'text-success' : 'text-danger'}">${formatCurrency(item.saldo_saat_ini)}</td>
                                        <td>${item.keterangan}</td>
                                    </tr>
                                `).join('')}
                                <tr class="table-secondary fw-bold">
                                    <td><strong>TOTAL</strong></td>
                                    <td class="text-end"><strong>${formatCurrency(totalSaldoAwal)}</strong></td>
                                    <td class="text-end text-success"><strong>${formatCurrency(totalPemasukanAll)}</strong></td>
                                    <td class="text-end text-danger"><strong>${formatCurrency(totalPengeluaranAll)}</strong></td>
                                    <td class="text-end ${totalSaldoSaatIni >= 0 ? 'text-success' : 'text-danger'}"><strong>${formatCurrency(totalSaldoSaatIni)}</strong></td>
                                    <td class="text-muted">Total semua kategori</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <div class="mt-3">
                        <button class="btn btn-outline-primary" onclick="refreshViewRingkasan()">
                            <i class="bi bi-arrow-clockwise"></i> Refresh Data
                        </button>
                    </div>
                </div>
            </div>
        `;

        contentDiv.innerHTML = html;

        // Initialize year selector
        setTimeout(() => {
            initializeRingkasanYearSelector();
        }, 100);

    } catch (error) {
        console.error('Error loading ringkasan view:', error);
        contentDiv.innerHTML = '<p class="text-danger">Error loading ringkasan data</p>';
    }
}

// Refresh Ringkasan View
function refreshViewRingkasan() {
    const yearSelect = document.getElementById('ringkasan-year-select');
    const selectedYear = yearSelect ? yearSelect.value : 'all';
    loadViewRingkasan(selectedYear);
}

// Initialize year selector
function initializeRingkasanYearSelector() {
    const yearSelect = document.getElementById('ringkasan-year-select');
    if (yearSelect) {
        yearSelect.addEventListener('change', (e) => {
            const selectedYear = e.target.value;
            loadViewRingkasan(selectedYear);
        });
    }
}

export {
    loadViewRingkasan,
    refreshViewRingkasan,
    initializeRingkasanYearSelector
};

// Backward compatibility for global window functions
window.loadViewRingkasan = loadViewRingkasan;
window.refreshViewRingkasan = refreshViewRingkasan;
window.initializeRingkasanYearSelector = initializeRingkasanYearSelector;
