// Tagihan IPL main module
// Main coordinating module for IPL billing functionality

// Import all submodules
import {
    loadTagihanIpl,
    generateTagihanIplForPeriod,
    getExistingTagihanHunianIds
} from './tagihan_ipl-data.js';

import {
    displayTagihanIplTable
} from './tagihan_ipl-table.js';

import { loadHunian } from '../master/hunian.js';
import { showToast } from '../../utils.js';

// Main function to load IPL billing input for a period
async function loadTagihanIplInput(periodeId) {
    try {
        // Load household data without UI updates (since we're not on the hunian page)
        const { success, data: hunianData } = await loadHunian(false);
        if (!success) {
            showToast('Gagal memuat data hunian', 'danger');
            return;
        }

        // Check which households already have IPL bills for this period (prevent double input)
        let existingHunianIds = new Set();
        let existingBillsCount = 0;
        const existingResult = await getExistingTagihanHunianIds(periodeId);
        if (existingResult.success) {
            existingHunianIds = existingResult.hunianIds;
            existingBillsCount = existingResult.count;
        } else {
            // Never fail silently — warn the user that the duplicate check could not run
            console.error('Gagal memuat tagihan IPL yang sudah ada:', existingResult.message);
            showToast('Peringatan: gagal memuat data tagihan yang sudah ada pada periode ini. Pengecekan input ganda mungkin tidak akurat.', 'warning');
        }

        if (existingBillsCount > 0) {
            showToast(
                `${existingBillsCount} tagihan IPL sudah terdaftar pada periode ini. Hunian yang sudah punya tagihan dinonaktifkan untuk mencegah input ganda.`,
                'warning'
            );
        }

        // Display the input table (with existing bills marked & disabled)
        displayTagihanIplTable(periodeId, hunianData, existingHunianIds);

    } catch (error) {
        console.error('Error loading IPL billing input:', error);
        showToast('Error loading IPL billing input', 'danger');
    }
}

export {
    loadTagihanIplInput,
    loadTagihanIpl,
    generateTagihanIplForPeriod
};

// Backward compatibility for global functions
window.loadTagihanIplInput = loadTagihanIplInput;
