// Tagihan IPL table module
// Handles table display for IPL billing input per period

import { showToast, formatCurrency } from '../../utils.js';
import { generateTagihanIplForPeriod, getExistingTagihanHunianIds } from './tagihan_ipl-data.js';

// Global state
let currentPeriodeId = null;
let currentHunianData = [];
// Set of hunian IDs that already have an IPL bill for the current period
let existingHunianIds = new Set();

// Display tagihan IPL input form
function displayTagihanIplTable(periodeId, hunianData, existingHunianIdSet = new Set()) {
    currentPeriodeId = periodeId;
    currentHunianData = hunianData;
    existingHunianIds = existingHunianIdSet instanceof Set ? existingHunianIdSet : new Set(existingHunianIdSet || []);

    const tableContainer = document.getElementById('tagihan_ipl-content');

    if (!tableContainer) return;

    const html = `
        <div class="row">
            <div class="col-12">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <h4>Input Tagihan IPL per Periode</h4>
                    <div>
                        <button class="btn btn-success" onclick="generateTagihanIplForCurrentPeriode()">
                            <i class="bi bi-plus-lg"></i> Generate Tagihan IPL
                        </button>
                    </div>
                </div>

                <div class="alert alert-info">
                    <strong>Petunjuk:</strong> Pilih type tagihan untuk setiap rumah. Sistem akan otomatis generate tagihan berdasarkan tarif aktif.
                    ${existingHunianIds.size > 0 ? `
                        <br><strong>Catatan:</strong> <span class="badge bg-warning text-dark">Sudah ada tagihan</span>
                        menandai hunian yang sudah mempunyai tagihan IPL pada periode ini — tagihan tersebut
                        <strong>tidak bisa diinput ulang</strong> untuk mencegah input ganda.
                    ` : ''}
                </div>

                <div class="card">
                    <div class="card-body">
                        <div id="tagihan_ipl-table-container">
                            ${generateTagihanIplInputTableHtml(hunianData, existingHunianIds)}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    tableContainer.innerHTML = html;
}

// Generate table for IPL billing type input
function generateTagihanIplInputTableHtml(hunianData, existingHunianIdSet = new Set()) {
    if (!hunianData || hunianData.length === 0) {
        return `
            <div class="text-center py-4">
                <p class="text-muted">Tidak ada data hunian</p>
            </div>
        `;
    }

    return `
        <div class="table-responsive">
            <table class="table table-striped table-hover">
                <thead class="table-dark">
                    <tr>
                        <th style="width: 50px;">No</th>
                        <th>No. Rumah</th>
                        <th>Status</th>
                        <th>Penghuni</th>
                        <th>Area</th>
                        <th>Type Tagihan IPL</th>
                        <th>Preview Nominal</th>
                    </tr>
                </thead>
                <tbody>
                    ${hunianData.map((hunian, index) => {
                        const hasExistingBill = existingHunianIdSet.has(hunian.id);
                        return `
                        <tr class="${hasExistingBill ? 'table-warning' : ''}">
                            <td>${index + 1}</td>
                            <td>
                                ${hunian.nomor_blok_rumah}
                                ${hasExistingBill ? `
                                    <br>
                                    <span class="badge bg-warning text-dark" title="Hunian ini sudah mempunyai tagihan IPL pada periode ini">
                                        Sudah ada tagihan
                                    </span>
                                ` : ''}
                            </td>
                            <td>
                                <span class="badge ${hunian.status === 'berpenghuni' ? 'bg-success' : 'bg-secondary'}">
                                    ${hunian.status}
                                </span>
                            </td>
                            <td>${hunian.penghuni_saat_ini?.nama_kepala_keluarga || '-'}</td>
                            <td>${hunian.lorong?.nama_lorong || '-'}</td>
                            <td>
                                <select class="form-select form-select-sm ipl-type-select"
                                        data-hunian-id="${hunian.id}"
                                        ${hasExistingBill ? 'disabled title="Hunian sudah punya tagihan pada periode ini"' : ''}
                                        onchange="updateIplTypePreview(this)">
                                    <option value="">Pilih Type</option>
                                    <option value="IPL" ${!hasExistingBill && getDefaultType(hunian) === 'IPL' ? 'selected' : ''}>
                                        IPL Normal
                                    </option>
                                    <option value="IPL_RUMAH_KOSONG" ${!hasExistingBill && getDefaultType(hunian) === 'IPL_RUMAH_KOSONG' ? 'selected' : ''}>
                                        IPL Rumah Kosong
                                    </option>
                                    <option value="DAU" ${!hasExistingBill && getDefaultType(hunian) === 'DAU' ? 'selected' : ''}>
                                        DAU
                                    </option>
                                </select>
                            </td>
                            <td>
                                <span class="ipl-preview" data-hunian-id="${hunian.id}">
                                    ${hasExistingBill ? '-' : getPreviewAmount(getDefaultType(hunian))}
                                </span>
                            </td>
                        </tr>
                    `;}).join('')}
                </tbody>
            </table>
        </div>

        <div class="mt-3">
            <div class="row">
                <div class="col-md-6">
                    <div class="card">
                        <div class="card-body">
                            <h6>Summary:</h6>
                            <p id="ipl-summary">
                                Total rumah: ${hunianData.length}<br>
                                ${existingHunianIdSet.size > 0 ? `
                                    Sudah ada tagihan: ${hunianData.filter(h => existingHunianIdSet.has(h.id)).length} (tidak bisa diinput ulang)<br>
                                    Bisa diinput: ${hunianData.filter(h => !existingHunianIdSet.has(h.id)).length}
                                ` : ''}
                            </p>
                        </div>
                    </div>
                </div>
                <div class="col-md-6">
                    <div class="card">
                        <div class="card-body">
                            <h6>Preview Total Tagihan:</h6>
                            <p id="ipl-total-preview">0</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

// Get default IPL type based on household conditions
function getDefaultType(hunian) {
    if (hunian.status === 'kosong') {
        return 'IPL_RUMAH_KOSONG';
    }
    if (hunian.penghuni_saat_ini?.kondisi_khusus) {
        return 'DAU';
    }
    return 'IPL';
}

// Get preview amount for type
function getPreviewAmount(type) {
    switch (type) {
        case 'IPL': return '70,000'; // Updated from 60,000 to 70,000
        case 'IPL_RUMAH_KOSONG': return '30,000';
        case 'DAU': return '5,000';
        default: return '0';
    }
}

// Update preview when type changes
function updateIplTypePreview(selectElement) {
    const hunianId = selectElement.getAttribute('data-hunian-id');
    const type = selectElement.value;
    const previewElement = document.querySelector(`.ipl-preview[data-hunian-id="${hunianId}"]`);

    if (previewElement) {
        previewElement.textContent = getPreviewAmount(type);
    }

    updateTotalPreview();
}

// Update total preview
function updateTotalPreview() {
    const selects = document.querySelectorAll('.ipl-type-select');
    let total = 0;
    let normal = 0, kosong = 0, dau = 0;

    selects.forEach(select => {
        const type = select.value;
        switch (type) {
            case 'IPL': total += 70000; normal++; break; // Updated from 60,000 to 70,000
            case 'IPL_RUMAH_KOSONG': total += 30000; kosong++; break;
            case 'DAU': total += 5000; dau++; break;
        }
    });

    const totalElement = document.getElementById('ipl-total-preview');
    const summaryElement = document.getElementById('ipl-summary');

    if (totalElement) {
        totalElement.textContent = formatCurrency(total);
    }

    if (summaryElement) {
        summaryElement.innerHTML = `
            Total rumah: ${selects.length}<br>
            IPL Normal: ${normal}<br>
            IPL Kosong: ${kosong}<br>
            DAU: ${dau}
        `;
    }
}

// Generate IPL bills for current period
async function generateTagihanIplForCurrentPeriode() {
    if (!currentPeriodeId || !currentHunianData.length) {
        showToast('Data periode atau hunian tidak tersedia', 'warning');
        return;
    }

    // Collect selected types for each household
    const billingData = [];
    const selects = document.querySelectorAll('.ipl-type-select');

    selects.forEach(select => {
        // Skip disabled selects (hunian already has a bill for this period)
        if (select.disabled) return;

        const hunianId = select.getAttribute('data-hunian-id');
        const type = select.value;

        // Extra safety: skip hunian known to already have a bill
        if (existingHunianIds.has(hunianId)) return;

        if (type) {
            // Find hunian data
            const hunian = currentHunianData.find(h => h.id === hunianId);
            if (hunian) {
                billingData.push({
                    ...hunian,
                    selectedType: type
                });
            }
        }
    });

    if (billingData.length === 0) {
        if (existingHunianIds.size > 0) {
            showToast('Semua hunian pada periode ini sudah mempunyai tagihan IPL. Tidak ada yang perlu diinput ulang.', 'info');
        } else {
            showToast('Pilih type tagihan untuk minimal 1 rumah', 'warning');
        }
        return;
    }

    // Show loading
    const generateBtn = document.querySelector('button[onclick="generateTagihanIplForCurrentPeriode()"]');
    const originalText = generateBtn.innerHTML;
    generateBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Generating...';
    generateBtn.disabled = true;

    try {
        const result = await generateTagihanIplForPeriod(billingData, currentPeriodeId);

        if (result.success) {
            showToast(`Berhasil generate ${result.count} tagihan IPL`, 'success');

            // Refresh the table so newly generated bills are marked & disabled (prevent double input)
            const refreshed = await getExistingTagihanHunianIds(currentPeriodeId);
            if (refreshed.success) {
                displayTagihanIplTable(currentPeriodeId, currentHunianData, refreshed.hunianIds);
            } else {
                console.error('Gagal refresh penanda tagihan yang sudah ada:', refreshed.message);
            }

            setTimeout(() => {
                showToast('Tagihan IPL berhasil dibuat!', 'success');
            }, 1000);
        } else {
            showToast(result.message || 'Gagal generate tagihan', 'danger');
        }
    } catch (error) {
        console.error('Error generating IPL bills:', error);
        showToast('Terjadi kesalahan saat generate tagihan', 'danger');
    } finally {
        generateBtn.innerHTML = originalText;
        generateBtn.disabled = false;
    }
}

export {
    displayTagihanIplTable,
    generateTagihanIplForCurrentPeriode
};

// Global functions for HTML onclick
window.generateTagihanIplForCurrentPeriode = generateTagihanIplForCurrentPeriode;
window.updateIplTypePreview = updateIplTypePreview;
