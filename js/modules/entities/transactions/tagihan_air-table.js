// Tagihan Air table module
// Handles bulk meter reading input for water billing per period
// Similar to IPL table but for meter readings instead of billing types

import { supabase } from '../../config.js';
import { showToast, formatCurrency, showConfirm } from '../../utils.js';
import { generateMeteranAirBilling, getExistingMeteranAirByPeriod } from './meteran_air_billing-data.js';
import { getTarifAirForDate } from '../../entities/master/tarif_air-data.js';
import { loadHunian } from '../master/hunian.js';

// Global state
let currentPeriodeId = null;
let currentHunianData = [];
let currentPeriodeData = null;
// Map of hunian_id -> existing meteran air record for the currently loaded period
let existingMeteranData = new Map();

// Load bulk meter reading input for a period
async function loadTagihanAirInput(periodeId) {
    try {
        // Get periode details
        const { data: periode, error: periodeError } = await supabase
            .from('periode')
            .select('*')
            .eq('id', periodeId)
            .single();

        if (periodeError) throw periodeError;

        currentPeriodeId = periodeId;
        currentPeriodeData = periode;

        // Load household data (only water customers)
        const { success, data: hunianData } = await loadHunian(false);
        if (!success) {
            showToast('Gagal memuat data hunian', 'danger');
            return;
        }

        // Filter only households that are water customers
        const waterCustomers = hunianData.filter(h => h.pelanggan_air === true);

        currentHunianData = waterCustomers;

        // Check which households already have meter readings for this period (Option C: editable)
        existingMeteranData = new Map();
        let existingCount = 0;
        const existingResult = await getExistingMeteranAirByPeriod(periodeId);
        if (existingResult.success && Array.isArray(existingResult.data)) {
            existingCount = existingResult.data.length;
            existingResult.data.forEach(record => {
                if (record.hunian_id) {
                    existingMeteranData.set(record.hunian_id, record);
                }
            });
        } else {
            // Never fail silently — warn that the duplicate check could not run
            console.error('Gagal memuat data meteran yang sudah ada:', existingResult.message);
            showToast('Peringatan: gagal memuat data meteran yang sudah ada pada periode ini. Pengecekan input ganda mungkin tidak akurat.', 'warning');
        }

        if (existingCount > 0) {
            showToast(
                `${existingCount} hunian sudah mempunyai data meteran pada periode ini. Angkanya ditampilkan dan masih bisa direvisi (kecuali tagihan yang sudah lunas).`,
                'info'
            );
        }

        // Display the input table (with existing readings prefilled & editable)
        displayTagihanAirInputTable(waterCustomers, periode);

    } catch (error) {
        console.error('Error loading tagihan air input:', error);
        showToast('Error loading tagihan air input', 'danger');
    }
}

