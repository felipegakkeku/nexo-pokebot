// SPDX-License-Identifier: AGPL-3.0-only
// Formatadores pt-BR seguros para nodejs-mobile (sem ICU completo).

let ptBrIntFormatter = null;
let ptBrCompactFormatter = null;
let formattersInitAttempted = false;

function ensureFormatters() {
    if (formattersInitAttempted) return;
    formattersInitAttempted = true;
    try {
        ptBrIntFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
    } catch {
        ptBrIntFormatter = null;
    }
    try {
        ptBrCompactFormatter = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 2 });
    } catch {
        ptBrCompactFormatter = null;
    }
}

function fallbackIntBR(num) {
    const rounded = Math.round(num) || 0;
    const sign = rounded < 0 ? '-' : '';
    const digits = String(Math.abs(rounded));
    return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatIntBR(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    ensureFormatters();
    if (ptBrIntFormatter) {
        try {
            return ptBrIntFormatter.format(Math.round(num) || 0);
        } catch {
            // fallback abaixo
        }
    }
    return fallbackIntBR(num);
}

export function formatCompactBR(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    const norm = num === 0 ? 0 : num;
    ensureFormatters();
    if (ptBrCompactFormatter) {
        try {
            return ptBrCompactFormatter.format(norm);
        } catch {
            // fallback abaixo
        }
    }
    const abs = Math.abs(norm);
    const sign = norm < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1).replace('.', ',')} bi`;
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace('.', ',')} mi`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1).replace('.', ',')} mil`;
    return fallbackIntBR(norm);
}
