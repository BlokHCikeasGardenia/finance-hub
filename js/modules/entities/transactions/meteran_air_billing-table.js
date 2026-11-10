// Meteran Air Billing table module
// Handles table display, filtering, and actions for consolidated billing data

import { showToast } from '../../utils.js';
import {
    loadMeteranAirBilling,
    confirmDeleteMeteranAirBilling,
    getOutstandingMeteranAirBillingByHunian,
    setManualOverride,
    clearManualOverride
} from './meteran_air_billing-data.js';
import { showMeteranAirBillingForm } from './meteran_air_billing-form.js';
import { supabase } from '../../config.js';

// Global table state
let meteranAirBillingTableData = [];
let meteranAirBillingCurrentPage = 1;
let meteranAirBillingItemsPerPage = 10;

// Initialize table display
async function initializeMeteranAirBillingTable(containerId = 'meteran_air_billing-table') {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Load initial data
    await loadMeteranAirBillingTableData();

    // Render table
    renderMeteranAirBillingTable(container);

    // Setup filters and search
    setupMeteranAirBillingTableFilters();
}

// Load table data with current filters
async function loadMeteranAirBillingTableData(filters = {}) {
    try {
        const { success, data } = await loadMeteranAirBilling(filters);
        if (success) {
            meteranAirBillingTableData = data;
            return true;
        } else {
            showToast('Error loading data', 'danger');
            return false;
        }
    } catch (error) {
        console.error('Error loading table data:', error);
        showToast('Error loading data', 'danger');
        return false;
    }
}

// Render table HTML
function renderMeteranAirBillingTable(container) {
    const tableHtml = `
        <div class="mb-3">
            <h5>Data Meteran Air & Tagihan</h5>
        </div>

        <!-- Filters -->
        <div class="row mb-3" id="meteran_air_billing-filters">
            <div class="col-md-3">
                <select class="form-select" id="billing-filter-status">
                    <option value="">Semua Status</option>
                    <option value="belum_bayar">Belum Bayar</option>
                    <option value="sebagian">Sebagian</option>
                    <option value="lunas">Lunas</option>
                </select>
            </div>
            <div class="col-md-3">
                <input type="text" class="form-control" id="billing-filter-hunian"
                       placeholder="Cari rumah...">
            </div>
            <div class="col-md-3">
                <input type="text" class="form-control" id="billing-filter-periode"
                       placeholder="Cari periode...">
            </div>
            <div class="col-md-3">
                <button type="button" class="btn btn-outline-secondary" onclick="clearMeteranAirBillingFilters()">
                    <i class="bi bi-x-circle"></i> Clear
                </button>
            </div>
        </div>

        <!-- Table -->
        <div class="table-responsive">
            <table class="table table-striped table-hover">
                <thead class="table-dark">
                    <tr>
                        <th>Rumah</th>
                        <th>Penghuni</th>
                        <th>Periode</th>
                        <th>Meter Saat Ini</th>
                        <th>Meter Sebelumnya</th>
                        <th>Pemakaian (m³)</th>
                        <th>Tarif (Rp/m³)</th>
                        <th>Tagihan (Rp)</th>
                        <th>Status</th>
                        <th>Tanggal Tagihan</th>
                        <th>Aksi</th>
                    </tr>
                </thead>
                <tbody id="meteran_air_billing-table-body">
                    ${renderMeteranAirBillingTableRows()}
                </tbody>
            </table>
        </div>

        <!-- Pagination -->
        <div class="d-flex justify-content-between align-items-center mt-3">
            <div>
                <small class="text-muted">
                    Menampilkan ${getMeteranAirBillingDisplayRange()} dari ${meteranAirBillingTableData.length} data
                </small>
            </div>
            <nav aria-label="Meteran Air Billing pagination">
                <ul class="pagination pagination-sm mb-0" id="meteran_air_billing-pagination">
                    ${renderMeteranAirBillingPagination()}
                </ul>
            </nav>
        </div>
    `;

    container.innerHTML = tableHtml;
}

