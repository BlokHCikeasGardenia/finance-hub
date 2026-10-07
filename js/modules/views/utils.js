// Views Utilities Module
// Common utility functions used across all view modules

import { formatCurrency } from '../utils.js';

// Helper function for pagination rendering - used across multiple views
function renderPagination(tableType, currentPage, totalPages) {
    if (totalPages <= 1) return '';

    let paginationHtml = '<nav><ul class="pagination pagination-sm mb-0 justify-content-center">';

    // Previous button
    paginationHtml += `<li class="page-item ${currentPage === 1 ? 'disabled' : ''}">
        <a class="page-link" href="#" onclick="changeIPLPage(${currentPage - 1})">Previous</a>
    </li>`;

    // Page numbers
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(totalPages, currentPage + 2);

    if (startPage > 1) {
        paginationHtml += `<li class="page-item"><a class="page-link" href="#" onclick="changeIPLPage(1)">1</a></li>`;
        if (startPage > 2) {
            paginationHtml += '<li class="page-item disabled"><span class="page-link">...</span></li>';
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        paginationHtml += `<li class="page-item ${i === currentPage ? 'active' : ''}">
            <a class="page-link" href="#" onclick="changeIPLPage(${i})">${i}</a>
        </li>`;
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            paginationHtml += '<li class="page-item disabled"><span class="page-link">...</span></li>';
        }
        paginationHtml += `<li class="page-item"><a class="page-link" href="#" onclick="changeIPLPage(${totalPages})">${totalPages}</a></li>`;
    }

    // Next button
    paginationHtml += `<li class="page-item ${currentPage === totalPages ? 'disabled' : ''}">
        <a class="page-link" href="#" onclick="changeIPLPage(${currentPage + 1})">Next</a>
    </li>`;

    paginationHtml += '</ul></nav>';
    return paginationHtml;
}

// Debounce utility for search inputs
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

// Generate random transaction ID
function generateTransactionId() {
    return 'TRX' + Date.now() + Math.random().toString(36).substr(2, 5).toUpperCase();
}

// Format date for display
function formatDate(dateString) {
    return new Date(dateString).toLocaleDateString('id-ID');
}

// Calculate outstanding amounts (common calculation)
function calculateOutstandingAmount(totalPaid, totalOwed) {
    return Math.max(0, totalOwed - totalPaid);
}

// Common error handling for API calls
function handleApiError(error, context) {
    console.error(`Error in ${context}:`, error);
    showToast(`Error loading ${context} data`, 'error');
    return null;
}

// Validate numeric input
function validateNumericInput(value) {
    return !isNaN(value) && value >= 0;
}

// Pager generik: tombol halaman + penghitung "Menampilkan x-y dari z".
//
// Bedanya dengan renderPagination() di atas dan di utils.js: keduanya meng-hardcode
// pemanggilan onClick-nya (changeIPLPage / changePage(tableType, ...)), jadi tidak
// bisa dipakai ulang tanpa menyalin markup. Fungsi ini menerima nama fungsi
// navigasinya sebagai parameter.
//
// Parameterness:
//   currentPage  halaman sekarang, 1-based
//   totalPages   jumlah halaman (minimal 1)
//   totalItems   jumlah baris total, untuk teks "dari z"
//   startItem    nomor baris pertama di halaman ini (1-based)
//   endItem      nomor baris terakhir di halaman ini
//   goToFn       nama fungsi global yang menerima satu argumen nomor halaman,
//                mis. 'gotoPapanPage'
//   windowSize   berapa nomor halaman ditampilkan di tengah (default 5)
function renderPager({ currentPage, totalPages, totalItems, startItem, endItem, goToFn, windowSize = 5 }) {
    const pages = Math.max(1, totalPages || 1);
    const page = Math.min(Math.max(1, currentPage || 1), pages);

    const info = totalItems > 0
        ? `Menampilkan ${startItem}-${endItem} dari ${totalItems}`
        : 'Tidak ada baris';

    if (pages <= 1) {
        return `<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2">
            <small class="text-muted">${info}</small>
        </div>`;
    }

    const half = Math.floor(windowSize / 2);
    let start = Math.max(1, page - half);
    let end = Math.min(pages, start + windowSize - 1);
    // Geser jendela ke kiri kalau mentok di ujung kanan, supaya jumlah tombol tetap windowSize.
    start = Math.max(1, end - windowSize + 1);

    let items = '';
    for (let i = start; i <= end; i++) {
        items += `<li class="page-item${i === page ? ' active' : ''}">
            <a class="page-link" href="#" onclick="${goToFn}(${i}); return false;">${i}</a>
        </li>`;
    }

    return `
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2">
            <small class="text-muted">${info}</small>
            <nav aria-label="Paginasi">
                <ul class="pagination pagination-sm mb-0">
                    <li class="page-item${page === 1 ? ' disabled' : ''}">
                        <a class="page-link" href="#" onclick="${goToFn}(${page - 1}); return false;" aria-label="Sebelumnya">&laquo;</a>
                    </li>
                    ${items}
                    <li class="page-item${page === pages ? ' disabled' : ''}">
                        <a class="page-link" href="#" onclick="${goToFn}(${page + 1}); return false;" aria-label="Berikutnya">&raquo;</a>
                    </li>
                </ul>
            </nav>
        </div>
    `;
}

// Parse formatted currency to number
function parseFormattedCurrency(currencyString) {
    return parseFloat(currencyString.replace(/[Rp,.\s]/g, ''));
}

// Export utilities
export {
    renderPagination,
    renderPager,
    debounce,
    generateTransactionId,
    formatDate,
    calculateOutstandingAmount,
    handleApiError,
    validateNumericInput,
    parseFormattedCurrency
};
