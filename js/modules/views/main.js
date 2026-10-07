// Main Views Module
// Handles views section loading and routing

import { supabase } from '../config.js';
import { loadViewIPL } from './reports/ipl.js';
import { loadViewAir } from './reports/air.js';
import { loadViewAula } from './reports/aula.js';
import { loadViewLainnya } from './reports/lainnya.js';
import { loadViewPemasukan } from './reports/pemasukan.js';
import { loadViewPengeluaran } from './reports/pengeluaran.js';
import { loadViewRingkasan } from './reports/ringkasan.js';
import { loadViewRekap } from './reports/rekap.js';
import { loadViewRekapIPL } from './reports/rekap-ipl.js';
import { loadViewPapanIPL } from './reports/papan-ipl.js';
import { loadViewPapanAir } from './reports/papan-air.js';
import { loadViewHunianAdministrasi } from './hunian-administrasi.js';

// Load Views Section
async function loadViewsSection() {
    // Set current section for navigation context (used by pagination)
    if (typeof window !== 'undefined' && window.getCurrentSection) {
        // Import ui module to update current section
        const { showMultipleSections } = await import('../ui.js');
        showMultipleSections(['dashboard', 'views']);
    } else {
        // Fallback: manually show sections
        const dashboardSection = document.getElementById('dashboard');
        const viewsSection = document.getElementById('views');
        if (dashboardSection) {
            dashboardSection.classList.add('active');
        }
        if (viewsSection) {
            viewsSection.classList.add('active');
        }
    }

    // Reload dashboard content if it's empty (cleared when loading individual views)
    const dashboardContent = document.getElementById('dashboard-content');
    if (dashboardContent && (!dashboardContent.innerHTML || dashboardContent.innerHTML.trim() === '')) {
        // Import and load dashboard dynamically
        const { loadDashboard } = await import('../dashboard.js');
        await loadDashboard();
    }

    const contentDiv = document.getElementById('views-content');

    contentDiv.innerHTML = `
        <div class="row">
            <div class="col-12">
                <!-- Data Iuran Lingkungan -->
                <h4 class="mb-3 text-primary"><i class="bi bi-house-door"></i> Iuran Lingkungan</h4>
                <div class="row g-3 mb-4">
                    <div class="col-md-6">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-cash-stack fs-2 text-primary mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">IPL</h5>
                                <p class="card-text small mb-2">Iuran IPL</p>
                                <button class="btn btn-primary btn-sm" onclick="loadViewIPL()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-6">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-droplet fs-2 text-info mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Air</h5>
                                <p class="card-text small mb-2">Iuran Air</p>
                                <button class="btn btn-info btn-sm" onclick="loadViewAir()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Transaksi -->
                <h4 class="mb-3 text-success"><i class="bi bi-arrow-left-right"></i> Transaksi</h4>
                <div class="row g-3 mb-4">
                    <div class="col-md-6">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-graph-up-arrow fs-2 text-success mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Pemasukan</h5>
                                <p class="card-text small mb-2">Transaksi Masuk</p>
                                <button class="btn btn-success btn-sm" onclick="loadViewPemasukan()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-6">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-graph-down-arrow fs-2 text-danger mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Pengeluaran</h5>
                                <p class="card-text small mb-2">Transaksi Keluar</p>
                                <button class="btn btn-danger btn-sm" onclick="loadViewPengeluaran()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Rekap -->
                <h4 class="mb-3 text-warning"><i class="bi bi-bar-chart"></i> Rekap</h4>
                <div class="row g-3">
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-house-door fs-2 text-dark mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Administrasi Hunian</h5>
                                <p class="card-text small mb-2">Riwayat Tagihan per Rumah</p>
                                <button class="btn btn-dark btn-sm" onclick="loadViewHunianAdministrasi()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-bar-chart fs-2 text-success mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Ringkasan Saldo</h5>
                                <p class="card-text small mb-2">Per Kategori</p>
                                <button class="btn btn-success btn-sm" onclick="loadViewRingkasan()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-grid-3x3-gap-fill fs-2 text-primary mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Papan Bayar IPL</h5>
                                <p class="card-text small mb-2">Status Bayar per Rumah per Bulan</p>
                                <button class="btn btn-primary btn-sm" onclick="loadViewPapanIPL()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-grid-3x3-gap-fill fs-2 text-info mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Papan Bayar Air</h5>
                                <p class="card-text small mb-2">Status Bayar per Rumah per Bulan</p>
                                <button class="btn btn-info btn-sm" onclick="loadViewPapanAir()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100 border-primary">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-bar-chart-fill fs-2 text-primary mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Rekap IPL</h5>
                                <button class="btn btn-primary btn-sm" onclick="loadViewRekapIPL()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-droplet-fill fs-2 text-info mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Rekap Air</h5>
                                <button class="btn btn-info btn-sm" onclick="loadViewRekapAir()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-building fs-2 text-warning mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Rekap Aula</h5>
                                <button class="btn btn-warning btn-sm" onclick="loadViewRekapAula()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card h-100">
                            <div class="card-body text-center py-2 px-2 py-md-3 px-md-3">
                                <i class="bi bi-list-check fs-2 text-secondary mb-2 mb-md-3"></i>
                                <h5 class="card-title fs-6 fs-md-5">Rekap Lainnya</h5>
                                <button class="btn btn-secondary btn-sm" onclick="loadViewRekapLainnya()">
                                    <i class="bi bi-eye"></i> Lihat
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

// Load specific view based on type
async function loadView(viewType) {
    const contentDiv = document.getElementById('views-content');

    contentDiv.innerHTML = `<p>Loading ${viewType} view...</p>`;

    try {
        switch (viewType) {
            case 'ipl':
                await loadViewIPL();
                break;
            case 'air':
                await loadViewAir();
                break;
            case 'aula':
                await loadViewAula();
                break;
            case 'lainnya':
                await loadViewLainnya();
                break;
            case 'ringkasan':
                await loadViewRingkasan();
                break;
            case 'rekap':
                await loadViewRekap();
                break;
            default:
                contentDiv.innerHTML = '<p>View not implemented yet.</p>';
        }
    } catch (error) {
        console.error(`Error loading ${viewType} view:`, error);
        contentDiv.innerHTML = '<p class="text-danger">Error loading view data</p>';
    }
}

export {
    loadViewsSection,
    loadView
};

// Event listeners for view buttons
window.addEventListener('loadViewIPL', async () => {
    await loadViewIPL();
});

window.addEventListener('loadViewAir', async () => {
    await loadViewAir();
});

// Backward compatibility for global window functions
window.loadViewsSection = loadViewsSection;
window.loadView = loadView;
window.loadViewIPL = loadViewIPL;
window.loadViewAir = loadViewAir;
window.loadViewRekapAir = window.loadViewRekapAir;
window.loadViewAula = loadViewAula;
window.loadViewRekapAula = window.loadViewRekapAula;
window.loadViewLainnya = loadViewLainnya;
window.loadViewRekapLainnya = window.loadViewRekapLainnya;
window.loadViewPemasukan = loadViewPemasukan;
window.loadViewPengeluaran = loadViewPengeluaran;
window.loadViewRingkasan = loadViewRingkasan;
window.loadViewRekap = loadViewRekap;
window.loadViewRekapIPL = loadViewRekapIPL;
window.loadViewHunianAdministrasi = loadViewHunianAdministrasi;
window.loadViewPapanIPL = loadViewPapanIPL;
window.loadViewPapanAir = loadViewPapanAir;