// Render table rows
function renderMeteranAirBillingTableRows() {
    if (!meteranAirBillingTableData || meteranAirBillingTableData.length === 0) {
        return `
            <tr>
                <td colspan="11" class="text-center text-muted py-4">
                    <i class="bi bi-inbox"></i> Tidak ada data meteran air billing
                </td>
            </tr>
        `;
    }

    const effectiveItemsPerPage = meteranAirBillingItemsPerPage === Infinity ? meteranAirBillingTableData.length : meteranAirBillingItemsPerPage;
    const startIndex = (meteranAirBillingCurrentPage - 1) * effectiveItemsPerPage;
    const endIndex = Math.min(startIndex + effectiveItemsPerPage, meteranAirBillingTableData.length);
    const pageData = meteranAirBillingTableData.slice(startIndex, endIndex);

    return pageData.map(item => `
        <tr>
            <td>${item.hunian?.nomor_blok_rumah || '-'}</td>
            <td>${item.penghuni?.nama_kepala_keluarga || '-'}</td>
            <td>${item.periode?.nama_periode || '-'}</td>
            <td>${formatNumber(item.meteran_periode_ini)}</td>
            <td>${formatNumber(item.meteran_periode_sebelumnya)}</td>
            <td>${formatNumber(item.pemakaian_m3)}</td>
            <td>${formatCurrency(item.tarif_per_kubik)}</td>
            <td>
                ${formatCurrency(item.nominal_tagihan)}
                ${item.is_manual_override ? `
                    <span class="badge bg-warning text-dark ms-1" title="Manual Override: ${item.manual_override_reason || 'Tanpa alasan'}">
                        <i class="bi bi-pencil-square"></i> Manual
                    </span>
                ` : ''}
            </td>
            <td>
                <span class="badge ${getStatusBadgeClass(item.status)}">
                    ${formatStatus(item.status)}
                </span>
            </td>
            <td>${formatDate(item.tanggal_tagihan)}</td>
            <td>
                <div class="btn-group btn-group-sm">
                    <button type="button" class="btn btn-outline-primary btn-sm"
                            onclick="viewMeteranAirBillingDetail('${item.id}')"
                            title="Lihat Detail">
                        <i class="bi bi-eye"></i>
                    </button>
                    <button type="button" class="btn btn-outline-warning btn-sm"
                            onclick="editMeteranAirBilling('${item.id}')"
                            title="Edit">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button type="button" class="btn btn-outline-danger btn-sm"
                            onclick="confirmDeleteMeteranAirBilling('${item.id}')"
                            title="Hapus">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
}

// Render pagination
function renderMeteranAirBillingPagination() {
    const effectiveItemsPerPage = meteranAirBillingItemsPerPage === Infinity ? meteranAirBillingTableData.length : meteranAirBillingItemsPerPage;
    const totalPages = Math.max(1, Math.ceil(meteranAirBillingTableData.length / effectiveItemsPerPage));
    if (totalPages <= 1) return '';

    let paginationHtml = '';

    // Previous button
    if (meteranAirBillingCurrentPage > 1) {
        paginationHtml += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="changeMeteranAirBillingPage(${meteranAirBillingCurrentPage - 1})">
                    <i class="bi bi-chevron-left"></i>
                </a>
            </li>
        `;
    }

    // Page numbers
    const startPage = Math.max(1, meteranAirBillingCurrentPage - 2);
    const endPage = Math.min(totalPages, meteranAirBillingCurrentPage + 2);

    for (let i = startPage; i <= endPage; i++) {
        paginationHtml += `
            <li class="page-item ${i === meteranAirBillingCurrentPage ? 'active' : ''}">
                <a class="page-link" href="#" onclick="changeMeteranAirBillingPage(${i})">${i}</a>
            </li>
        `;
    }

    // Next button
    if (meteranAirBillingCurrentPage < totalPages) {
        paginationHtml += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="changeMeteranAirBillingPage(${meteranAirBillingCurrentPage + 1})">
                    <i class="bi bi-chevron-right"></i>
                </a>
            </li>
        `;
    }

    return paginationHtml;
}

// Setup table filters
function setupMeteranAirBillingTableFilters() {
    const statusFilter = document.getElementById('billing-filter-status');
    const hunianFilter = document.getElementById('billing-filter-hunian');
    const periodeFilter = document.getElementById('billing-filter-periode');

    if (statusFilter) {
        statusFilter.addEventListener('change', () => applyMeteranAirBillingFilters());
    }

    if (hunianFilter) {
        hunianFilter.addEventListener('input', debounce(() => applyMeteranAirBillingFilters(), 300));
    }

    if (periodeFilter) {
        periodeFilter.addEventListener('input', debounce(() => applyMeteranAirBillingFilters(), 300));
    }
}

// Apply filters to table data
async function applyMeteranAirBillingFilters() {
    const statusFilter = document.getElementById('billing-filter-status')?.value || '';
    const hunianFilter = document.getElementById('billing-filter-hunian')?.value?.toLowerCase() || '';
    const periodeFilter = document.getElementById('billing-filter-periode')?.value?.toLowerCase() || '';

    const filters = {};

    if (statusFilter) filters.status = statusFilter;
    if (hunianFilter) filters.hunian_search = hunianFilter;
    if (periodeFilter) filters.periode_search = periodeFilter;

    await loadMeteranAirBillingTableData(filters);
    meteranAirBillingCurrentPage = 1; // Reset to first page
    updateMeteranAirBillingTableDisplay();
}

// Clear all filters
function clearMeteranAirBillingFilters() {
    const statusFilter = document.getElementById('billing-filter-status');
    const hunianFilter = document.getElementById('billing-filter-hunian');
    const periodeFilter = document.getElementById('billing-filter-periode');

    if (statusFilter) statusFilter.value = '';
    if (hunianFilter) hunianFilter.value = '';
    if (periodeFilter) periodeFilter.value = '';

    applyMeteranAirBillingFilters();
}

// Change page
function changeMeteranAirBillingPage(page) {
    meteranAirBillingCurrentPage = page;
    updateMeteranAirBillingTableDisplay();
}

// Update table display after data changes
function updateMeteranAirBillingTableDisplay() {
    const tableBody = document.getElementById('meteran_air_billing-table-body');
    const pagination = document.getElementById('meteran_air_billing-pagination');

    if (tableBody) {
        tableBody.innerHTML = renderMeteranAirBillingTableRows();
    }

    if (pagination) {
        pagination.innerHTML = renderMeteranAirBillingPagination();
    }

    // Update display range info
    const rangeElement = document.querySelector('.text-muted');
    if (rangeElement) {
        rangeElement.textContent = `Menampilkan ${getMeteranAirBillingDisplayRange()} dari ${meteranAirBillingTableData.length} data`;
    }
}

// Get display range text
function getMeteranAirBillingDisplayRange() {
    const effectiveItemsPerPage = meteranAirBillingItemsPerPage === Infinity ? meteranAirBillingTableData.length : meteranAirBillingItemsPerPage;
    const startIndex = (meteranAirBillingCurrentPage - 1) * effectiveItemsPerPage + 1;
    const endIndex = Math.min(startIndex + effectiveItemsPerPage - 1, meteranAirBillingTableData.length);
    return `${startIndex}-${endIndex}`;
}

// View billing detail with modal
async function viewMeteranAirBillingDetail(id) {
    try {
        const { data: billing, error } = await supabase
            .from('meteran_air_billing')
            .select(`
                *,
                periode:periode_id (nama_periode, tanggal_awal, tanggal_akhir),
                hunian:hunian_id (nomor_blok_rumah),
                penghuni:penghuni_id (nama_kepala_keluarga)
            `)
            .eq('id', id)
            .single();

        if (error) throw error;

        const isManualOverride = billing.is_manual_override === true;
        const autoUsage = (billing.meteran_periode_ini || 0) - (billing.meteran_periode_sebelumnya || 0);
        const autoNominal = autoUsage * (billing.tarif_per_kubik || 0);

        const detailHtml = `
            <div class="row">
                <div class="col-md-6">
                    <h6>Informasi Dasar</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Rumah:</strong></td><td>${billing.hunian?.nomor_blok_rumah || '-'}</td></tr>
                        <tr><td><strong>Penghuni:</strong></td><td>${billing.penghuni?.nama_kepala_keluarga || '-'}</td></tr>
                        <tr><td><strong>Periode:</strong></td><td>${billing.periode?.nama_periode || '-'}</td></tr>
                        <tr><td><strong>Status:</strong></td><td><span class="badge ${getStatusBadgeClass(billing.status)}">${formatStatus(billing.status)}</span></td></tr>
                    </table>
                </div>
                <div class="col-md-6">
                    <h6>Data Meteran</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Meter Saat Ini:</strong></td><td>${formatNumber(billing.meteran_periode_ini)} m³</td></tr>
                        <tr><td><strong>Meter Sebelumnya:</strong></td><td>${formatNumber(billing.meteran_periode_sebelumnya)} m³</td></tr>
                        <tr><td><strong>Pemakaian:</strong></td><td>${formatNumber(billing.pemakaian_m3)} m³</td></tr>
                        <tr><td><strong>Tarif per m³:</strong></td><td>${formatCurrency(billing.tarif_per_kubik)}</td></tr>
                    </table>
                </div>
            </div>
            <div class="row mt-3">
                <div class="col-md-6">
                    <h6>Informasi Tagihan</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Nominal Tagihan:</strong></td><td>${formatCurrency(billing.nominal_tagihan)}</td></tr>
                        <tr><td><strong>Sisa Tagihan:</strong></td><td>${formatCurrency(billing.sisa_tagihan)}</td></tr>
                        <tr><td><strong>Total Pembayaran:</strong></td><td>${formatCurrency(billing.total_pembayaran || 0)}</td></tr>
                        <tr><td><strong>Tanggal Tagihan:</strong></td><td>${formatDate(billing.tanggal_tagihan)}</td></tr>
                        <tr><td><strong>Jatuh Tempo:</strong></td><td>${billing.tanggal_jatuh_tempo ? formatDate(billing.tanggal_jatuh_tempo) : '-'}</td></tr>
                    </table>
                </div>
                <div class="col-md-6">
                    <h6>Informasi Tambahan</h6>
                    <table class="table table-sm">
                        <tr><td><strong>Jenis Tagihan:</strong></td><td>${billing.billing_type || '-'}</td></tr>
                        <tr><td><strong>Dibuat:</strong></td><td>${formatDate(billing.created_at)}</td></tr>
                        <tr><td><strong>Diubah:</strong></td><td>${formatDate(billing.updated_at)}</td></tr>
                    </table>
                    ${billing.keterangan ? `<div class="alert alert-info mt-3"><small><i class="bi bi-info-circle"></i> ${billing.keterangan}</small></div>` : ''}
                </div>
            </div>
            ${isManualOverride ? `
            <div class="row mt-3">
                <div class="col-12">
                    <h6>Override Manual</h6>
                    <div class="alert alert-warning">
                        <table class="table table-sm mb-0">
                            <tr>
                                <td><strong>Override Manual:</strong></td>
                                <td><span class="badge bg-warning text-dark">Ya</span></td>
                            </tr>
                            <tr>
                                <td><strong>Alasan:</strong></td>
                                <td>${billing.manual_override_reason || '-'}</td>
                            </tr>
                            <tr>
                                <td><strong>Nominal Manual:</strong></td>
                                <td>${formatCurrency(billing.nominal_tagihan_manual)}</td>
                            </tr>
                            <tr>
                                <td><strong>Nominal Otomatis (Meter × Tarif):</strong></td>
                                <td>${formatCurrency(autoNominal)}</td>
                            </tr>
                            <tr>
                                <td><strong>Diubah Oleh:</strong></td>
                                <td>${billing.manual_override_by || '-'}</td>
                            </tr>
                            <tr>
                                <td><strong>Waktu Override:</strong></td>
                                <td>${billing.manual_override_at ? formatDate(billing.manual_override_at) : '-'}</td>
                            </tr>
                        </table>
                    </div>
                </div>
            </div>
            ` : ''}
        `;

        showModal('Detail Tagihan Air', detailHtml, 'lg');

    } catch (error) {
        console.error('Error loading billing detail:', error);
        showToast('Error loading detail', 'danger');
    }
}

// Edit billing record
async function editMeteranAirBilling(id) {
    try {
        const { data: billing, error } = await supabase
            .from('meteran_air_billing')
            .select(`
                *,
                periode:periode_id (nama_periode),
                hunian:hunian_id (nomor_blok_rumah),
                penghuni:penghuni_id (nama_kepala_keluarga)
            `)
            .eq('id', id)
            .single();

        if (error) throw error;

        const isManualOverride = billing.is_manual_override === true;
        const autoUsage = (billing.meteran_periode_ini || 0) - (billing.meteran_periode_sebelumnya || 0);
        const autoNominal = autoUsage * (billing.tarif_per_kubik || 0);

        const editHtml = `
            <div id="edit-billing-error" class="alert alert-danger d-none" role="alert"></div>
            <form id="edit-billing-form">
                <div class="row">
                    <div class="col-md-6 mb-3">
                        <label class="form-label">Rumah</label>
                        <input type="text" class="form-control" value="${billing.hunian?.nomor_blok_rumah || ''}" readonly>
                    </div>
                    <div class="col-md-6 mb-3">
                        <label class="form-label">Penghuni</label>
                        <input type="text" class="form-control" value="${billing.penghuni?.nama_kepala_keluarga || ''}" readonly>
                    </div>
                </div>
                <div class="row">
                    <div class="col-md-6 mb-3">
                        <label class="form-label">Periode</label>
                        <input type="text" class="form-control" value="${billing.periode?.nama_periode || ''}" readonly>
                    </div>
                    <div class="col-md-6 mb-3">
                        <label for="edit_meter_reading" class="form-label">Meter Saat Ini (m³)</label>
                        <input type="number" class="form-control" id="edit_meter_reading" name="meter_reading"
                               step="0.01" min="0" value="${billing.meteran_periode_ini || 0}" ${isManualOverride ? 'disabled' : 'required'}>
                    </div>
                </div>
                <div class="row">
                    <div class="col-md-6 mb-3">
                        <label for="edit_tarif" class="form-label">Tarif per m³ (Rp)</label>
                        <input type="number" class="form-control" id="edit_tarif" name="tarif"
                               step="0.01" min="0" value="${billing.tarif_per_kubik || 0}" ${isManualOverride ? 'disabled' : 'required'}>
                    </div>
                    <div class="col-md-6 mb-3">
                        <label for="edit_status" class="form-label">Status</label>
                        <select class="form-select" id="edit_status" name="status" required>
                            <option value="belum_bayar" ${billing.status === 'belum_bayar' ? 'selected' : ''}>Belum Bayar</option>
                            <option value="sebagian" ${billing.status === 'sebagian' ? 'selected' : ''}>Sebagian</option>
                            <option value="lunas" ${billing.status === 'lunas' ? 'selected' : ''}>Lunas</option>
                        </select>
                    </div>
                </div>
                <div class="mb-3">
                    <div class="form-check">
                        <input type="checkbox" class="form-check-input" id="edit_manual_override" name="manual_override" ${isManualOverride ? 'checked' : ''}>
                        <label class="form-check-label" for="edit_manual_override">
                            <strong>✏️ Override Manual Nominal Tagihan</strong>
                        </label>
                    </div>
                    <div id="edit_manual_override_fields" class="${isManualOverride ? '' : 'd-none'} mt-2">
                        <div class="row">
                            <div class="col-md-6 mb-3">
                                <label for="edit_manual_nominal" class="form-label required-field">Nominal Manual (Rp):</label>
                                <input type="number" class="form-control" id="edit_manual_nominal" name="manual_nominal"
                                       step="100" min="0" value="${billing.nominal_tagihan_manual || billing.nominal_tagihan || 0}" ${isManualOverride ? 'required' : ''} ${!isManualOverride ? 'disabled' : ''}>
                            </div>
                            <div class="col-md-6 mb-3">
                                <label for="edit_manual_reason" class="form-label required-field">Alasan Override:</label>
                                <input type="text" class="form-control" id="edit_manual_reason" name="manual_reason"
                                       value="${billing.manual_override_reason || ''}"
                                       placeholder="Alasan override manual" maxlength="255" ${isManualOverride ? 'required' : ''} ${!isManualOverride ? 'disabled' : ''}>
                            </div>
                        </div>
                        <div class="alert alert-info small">
                            <i class="bi bi-info-circle"></i>
                            <strong>Info:</strong> Nominal tagihan dihitung otomatis dari (Meter Saat Ini - Meter Sebelumnya) × Tarif.
                            Centang override untuk menggunakan nominal manual.
                            ${isManualOverride ? `<br><small class="text-muted">Nominal otomatis: ${formatCurrency(autoNominal)}</small>` : ''}
                        </div>
                    </div>
                </div>
                <div class="mb-3">
                    <label for="edit_keterangan" class="form-label">Keterangan</label>
                    <textarea class="form-control" id="edit_keterangan" name="keterangan" rows="2">${billing.keterangan || ''}</textarea>
                </div>
                <div class="d-flex gap-2">
                    <button type="submit" class="btn btn-primary">
                        <i class="bi bi-check"></i> Simpan Perubahan
                    </button>
                    <button type="button" class="btn btn-secondary" onclick="closeModal()">Batal</button>
                </div>
            </form>
        `;

        showModal('Edit Tagihan Air', editHtml);

        // Setup form submission
        setTimeout(() => {
            const form = document.getElementById('edit-billing-form');
            if (form) {
                // Setup manual override toggle
                setupEditManualOverrideToggle(billing);
                
                form.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    await handleEditBillingSubmit(id, billing);
                });
            }
        }, 100);

    } catch (error) {
        console.error('Error loading billing for edit:', error);
        showToast('Error loading data for edit', 'danger');
    }
}

// Setup manual override toggle for edit form
function setupEditManualOverrideToggle(billing) {
    const overrideCheckbox = document.getElementById('edit_manual_override');
    const overrideFields = document.getElementById('edit_manual_override_fields');
    const meterReadingInput = document.getElementById('edit_meter_reading');
    const tarifInput = document.getElementById('edit_tarif');
    const manualNominalInput = document.getElementById('edit_manual_nominal');
    const manualReasonInput = document.getElementById('edit_manual_reason');

    if (!overrideCheckbox || !overrideFields) return;

    // Calculate auto nominal from current meter reading and tarif
    const currentReading = parseFloat(meterReadingInput?.value) || 0;
    const previousReading = parseFloat(billing.meteran_periode_sebelumnya) || 0;
    const tarif = parseFloat(tarifInput?.value) || 0;
    const autoNominal = Math.max(0, currentReading - previousReading) * tarif;

    overrideCheckbox.addEventListener('change', function() {
        const isChecked = this.checked;
        overrideFields.classList.toggle('d-none', !isChecked);

        if (isChecked) {
            // Enable manual fields, disable auto-calculation fields
            if (meterReadingInput) {
                meterReadingInput.required = false;
                meterReadingInput.disabled = true;
            }
            if (tarifInput) {
                tarifInput.required = false;
                tarifInput.disabled = true;
            }
            if (manualNominalInput) {
                manualNominalInput.required = true;
                manualNominalInput.disabled = false;
                // Pre-fill with auto-calculated nominal if empty
                if (!manualNominalInput.value && autoNominal > 0) {
                    manualNominalInput.value = autoNominal;
                }
            }
            if (manualReasonInput) {
                manualReasonInput.required = true;
                manualReasonInput.disabled = false;
            }
        } else {
            // Enable auto-calculation fields, disable manual fields
            if (meterReadingInput) {
                meterReadingInput.required = true;
                meterReadingInput.disabled = false;
            }
            if (tarifInput) {
                tarifInput.required = true;
                tarifInput.disabled = false;
            }
            if (manualNominalInput) {
                manualNominalInput.required = false;
                manualNominalInput.disabled = true;
                manualNominalInput.value = '';
            }
            if (manualReasonInput) {
                manualReasonInput.required = false;
                manualReasonInput.disabled = true;
                manualReasonInput.value = '';
            }
        }
    });
}

// Handle edit form submission
async function handleEditBillingSubmit(id, originalBilling) {
    try {
        const meterReading = parseFloat(document.getElementById('edit_meter_reading').value) || 0;
        const tarif = parseFloat(document.getElementById('edit_tarif').value) || 0;
        const status = document.getElementById('edit_status').value;
        const keterangan = document.getElementById('edit_keterangan').value;
        const isManualOverride = document.getElementById('edit_manual_override').checked;

        let billAmount;
        let usage;
        let finalPemakaianM3;
        let finalTarifPerKubik;
        let finalBillingType;
        let manualNominal = null;
        let manualReason = null;

        if (isManualOverride) {
            manualNominal = parseFloat(document.getElementById('edit_manual_nominal').value) || 0;
            manualReason = document.getElementById('edit_manual_reason').value.trim();
            
            // Validation
            if (manualNominal < 0) {
                throw new Error('Nominal manual harus minimal 0');
            }
            if (!manualReason) {
                throw new Error('Alasan override harus diisi');
            }

            billAmount = manualNominal;
            usage = meterReading - (originalBilling.meteran_periode_sebelumnya || 0);
            finalPemakaianM3 = null; // Not used for manual override
            finalTarifPerKubik = null; // Not used for manual override
            finalBillingType = 'manual';
        } else {
            // Recalculate usage and bill amount from meter reading
            usage = meterReading - (originalBilling.meteran_periode_sebelumnya || 0);
            billAmount = usage * tarif;
            finalPemakaianM3 = usage;
            finalTarifPerKubik = tarif;
            finalBillingType = 'automatic';
        }

        const totalPaid = Number(originalBilling.total_pembayaran) || 0;
        const sisa = Math.max(0, billAmount - totalPaid);

        // Determine new status from payments already made (unless manually set to lunas)
        let newStatus = status;
        if (status === 'belum_bayar' && totalPaid > 0 && sisa <= 0) {
            newStatus = 'lunas';
        } else if (status === 'belum_bayar' && totalPaid > 0) {
            newStatus = 'sebagian';
        }

        // Audit trail note
        const changes = [];
        if (meterReading !== originalBilling.meteran_periode_ini) {
            changes.push(`Meter: ${originalBilling.meteran_periode_ini} → ${meterReading}`);
        }
        if (isManualOverride !== originalBilling.is_manual_override) {
            if (isManualOverride) {
                changes.push(`Override manual DIAKTIFKAN: ${manualNominal} (${manualReason})`);
            } else {
                changes.push(`Override manual DINONAKTIFKAN, kembali ke otomatis`);
            }
        } else if (isManualOverride && manualNominal !== originalBilling.nominal_tagihan_manual) {
            changes.push(`Nominal manual: ${originalBilling.nominal_tagihan_manual} → ${manualNominal}`);
        }
        if (status !== originalBilling.status) {
            changes.push(`Status: ${originalBilling.status} → ${status}`);
        }

        const revisionNote = changes.length > 0 
            ? `Perubahan pada ${new Date().toISOString().split('T')[0]}: ${changes.join('; ')}`
            : '';
        const finalKeterangan = originalBilling.keterangan && revisionNote 
            ? `${originalBilling.keterangan} | ${revisionNote}`
            : (revisionNote || originalBilling.keterangan || '');

        const updateData = {
            meteran_periode_ini: meterReading,
            pemakaian_m3: finalPemakaianM3,
            tarif_per_kubik: finalTarifPerKubik,
            nominal_tagihan: billAmount,
            nominal_tagihan_manual: isManualOverride ? manualNominal : null,
            is_manual_override: isManualOverride,
            manual_override_reason: isManualOverride ? manualReason : null,
            manual_override_by: isManualOverride ? (await getCurrentUserId()) : null,
            manual_override_at: isManualOverride ? new Date().toISOString() : null,
            sisa_tagihan: sisa,
            status: newStatus,
            keterangan: finalKeterangan,
            billing_type: finalBillingType
        };

        const { error: updateError } = await supabase
            .from('meteran_air_billing')
            .update(updateData)
            .eq('id', id);

        if (updateError) throw updateError;

        closeModal();
        showToast('Data berhasil diperbarui', 'success');

        // Refresh table
        await loadMeteranAirBillingTableData();
        updateMeteranAirBillingTableDisplay();

    } catch (error) {
        console.error('Error updating billing:', error);
        const errorDiv = document.getElementById('edit-billing-error');
        if (errorDiv) {
            errorDiv.textContent = error.message || 'Terjadi kesalahan saat menyimpan';
            errorDiv.classList.remove('d-none');
        }
    }
}

// Get current user ID
async function getCurrentUserId() {
    try {
        const { data: { user } } = await supabase.auth.getUser();
        return user?.id || null;
    } catch (error) {
        console.error('Error getting current user:', error);
        return null;
    }
}

// Helper functions
function formatNumber(value) {
    if (value === null || value === undefined) return '-';
    return parseFloat(value).toFixed(2);
}

function formatCurrency(amount) {
    if (amount === null || amount === undefined) return '-';
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0
    }).format(amount);
}

function formatDate(dateString) {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleDateString('id-ID');
}

function formatStatus(status) {
    const statusMap = {
        'belum_bayar': 'Belum Bayar',
        'sebagian': 'Sebagian',
        'lunas': 'Lunas'
    };
    return statusMap[status] || status;
}

function getStatusBadgeClass(status) {
    const classMap = {
        'belum_bayar': 'bg-danger',
        'sebagian': 'bg-warning text-dark',
        'lunas': 'bg-success'
    };
    return classMap[status] || 'bg-secondary';
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Export functions for global access
window.showMeteranAirBillingForm = showMeteranAirBillingForm;
window.confirmDeleteMeteranAirBilling = async (id) => {
    // Import the data function and call it directly to avoid recursion
    const { confirmDeleteMeteranAirBilling: dataDelete } = await import('./meteran_air_billing-data.js');
    const result = await dataDelete(id);
    if (result.success) {
        // Refresh table after successful delete
        await loadMeteranAirBillingTableData();
        updateMeteranAirBillingTableDisplay();
        showToast('Data berhasil dihapus', 'success');
    }
    return result;
};
window.changeMeteranAirBillingPage = changeMeteranAirBillingPage;
window.clearMeteranAirBillingFilters = clearMeteranAirBillingFilters;
window.viewMeteranAirBillingDetail = viewMeteranAirBillingDetail;
window.editMeteranAirBilling = editMeteranAirBilling;

export {
    initializeMeteranAirBillingTable,
    loadMeteranAirBillingTableData,
    renderMeteranAirBillingTable,
    applyMeteranAirBillingFilters,
    clearMeteranAirBillingFilters,
    changeMeteranAirBillingPage,
    updateMeteranAirBillingTableDisplay
};