// Display bulk meter reading input table
function displayTagihanAirInputTable(hunianData, periode) {
    const tableContainer = document.getElementById('tagihan_air-content');

    if (!tableContainer) return;

    const html = `
        <div class="row">
            <div class="col-12">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <h4>Input Meteran Air - ${periode.nama_periode}</h4>
                    <div>
                        <button class="btn btn-success" onclick="generateTagihanAirForCurrentPeriode()">
                            <i class="bi bi-plus-lg"></i> Generate Tagihan Air
                        </button>
                    </div>
                </div>

                <div class="alert alert-info">
                    <strong>Petunjuk:</strong> Masukkan angka meteran air bulan ini untuk setiap rumah.
                    Sistem akan otomatis menghitung pemakaian dan tagihan berdasarkan tarif air aktif.
                    ${existingMeteranData.size > 0 ? `
                        <br><strong>Catatan:</strong>
                        <span class="badge bg-warning text-dark">Sudah ada</span>
                        = hunian sudah mempunyai data meteran pada periode ini (angkanya ditampilkan dan masih bisa direvisi, tagihan dihitung ulang saat generate).
                        <span class="badge bg-secondary">Lunas</span>
                        = tagihan sudah lunas, angka terkunci — revisi hanya bisa lewat menu Meteran Air Billing.
                    ` : ''}
                </div>

                <div class="card">
                    <div class="card-body">
                        <div id="tagihan_air-table-container">
                            ${generateTagihanAirInputTableHtml(hunianData, periode)}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    tableContainer.innerHTML = html;

    // Setup input event listeners after DOM is updated
    setTimeout(() => setupBulkInputEventListeners(), 200);
}

// Generate table for bulk meter reading input
function generateTagihanAirInputTableHtml(hunianData, periode) {
    if (!hunianData || hunianData.length === 0) {
        return `
            <div class="text-center py-4">
                <p class="text-muted">Tidak ada data rumah pelanggan air</p>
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
                        <th>Penghuni</th>
                        <th>Area</th>
                        <th>Meteran Bulan Lalu</th>
                        <th>Meteran Bulan Ini</th>
                        <th>Pemakaian (m³)</th>
                        <th>Tagihan (Otomatis)</th>
                        <th>
                            <div class="form-check form-check-sm">
                                <input type="checkbox" class="form-check-input" id="bulk_override_all" title="Override Manual Semua">
                                <label class="form-check-label small" for="bulk_override_all">Override Manual</label>
                            </div>
                        </th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
                    ${hunianData.map((hunian, index) => {
                        const existing = existingMeteranData.get(hunian.id);
                        const isLocked = existing && existing.status === 'lunas';
                        const existingOverride = existing && existing.is_manual_override;
                        const existingManualNominal = existing ? existing.nominal_tagihan_manual : 0;
                        const existingManualReason = existing ? existing.manual_override_reason : '';
                        return `
                        <tr data-hunian-id="${hunian.id}" class="${existing ? (isLocked ? 'table-secondary' : 'table-warning') : ''}">
                            <td>${index + 1}</td>
                            <td>
                                ${hunian.nomor_blok_rumah}
                                ${existing ? (isLocked
                                    ? '<br><span class="badge bg-secondary" title="Tagihan sudah lunas - angka terkunci">Lunas</span>'
                                    : '<br><span class="badge bg-warning text-dark" title="Sudah ada data meteran - angka bisa direvisi">Sudah ada</span>')
                                : ''}
                            </td>
                            <td>${hunian.penghuni_saat_ini?.nama_kepala_keluarga || '-'}</td>
                            <td>${hunian.lorong?.nama_lorong || '-'}</td>
                            <td>
                                <span class="previous-reading" data-hunian-id="${hunian.id}">
                                    ${existing && existing.meteran_periode_sebelumnya != null ? existing.meteran_periode_sebelumnya : getPreviousReadingText(hunian.id)}
                                </span>
                            </td>
                            <td>
                                <input type="number"
                                       class="form-control form-control-sm current-reading-input"
                                       data-hunian-id="${hunian.id}"
                                       placeholder="0"
                                       min="0"
                                       step="0.01"
                                       value="${existing ? existing.meteran_periode_ini : ''}"
                                       ${isLocked ? 'disabled title="Tagihan sudah lunas - angka terkunci"' : ''}>
                            </td>
                            <td>
                                <span class="usage-preview" data-hunian-id="${hunian.id}">${existing ? (existing.pemakaian_m3 ?? 0) + ' m³' : '0 m³'}</span>
                            </td>
                            <td>
                                <span class="billing-preview" data-hunian-id="${hunian.id}">${existing ? formatCurrency(existing.nominal_tagihan || 0) : '0'}</span>
                            </td>
                            <td>
                                <div class="d-flex align-items-center gap-2">
                                    <div class="form-check form-check-sm">
                                        <input type="checkbox"
                                               class="form-check-input bulk-override-checkbox"
                                               data-hunian-id="${hunian.id}"
                                               ${existingOverride ? 'checked' : ''}
                                               ${isLocked ? 'disabled' : ''}
                                               title="Override nominal tagihan manual">
                                    </div>
                                    <div class="bulk-manual-fields d-none" data-hunian-id="${hunian.id}">
                                        <input type="number"
                                               class="form-control form-control-sm bulk-manual-nominal"
                                               data-hunian-id="${hunian.id}"
                                               placeholder="Nominal"
                                               min="0"
                                               step="100"
                                               value="${existingOverride ? existingManualNominal : ''}"
                                               ${isLocked || !existingOverride ? 'disabled' : ''}
                                               style="width: 100px;">
                                        <input type="text"
                                               class="form-control form-control-sm bulk-manual-reason"
                                               data-hunian-id="${hunian.id}"
                                               placeholder="Alasan"
                                               maxlength="100"
                                               value="${existingOverride ? existingManualReason : ''}"
                                               ${isLocked || !existingOverride ? 'disabled' : ''}
                                               style="width: 120px;">
                                    </div>
                                </div>
                            </td>
                            <td>
                                <span class="status-indicator" data-hunian-id="${hunian.id}">
                                    ${existing
                                        ? (isLocked
                                            ? '<small class="text-secondary"><i class="bi bi-lock"></i> Lunas</small>'
                                            : '<small class="text-warning"><i class="bi bi-pencil"></i> Sudah ada</small>')
                                        : '<small class="text-muted">-</small>'}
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
                            <p id="air-summary">
                                Total rumah: ${hunianData.length}
                                ${existingMeteranData.size > 0 ? `
                                    <br>Sudah ada data: ${hunianData.filter(h => existingMeteranData.has(h.id)).length} (angka bisa direvisi)<br>
                                    Belum ada data: ${hunianData.filter(h => !existingMeteranData.has(h.id)).length}
                                ` : ''}
                            </p>
                        </div>
                    </div>
                </div>
                <div class="col-md-6">
                    <div class="card">
                        <div class="card-body">
                            <h6>Preview Total Tagihan:</h6>
                            <p id="air-total-preview">0</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

// Get previous reading text (from previous period)
function getPreviousReadingText(hunianId) {
    // This will be populated asynchronously
    // For now return loading text, will be updated when data loads
    setTimeout(() => loadPreviousReadingsForAll(), 100);
    return '<small class="text-muted">Loading...</small>';
}

// Load previous readings for all households
async function loadPreviousReadingsForAll() {
    if (!currentPeriodeData || !currentHunianData.length) return;

    try {
        // Get all periods ordered by sequence
        const { data: allPeriods, error: periodsError } = await supabase
            .from('periode')
            .select('id, nama_periode, nomor_urut')
            .order('nomor_urut', { ascending: false });

        if (periodsError) throw periodsError;

        const currentPeriodIndex = allPeriods.findIndex(p => p.id === currentPeriodeData.id);

        // For each household, find the most recent previous reading
        for (const hunian of currentHunianData) {
            let previousReading = null;
            let found = false;

            // Look through previous periods
            for (let i = currentPeriodIndex + 1; i < allPeriods.length && !found; i++) {
                const { data: billingData, error } = await supabase
                    .from('meteran_air_billing')
                    .select('id, meteran_periode_ini')
                    .eq('hunian_id', hunian.id)
                    .eq('periode_id', allPeriods[i].id)
                    .limit(1);

                if (!error && billingData && billingData.length > 0) {
                    const reading = billingData[0].meteran_periode_ini;
                    if (reading !== null && reading !== undefined) {
                        previousReading = reading;
                        found = true;
                    }
                }
            }

            // Update the UI
            const previousReadingElement = document.querySelector(`.previous-reading[data-hunian-id="${hunian.id}"]`);
            if (previousReadingElement) {
                previousReadingElement.innerHTML = previousReading !== null ? previousReading : '<small class="text-warning">Belum ada data</small>';
            }
        }
    } catch (error) {
        console.error('Error loading previous readings:', error);
        // Update all to show error
        document.querySelectorAll('.previous-reading').forEach(el => {
            el.innerHTML = '<small class="text-danger">Error</small>';
        });
    }
}

// Update usage and billing preview when meter reading changes
async function updateAirUsagePreview(inputElement) {
    const hunianId = inputElement.getAttribute('data-hunian-id');
    const currentReading = parseFloat(inputElement.value) || 0;

    // Check if manual override is enabled for this row
    const overrideCheckbox = document.querySelector(`.bulk-override-checkbox[data-hunian-id="${hunianId}"]`);
    const isManualOverride = overrideCheckbox && overrideCheckbox.checked;

    // If manual override is enabled, don't auto-calculate - use manual nominal
    if (isManualOverride) {
        const manualNominalInput = document.querySelector(`.bulk-manual-nominal[data-hunian-id="${hunianId}"]`);
        const manualNominal = parseFloat(manualNominalInput?.value) || 0;

        // Update UI with manual nominal
        const usageElement = document.querySelector(`.usage-preview[data-hunian-id="${hunianId}"]`);
        const billingElement = document.querySelector(`.billing-preview[data-hunian-id="${hunianId}"]`);

        if (usageElement) {
            usageElement.textContent = 'Manual';
        }

        if (billingElement) {
            billingElement.textContent = formatCurrency(manualNominal);
            billingElement.classList.add('text-warning');
            billingElement.title = 'Nominal manual override';
        }

        updateTotalPreview();
        return;
    }

    // Get previous reading
    const previousReadingElement = document.querySelector(`.previous-reading[data-hunian-id="${hunianId}"]`);
    const previousReadingText = previousReadingElement ? previousReadingElement.textContent : '0';

    let previousReading = 0;
    if (!previousReadingText.includes('Belum ada') && !previousReadingText.includes('Loading') && !previousReadingText.includes('Error')) {
        previousReading = parseFloat(previousReadingText) || 0;
    }

    // Calculate usage
    const usage = Math.max(0, currentReading - previousReading);

    // Get current tariff
    const { success: tariffSuccess, data: tariff } = await getTarifAirForDate(currentPeriodeData.tanggal_awal);
    const tariffRate = tariffSuccess && tariff ? tariff.harga_per_kubik : 0;

    // Calculate billing
    const billingAmount = usage * tariffRate;

    // Update UI
    const usageElement = document.querySelector(`.usage-preview[data-hunian-id="${hunianId}"]`);
    const billingElement = document.querySelector(`.billing-preview[data-hunian-id="${hunianId}"]`);

    if (usageElement) {
        usageElement.textContent = `${usage} m³`;
    }

    if (billingElement) {
        billingElement.textContent = formatCurrency(billingAmount);
        billingElement.classList.remove('text-warning');
        billingElement.title = '';
    }

    updateTotalPreview();
}

// Update total preview
function updateTotalPreview() {
    const inputs = document.querySelectorAll('.current-reading-input');
    let totalBilling = 0;
    let validReadings = 0;
    let manualOverrideCount = 0;

    inputs.forEach(input => {
        const hunianId = input.getAttribute('data-hunian-id');
        const overrideCheckbox = document.querySelector(`.bulk-override-checkbox[data-hunian-id="${hunianId}"]`);
        const isManualOverride = overrideCheckbox && overrideCheckbox.checked;

        if (isManualOverride) {
            // Manual override - use manual nominal (0 is allowed, empty is not)
            const manualNominalInput = document.querySelector(`.bulk-manual-nominal[data-hunian-id="${hunianId}"]`);
            const manualNominalRaw = manualNominalInput?.value?.trim() ?? '';
            const manualNominal = manualNominalRaw === '' ? 0 : (parseFloat(manualNominalRaw) || 0);
            if (manualNominalRaw !== '' && manualNominal >= 0) {
                totalBilling += manualNominal;
                validReadings++;
                manualOverrideCount++;
            }
        } else {
            // Auto calculation
            const value = parseFloat(input.value) || 0;
            if (value > 0) {
                const billingElement = document.querySelector(`.billing-preview[data-hunian-id="${hunianId}"]`);
                if (billingElement) {
                    const billingText = billingElement.textContent.replace(/[^\d]/g, '');
                    const billingAmount = parseFloat(billingText) || 0;
                    totalBilling += billingAmount;
                    validReadings++;
                }
            }
        }
    });

    const totalElement = document.getElementById('air-total-preview');
    const summaryElement = document.getElementById('air-summary');

    if (totalElement) {
        totalElement.textContent = formatCurrency(totalBilling);
    }

    if (summaryElement) {
        summaryElement.innerHTML = `
            Total rumah: ${inputs.length}<br>
            Sudah input: ${validReadings} ${manualOverrideCount > 0 ? `(<span class="text-warning">${manualOverrideCount} manual</span>)` : ''}<br>
            Belum input: ${inputs.length - validReadings}
        `;
    }
}

// Generate air billing for current period
async function generateTagihanAirForCurrentPeriode() {
    if (!currentPeriodeId || !currentHunianData.length) {
        showToast('Data periode atau hunian tidak tersedia', 'warning');
        return;
    }

    // Force commit any pending input values before collecting data
    forceCommitInputValues();

    // Collect meter readings for each household (process all with input > 0)
    const billingData = [];
    const inputMapping = []; // Track which hunian corresponds to which input
    const inputs = document.querySelectorAll('.current-reading-input');

    inputs.forEach(input => {
        const hunianId = input.getAttribute('data-hunian-id');
        const currentReading = parseFloat(input.value) || 0;

        // Check if manual override is enabled for this row
        const overrideCheckbox = document.querySelector(`.bulk-override-checkbox[data-hunian-id="${hunianId}"]`);
        const isManualOverride = overrideCheckbox && overrideCheckbox.checked;

        if (currentReading > 0 || isManualOverride) {
            // Find hunian data
            const hunian = currentHunianData.find(h => h.id === hunianId);
            if (hunian) {
                const billItem = {
                    ...hunian,
                    currentReading: currentReading
                };

                // Add manual override data if enabled
                if (isManualOverride) {
                    const manualNominalInput = document.querySelector(`.bulk-manual-nominal[data-hunian-id="${hunianId}"]`);
                    const manualReasonInput = document.querySelector(`.bulk-manual-reason[data-hunian-id="${hunianId}"]`);
                    const manualNominalRaw = manualNominalInput?.value?.trim() ?? '';
                    billItem.manualOverride = true;
                    billItem.manualNominal = manualNominalRaw === '' ? 0 : (parseFloat(manualNominalRaw) || 0);
                    billItem.manualReason = manualReasonInput?.value?.trim() || '';
                    billItem.manualNominalMissing = manualNominalRaw === '';
                }

                billingData.push(billItem);
                inputMapping.push({ hunianId, index: billingData.length - 1 });
            }
        }
    });

    if (billingData.length === 0) {
        showToast('Masukkan minimal 1 pembacaan meter atau nominal manual untuk rumah yang ingin digenerate', 'warning');
        return;
    }

    // Validate manual override entries
    const invalidOverrides = billingData.filter(b =>
        b.manualOverride && (b.manualNominalMissing || b.manualNominal < 0 || !b.manualReason)
    );
    if (invalidOverrides.length > 0) {
        showToast('Nominal manual dan alasan harus diisi untuk override manual', 'warning');
        return;
    }

    // Count how many existing readings will be revised (Option C: unpaid bills only)
    const revisionCount = billingData.filter(b => {
        const existing = existingMeteranData.get(b.id);
        return existing && existing.status !== 'lunas' &&
            Number(b.currentReading) !== Number(existing.meteran_periode_ini);
    }).length;

    // Ask for confirmation before revising existing readings
    if (revisionCount > 0) {
        const confirmed = await showConfirm(
            `${revisionCount} angka meteran sudah ada dan akan direvisi (tagihan dihitung ulang otomatis). Lanjutkan generate?`
        );
        if (!confirmed) return;
    }

    // Show loading
    const generateBtn = document.querySelector('button[onclick="generateTagihanAirForCurrentPeriode()"]');
    const originalText = generateBtn.innerHTML;
    generateBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Generating...';
    generateBtn.disabled = true;

    try {
        const result = await generateMeteranAirBilling(billingData, currentPeriodeId, {
            useInputData: true, // Flag to use currentReading from hunian data
            updateExisting: true // Allow revision of existing (unpaid) readings
        });

        if (result.success) {
            // Analyze results to provide detailed feedback
            const successCount = result.data.filter(r => r.type === 'bill' || r.type === 'baseline').length;
            const updatedCount = result.data.filter(r => r.type === 'updated').length;
            const skippedCount = result.data.filter(r => r.type === 'skipped').length;
            const errorCount = result.data.filter(r => r.type === 'error').length;

            let message = `Generate selesai: ${successCount} berhasil`;
            if (updatedCount > 0) message += `, ${updatedCount} diperbarui`;
            if (skippedCount > 0) message += `, ${skippedCount} di-skip (sudah ada)`;
            if (errorCount > 0) message += `, ${errorCount} error`;

            // Show detailed results for debugging
            console.log('Generate results:', result.data);

            // Update status indicators on the table
            updateStatusIndicators(result.data, inputMapping);

            if (successCount > 0) {
                showToast(message, 'success');

                // Refresh related views after successful generation
                setTimeout(() => {
                    if (window.refreshViewAir) {
                        window.refreshViewAir();
                    }
                    // Reload current view to show updated status
                    loadTagihanAirInput(currentPeriodeId);
                }, 1000);
            } else {
                showToast(message + '. Tidak ada tagihan baru yang berhasil dibuat.', 'warning');
            }
        } else {
            showToast(result.message || 'Gagal generate tagihan', 'danger');
        }
    } catch (error) {
        console.error('Error generating air bills:', error);
        showToast('Terjadi kesalahan saat generate tagihan', 'danger');
    } finally {
        generateBtn.innerHTML = originalText;
        generateBtn.disabled = false;
    }
}

export {
    loadTagihanAirInput,
    generateTagihanAirForCurrentPeriode
};

// Setup robust event listeners for bulk input fields
function setupBulkInputEventListeners() {
    const inputs = document.querySelectorAll('.current-reading-input');

    inputs.forEach(input => {
        // Remove any existing listeners first
        input.removeEventListener('input', handleInputEvent);
        input.removeEventListener('change', handleInputEvent);
        input.removeEventListener('blur', handleInputEvent);
        input.removeEventListener('keyup', handleInputEvent);

        // Add multiple event listeners for robustness
        input.addEventListener('input', handleInputEvent);
        input.addEventListener('change', handleInputEvent);
        input.addEventListener('blur', handleInputEvent);
        input.addEventListener('keyup', handleInputEvent);
    });

    // Setup manual override checkboxes
    setupBulkManualOverrideListeners();

    // Event listeners setup complete
}

// Setup manual override event listeners for bulk input
function setupBulkManualOverrideListeners() {
    // Override all checkbox
    const overrideAllCheckbox = document.getElementById('bulk_override_all');
    if (overrideAllCheckbox) {
        overrideAllCheckbox.addEventListener('change', function() {
            const isChecked = this.checked;
            document.querySelectorAll('.bulk-override-checkbox').forEach(cb => {
                if (!cb.disabled) {
                    cb.checked = isChecked;
                    toggleBulkManualFields(cb);
                }
            });
        });
    }

    // Individual override checkboxes
    document.querySelectorAll('.bulk-override-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', function() {
            toggleBulkManualFields(this);
            updateTotalPreview();
            updateOverrideAllCheckbox();
        });
    });

    // Manual nominal inputs
    document.querySelectorAll('.bulk-manual-nominal').forEach(input => {
        input.addEventListener('input', function() {
            updateTotalPreview();
        });
    });
}

// Toggle manual fields visibility and state
function toggleBulkManualFields(checkbox) {
    const hunianId = checkbox.getAttribute('data-hunian-id');
    const manualFields = document.querySelector(`.bulk-manual-fields[data-hunian-id="${hunianId}"]`);
    const manualNominal = document.querySelector(`.bulk-manual-nominal[data-hunian-id="${hunianId}"]`);
    const manualReason = document.querySelector(`.bulk-manual-reason[data-hunian-id="${hunianId}"]`);
    const currentReadingInput = document.querySelector(`.current-reading-input[data-hunian-id="${hunianId}"]`);
    const billingPreview = document.querySelector(`.billing-preview[data-hunian-id="${hunianId}"]`);

    if (!manualFields) return;

    if (checkbox.checked) {
        // Enable manual override
        manualFields.classList.remove('d-none');
        if (manualNominal) {
            manualNominal.disabled = false;
            manualNominal.required = true;
            // Pre-fill with current calculated billing amount
            if (billingPreview && !manualNominal.value) {
                const currentBillingText = billingPreview.textContent.replace(/[^\d]/g, '');
                const currentBilling = parseFloat(currentBillingText) || 0;
                if (currentBilling > 0) {
                    manualNominal.value = currentBilling;
                }
            }
        }
        if (manualReason) {
            manualReason.disabled = false;
            manualReason.required = true;
        }
        // Disable auto meter reading input
        if (currentReadingInput && !currentReadingInput.disabled) {
            currentReadingInput.disabled = true;
            currentReadingInput.required = false;
        }
    } else {
        // Disable manual override - back to auto
        manualFields.classList.add('d-none');
        if (manualNominal) {
            manualNominal.disabled = true;
            manualNominal.required = false;
            manualNominal.value = '';
        }
        if (manualReason) {
            manualReason.disabled = true;
            manualReason.required = false;
            manualReason.value = '';
        }
        // Enable auto meter reading input
        if (currentReadingInput && !currentReadingInput.classList.contains('locked')) {
            currentReadingInput.disabled = false;
            currentReadingInput.required = true;
        }
    }
}

// Update "Override All" checkbox state
function updateOverrideAllCheckbox() {
    const overrideAllCheckbox = document.getElementById('bulk_override_all');
    if (!overrideAllCheckbox) return;

    const checkboxes = document.querySelectorAll('.bulk-override-checkbox:not(:disabled)');
    const checkedCount = document.querySelectorAll('.bulk-override-checkbox:checked:not(:disabled)').length;

    if (checkedCount === 0) {
        overrideAllCheckbox.checked = false;
        overrideAllCheckbox.indeterminate = false;
    } else if (checkedCount === checkboxes.length) {
        overrideAllCheckbox.checked = true;
        overrideAllCheckbox.indeterminate = false;
    } else {
        overrideAllCheckbox.checked = false;
        overrideAllCheckbox.indeterminate = true;
    }
}

// Force commit all input values (fallback for event listener issues)
function forceCommitInputValues() {
    const inputs = document.querySelectorAll('.current-reading-input');

    inputs.forEach(input => {
        // Force trigger change event to ensure value is committed
        const event = new Event('change', { bubbles: true });
        input.dispatchEvent(event);

        // Also force update preview
        updateAirUsagePreview(input);
    });

    // Input values committed
}

// Handle input events with debouncing
let inputTimeout;
function handleInputEvent(event) {
    clearTimeout(inputTimeout);
    inputTimeout = setTimeout(() => {
        updateAirUsagePreview(event.target);
    }, 300); // Debounce for 300ms
}

// Update status indicators based on generate results
function updateStatusIndicators(results, inputMapping) {
    results.forEach((result, resultIndex) => {
        // Find the corresponding hunian from inputMapping
        const mapping = inputMapping.find(m => m.index === resultIndex);
        if (!mapping) return;

        const hunianId = mapping.hunianId;

        // Find the status indicator element
        const statusElement = document.querySelector(`.status-indicator[data-hunian-id="${hunianId}"]`);
        if (!statusElement) return;

        let statusHtml = '';
        let rowClass = '';

        switch (result.type) {
            case 'bill':
                statusHtml = '<small class="text-success"><i class="bi bi-check-circle"></i> Berhasil</small>';
                rowClass = 'table-success';
                break;
            case 'baseline':
                statusHtml = '<small class="text-info"><i class="bi bi-info-circle"></i> Baseline</small>';
                rowClass = 'table-info';
                break;
            case 'updated':
                statusHtml = '<small class="text-success"><i class="bi bi-arrow-repeat"></i> Diperbarui</small>';
                rowClass = 'table-success';
                break;
            case 'skipped':
                statusHtml = '<small class="text-warning"><i class="bi bi-dash-circle"></i> Sudah ada</small>';
                rowClass = 'table-warning';
                break;
            case 'error':
                statusHtml = '<small class="text-danger"><i class="bi bi-x-circle"></i> Error</small>';
                rowClass = 'table-danger';
                break;
            default:
                statusHtml = '<small class="text-muted">-</small>';
        }

        // Update status text
        statusElement.innerHTML = statusHtml;

        // Update row background color
        const row = statusElement.closest('tr');
        if (row) {
            // Remove existing table-* classes
            row.classList.remove('table-success', 'table-info', 'table-warning', 'table-danger');
            // Add new class
            if (rowClass) {
                row.classList.add(rowClass);
            }
        }
    });
}

// Global functions for HTML onclick
window.generateTagihanAirForCurrentPeriode = generateTagihanAirForCurrentPeriode;
window.updateAirUsagePreview = updateAirUsagePreview;
