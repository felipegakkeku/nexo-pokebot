// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Formatadores e normalizador canonico de metricas compartilhados entre Hub e Mini-HUD.
(function (root) {
    function isNumericValue(val) {
        return val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && Number.isFinite(Number(val));
    }

    function toFinite(val, fallback) {
        return isNumericValue(val) ? Number(val) : fallback;
    }

    function fmtCompact(n) {
        const raw = Number(n);
        if (!Number.isFinite(raw) || raw === 0) return '0';
        const a = Math.abs(raw);
        if (a >= 1e12) return `${(raw / 1e12).toFixed(2).replace('.', ',')}T`;
        if (a >= 1e9) {
            const b = raw / 1e9;
            if (Math.abs(Number(b.toFixed(2))) >= 1000) return `${(raw / 1e12).toFixed(2).replace('.', ',')}T`;
            return `${b.toFixed(2).replace('.', ',')}B`;
        }
        if (a >= 1e6) {
            const digits = a >= 1e7 ? 1 : 2;
            const m = raw / 1e6;
            if (Math.abs(Number(m.toFixed(digits))) >= 1000) return `${(raw / 1e9).toFixed(2).replace('.', ',')}B`;
            return `${m.toFixed(digits).replace('.', ',')}M`;
        }
        if (a >= 1e4) {
            const k = Math.round(raw / 1e3);
            if (Math.abs(k) >= 1000) return `${(raw / 1e6).toFixed(2).replace('.', ',')}M`;
            return `${k}k`;
        }
        if (a >= 1e3) return `${(raw / 1e3).toFixed(1).replace('.', ',')}k`;
        const rounded = Math.round(raw);
        return rounded === 0 ? '0' : String(rounded);
    }

    function signedCompact(n) {
        const raw = Number(n);
        if (!Number.isFinite(raw) || raw === 0) return '+0';
        const formatted = fmtCompact(raw);
        if (formatted === '0') return '+0';
        if (raw > 0) return `+${formatted}`;
        return formatted.startsWith('-') ? formatted : `-${formatted}`;
    }

    function normalizeAccountMetrics(st) {
        const src = st && typeof st === 'object' ? st : {};
        const xpPerHour = toFinite(src.xpPerHour, 0);
        const netGoldPerHour = isNumericValue(src.netGoldPerHour)
            ? Number(src.netGoldPerHour)
            : toFinite(src.goldPerHour, 0);
        const captures = Math.max(0, toFinite(src.captures, 0));
        const kills = Math.max(0, toFinite(src.kills, 0));
        const capturePerKillPct = isNumericValue(src.capturePerKillPct)
            ? Number(src.capturePerKillPct)
            : (kills > 0 ? (captures / kills) * 100 : 0);
        const shiniesCaptured = Math.max(0, toFinite(src.shiniesCaptured, 0));
        const shiniesSeen = Math.max(shiniesCaptured, toFinite(src.shiniesSeen, shiniesCaptured));
        const shiniesMissed = Math.max(0, shiniesSeen - shiniesCaptured);
        const killsPerMin = Math.max(0, toFinite(src.killsPerMin, 0));
        const secPerKill = isNumericValue(src.secPerKill)
            ? Math.max(0, Number(src.secPerKill))
            : (killsPerMin > 0 ? 60 / killsPerMin : 0);
        return {
            xpPerHour,
            netGoldPerHour,
            captures,
            kills,
            capturePerKillPct,
            shiniesCaptured,
            shiniesSeen,
            shiniesMissed,
            killsPerMin,
            secPerKill,
        };
    }

    const api = { fmtCompact, signedCompact, normalizeAccountMetrics };

    if (typeof root !== 'undefined' && root) root.nexoMetrics = api;
    if (typeof window !== 'undefined') window.nexoMetrics = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
