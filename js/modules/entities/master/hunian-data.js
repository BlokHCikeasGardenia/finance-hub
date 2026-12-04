// Hunian data operations module
// Handles data loading, CRUD operations, and state management

import { supabase } from '../../config.js';
import {
    createRecord,
    updateRecord,
    deleteRecord,
    readRecords
} from '../../crud.js';
import { showToast } from '../../utils.js';

// Global state for hunian
let hunianData = [];
let hunianCurrentPage = 1;
let hunianItemsPerPage = 10;
let hunianSearchTerm = '';
let hunianStatusFilter = '';
let hunianLorongFilter = '';
let hunianAirFilter = '';
let hunianSortColumn = '';
let hunianSortDirection = 'none';

// Load hunian data
async function loadHunian(refreshUI = true) {
    try {
        const selectQuery = `
            id,
            nomor_urut,
            nomor_blok_rumah,
            status,
            pelanggan_air,
            lorong_id,
            penghuni_saat_ini_id,
            lorong:lorong_id (nama_lorong),
            penghuni_saat_ini:penghuni_saat_ini_id (nama_kepala_keluarga, kondisi_khusus, jumlah_kk, jumlah_jiwa)
        `;

        const { success, data } = await readRecords('hunian', {
            select: selectQuery,
            orderBy: 'nomor_urut'
        });

        if (!success) throw new Error('Failed to load hunian data');

        hunianData = data || [];

        if (refreshUI) {
            // This will be imported and called from the main module
            if (typeof filterAndDisplayHunian === 'function') {
                filterAndDisplayHunian();
            }
        }

        return { success: true, data: hunianData };
    } catch (error) {
        console.error('Error loading hunian:', error);
        showToast('Error loading data', 'danger');

        if (refreshUI) {
            const tableElement = document.getElementById('hunian-table');
            if (tableElement) {
                tableElement.innerHTML = '<p>Error loading data</p>';
            }
        }

        return { success: false, message: error.message };
    }
}

// Add new hunian
async function addHunian(formData) {
    return await createRecord('hunian', formData, 'Hunian');
}

// Update hunian
async function updateHunian(id, formData) {
    return await updateRecord('hunian', id, formData, 'Hunian');
}

// Delete hunian
async function deleteHunian(id) {
    return await deleteRecord('hunian', id, 'Hunian');
}

// Confirm delete hunian
async function confirmDeleteHunian(id) {
    const confirmed = await showConfirm('Apakah Anda yakin ingin menghapus hunian ini?');
    if (confirmed) {
        const result = await deleteHunian(id);
        if (result.success) {
            await loadHunian();
        }
    }
}

// Get data for searchable selects in forms
async function getLorongData() {
    try {
        const { data, error } = await supabase
            .from('lorong')
            .select('id, nama_lorong')
            .order('nama_lorong');

        if (error) throw error;
        return data ? data.map(item => ({ value: item.id, text: item.nama_lorong })) : [];
    } catch (error) {
        console.error('Error loading lorong data:', error);
        return [];
    }
}

async function getPenghuniOptions() {
    try {
        const { data, error } = await supabase
            .from('penghuni')
            .select('id, nama_kepala_keluarga')
            .order('nama_kepala_keluarga');

        if (error) throw error;
        
        const penghuniOptions = data 
            ? [{ value: "", text: "Tidak ada penghuni" }, ...data.map(item => ({ value: item.id, text: item.nama_kepala_keluarga }))]
            : [{ value: "", text: "Tidak ada penghuni" }];
        
        return penghuniOptions;
    } catch (error) {
        console.error('Error loading penghuni data:', error);
        return [{ value: "", text: "Tidak ada penghuni" }];
    }
}

// Hitung total KK & jiwa hanya dari hunian berstatus 'berpenghuni'.
// Dedupe per penghuni_saat_ini_id agar 1 penghuni yang menempati > 1 hunian
// tidak terhitung dobel.
function getHunianTotals() {
    const seen = new Set();
    return hunianData.reduce((acc, h) => {
        if (h.status !== 'berpenghuni') return acc;
        const pid = h.penghuni_saat_ini_id;
        if (!pid || seen.has(pid)) return acc;
        seen.add(pid);
        return {
            total_kk: acc.total_kk + (Number(h.penghuni_saat_ini?.jumlah_kk) || 0),
            total_jiwa: acc.total_jiwa + (Number(h.penghuni_saat_ini?.jumlah_jiwa) || 0)
        };
    }, { total_kk: 0, total_jiwa: 0 });
}

// State management getters and setters
function getHunianData() {
    return hunianData;
}

function getHunianState() {
    return {
        hunianData,
        hunianCurrentPage,
        hunianItemsPerPage,
        hunianSearchTerm,
        hunianStatusFilter,
        hunianLorongFilter,
        hunianAirFilter,
        hunianSortColumn,
        hunianSortDirection
    };
}

function setHunianState(state) {
    hunianData = state.hunianData || hunianData;
    hunianCurrentPage = state.hunianCurrentPage || hunianCurrentPage;
    hunianItemsPerPage = state.hunianItemsPerPage || hunianItemsPerPage;
    hunianSearchTerm = state.hunianSearchTerm || hunianSearchTerm;
    hunianStatusFilter = state.hunianStatusFilter !== undefined ? state.hunianStatusFilter : hunianStatusFilter;
    hunianLorongFilter = state.hunianLorongFilter !== undefined ? state.hunianLorongFilter : hunianLorongFilter;
    hunianAirFilter = state.hunianAirFilter !== undefined ? state.hunianAirFilter : hunianAirFilter;
    hunianSortColumn = state.hunianSortColumn !== undefined ? state.hunianSortColumn : hunianSortColumn;
    hunianSortDirection = state.hunianSortDirection !== undefined ? state.hunianSortDirection : hunianSortDirection;
}

function resetHunianFilters() {
    hunianSearchTerm = '';
    hunianStatusFilter = '';
    hunianLorongFilter = '';
    hunianAirFilter = '';
    hunianCurrentPage = 1;
}

export {
    loadHunian,
    addHunian,
    updateHunian,
    deleteHunian,
    confirmDeleteHunian,
    getLorongData,
    getPenghuniOptions,
    getHunianTotals,
    getHunianData,
    getHunianState,
    setHunianState,
    resetHunianFilters
};

// Note: filterAndDisplayHunian will be imported from the filters module
import { filterAndDisplayHunian } from './hunian-filters.js';
import { showConfirm } from '../../utils.js';
