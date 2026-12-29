// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
/* global accountListLabel, accountNick, applyModeFix, refreshMobileSyncState, setText */
// Camada de interface do Hub: carregado depois do renderer.js e usa os globais dele
// (snapshots, activeAccount, viewMode, $ ...). O renderer chama os ganchos via hubHook().
(function () {
    const params = new URLSearchParams(location.search);
    const POPOUT = params.get('popout') || '';
    const IC = (name, cls = '') => (window.nexoIcons ? window.nexoIcons.icon(name, cls) : '');
    const isPlainObj = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
    const LS = {
        get(key, fallback) {
            try {
                const raw = localStorage.getItem(key);
                return raw == null ? fallback : JSON.parse(raw);
            } catch { return fallback; }
        },
        getObj(key, fallback = {}) {
            const val = LS.get(key, fallback);
            return isPlainObj(val) ? val : fallback;
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
        },
    };
    const esc = (s) => escapeHtml(s).replace(/"/g, '&quot;');
    const RUNNING = new Set(['connected', 'bridge']);
    // Colore os dados do Pokémon nas linhas de evento (ouro, potencial, IV, Q, N, nível). Recebe texto cru e devolve HTML seguro.
    const EV_TOKENS = /(Vendido por )([\d.,]+(?:\s?[a-zA-ZçãéÇ]+)?)|\b(P[1-9])\b|\bIV (\d+)|\bQ ([\d.,]+)|\bN ([\d.,]+)|\(Nv (\d+)\)|\b(venceu|perdeu)\b|\(([+-]\d+)\)|(\d+)V (\d+)D/g;
    function evTextHtml(text, showSaleLabel = false) {
        const safe = escapeHtml(text);
        return safe.replace(EV_TOKENS, (m, sold, gold, pot, iv, q, n, lv, res, dl, w, l) => {
            if (sold) return `<span class="ev-sold" title="${sold}${gold}">${IC('coins', 'ev-coin-ico')}<b class="ev-gold">${showSaleLabel ? sold + gold : gold.replace(/\s*gold\b/i, '')}</b></span>`;
            if (showSaleLabel) return m;
            if (pot) return `<b class="ev-pot ev-${pot.toLowerCase()}">${pot}</b>`;
            if (iv) { const v = Number(iv); return `IV <b class="ev-iv ${v >= 160 ? 'top' : v >= 120 ? 'hi' : v >= 80 ? 'mid' : 'lo'}">${iv}</b>`; }
            if (q) return `Q <b class="ev-q">${q}</b>`;
            if (n) return `N <b class="ev-n">${n}</b>`;
            if (lv) return `(Nv <b class="ev-lv">${lv}</b>)`;
            if (res) return `<b class="${res === 'venceu' ? 'ev-win' : 'ev-loss'}">${res === 'venceu' ? '✓ venceu' : '✗ perdeu'}</b>`;
            if (dl) return `(<b class="${dl.startsWith('+') ? 'ev-win' : 'ev-loss'}">${dl}</b>)`;
            if (w !== undefined) return `<b class="ev-win">✓ ${w}</b> <b class="ev-loss">✗ ${l}</b>`;
            return m;
        });
    }


    // ===== utilitários =====
    const _isNumericVal = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
    const _fallbackMetrics = {
        fmtCompact(n) {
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
        },
        signedCompact(n) {
            const raw = Number(n);
            if (!Number.isFinite(raw) || raw === 0) return '+0';
            const formatted = _fallbackMetrics.fmtCompact(raw);
            if (formatted === '0') return '+0';
            if (raw > 0) return `+${formatted}`;
            return formatted.startsWith('-') ? formatted : `-${formatted}`;
        },
        normalizeAccountMetrics(st) {
            const src = st && typeof st === 'object' ? st : {};
            const num = (v, fb) => (_isNumericVal(v) ? Number(v) : fb);
            const xpPerHour = num(src.xpPerHour, 0);
            const netGoldPerHour = _isNumericVal(src.netGoldPerHour)
                ? Number(src.netGoldPerHour)
                : num(src.goldPerHour, 0);
            const captures = Math.max(0, num(src.captures, 0));
            const kills = Math.max(0, num(src.kills, 0));
            const capturePerKillPct = _isNumericVal(src.capturePerKillPct)
                ? Number(src.capturePerKillPct)
                : (kills > 0 ? (captures / kills) * 100 : 0);
            const shiniesCaptured = Math.max(0, num(src.shiniesCaptured, 0));
            const shiniesSeen = Math.max(shiniesCaptured, num(src.shiniesSeen, shiniesCaptured));
            const shiniesMissed = Math.max(0, shiniesSeen - shiniesCaptured);
            const killsPerMin = Math.max(0, num(src.killsPerMin, 0));
            const secPerKill = _isNumericVal(src.secPerKill)
                ? Math.max(0, Number(src.secPerKill))
                : (killsPerMin > 0 ? 60 / killsPerMin : 0);
            return { xpPerHour, netGoldPerHour, captures, kills, capturePerKillPct, shiniesCaptured, shiniesSeen, shiniesMissed, killsPerMin, secPerKill };
        },
    };
    const getMetrics = () => window.nexoMetrics || _fallbackMetrics;
    const fmtCompact = (n) => getMetrics().fmtCompact(n);
    const signed = (n) => getMetrics().signedCompact(n);
    const normalizeMetrics = (st) => getMetrics().normalizeAccountMetrics(st);
    function goldSessHtml(st) {
        const net = Number(st?.netGold ?? st?.goldGained ?? 0);
        const sign = net < 0 ? '-' : '+';
        return `<span class="sub-ico-wrap" title="Lucro líquido total na sessão"><span data-sum-sub="gold-sign">${sign}</span>${IC('coins', 'sub-ico')}<b data-sum-sub="gold-net">${fmtCompact(Math.abs(net))}</b></span>`;
    }
    function relTime(ts) {
        const num = Number(ts);
        if (!Number.isFinite(num) || num <= 0) return '–';
        const d = Math.max(0, Date.now() - num);
        if (d < 45_000) return 'agora';
        if (d < 3_600_000) return `há ${Math.round(d / 60_000)} min`;
        if (d < 86_400_000) return `há ${Math.floor(d / 3_600_000)} h`;
        return `há ${Math.floor(d / 86_400_000)} d`;
    }
    const clockOf = (ts) => {
        const num = Number(ts);
        if (!Number.isFinite(num) || num <= 0) return '–';
        return new Date(num).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };
    function nickOf(acc) {
        const s = snapshots[acc];
        if (s?.trainer?.nick && s.trainer.nick !== '-') return s.trainer.nick;
        return s?.session?.nick || `Conta ${acc}`;
    }
    const statusOf = (acc) => snapshots[acc]?.status || 'disconnected';
    const isEmbedded = (acc) => webviews.has(acc);

    // ===== S15: histórico curto para as minicurvas =====
    // Guarda até 30 min de amostras. Cada ponto compara os contadores de aproximadamente um minuto.
    const HIST_EVERY_MS = 10_000;
    const HIST_MAX = 180;
    const RATE_WINDOW_SEC = 60;
    const hist = { 1: [], 2: [], 3: [], 4: [] };
    const rateAvailable = (st) => Number(st?.uptimeSec) >= 60;
    const rateText = (st, value, format) => rateAvailable(st) ? format(value) : '…';
    function sampleHistory() {
        const now = Date.now();
        for (const acc of ACCOUNTS) {
            const s = snapshots[acc];
            const st = s?.stats;
            if (!st || !['connected', 'bridge'].includes(s.status)) continue;
            const list = hist[acc];
            const last = list[list.length - 1];
            const m = normalizeMetrics(st);
            const uptime = Number(st.uptimeSec);
            const xp = Number.isFinite(st.xpGained) ? st.xpGained : null;
            const gold = Number.isFinite(st.netGold) ? st.netGold
                : Number.isFinite(st.goldGained) ? st.goldGained - (Number(st.spentGold) || 0) : null;
            const reset = last && (uptime < last.uptime || m.kills < last.kills || m.captures < last.captures
                || (xp !== null && last.xp !== null && xp < last.xp));
            if (reset) list.length = 0;
            else if (last && now - last.t < HIST_EVERY_MS) continue;
            if (!rateAvailable(st)) continue;
            const baseline = list.findLast((point) => uptime - point.uptime >= RATE_WINDOW_SEC) || list[0];
            const elapsed = baseline ? uptime - baseline.uptime : 0;
            const perHour = elapsed >= RATE_WINDOW_SEC / 2 && now - baseline.t <= RATE_WINDOW_SEC * 2 * 1000
                ? 3600 / elapsed : 0;
            const kills = perHour ? m.kills - baseline.kills : 0;
            list.push({
                t: now, uptime, xp, gold, kills: m.kills, captures: m.captures,
                xpRate: perHour && xp !== null && baseline.xp !== null ? (xp - baseline.xp) * perHour : null,
                goldRate: perHour && gold !== null && baseline.gold !== null ? (gold - baseline.gold) * perHour : null,
                killRate: perHour ? kills * perHour : null,
                capPerKill: kills > 0 ? (m.captures - baseline.captures) / kills * 100 : null,
            });
            if (list.length > HIST_MAX) list.splice(0, list.length - HIST_MAX);
        }
    }
    // Curva suave: reduz para no máximo 48 pontos (média por faixa) e liga com spline monótona,
    // que não ultrapassa os valores reais. Taxas usam escala local para revelar variações pequenas.
    const SPARK_MAX_POINTS = 48;
    const SPARK_LABELS = {
        xpRate: 'Ritmo recente de XP',
        goldRate: 'Ritmo recente de lucro',
        capPerKill: 'Capturas por abate no período recente',
        killRate: 'Ritmo recente de abates',
    };
    function sparkSvg(list, cls, key) {
        let points = list.filter((p) => Number.isFinite(p[key]));
        const tr = (label) => window.nexoI18n?.t(label) || label;
        const label = tr(SPARK_LABELS[key]);
        if (points.length < 2) {
            const emptyLabel = `${label} · ${tr('Aguardando amostras recentes')}`;
            return `<svg class="spark ${cls} empty" viewBox="0 0 100 28" preserveAspectRatio="none" role="img" aria-label="${esc(emptyLabel)}"><title>${esc(emptyLabel)}</title><line x1="0" y1="26" x2="100" y2="26"/></svg>`;
        }
        const delta = points.at(-1)[key] - points[0][key];
        if (points.length > SPARK_MAX_POINTS) {
            const step = points.length / SPARK_MAX_POINTS;
            points = Array.from({ length: SPARK_MAX_POINTS }, (_, i) => {
                const from = Math.floor(i * step);
                const to = Math.max(from + 1, Math.floor((i + 1) * step));
                const bucket = points.slice(from, to);
                return { t: bucket.at(-1).t, from: bucket[0].t, [key]: bucket.reduce((a, p) => a + p[key], 0) / bucket.length };
            });
        }
        const vals = points.map((p) => p[key]);
        const floor = Math.min(...vals);
        const peak = Math.max(...vals);
        const center = (floor + peak) / 2;
        const span = Math.max(peak - floor, Math.max(Math.abs(center) * 0.0025, 1)) * 1.12;
        const min = center - span / 2;
        const xs = vals.map((_, i) => (i / (vals.length - 1)) * 100);
        const ys = vals.map((v) => 26 - (Math.max(0, Math.min(1, (v - min) / span))) * 23);
        // tangentes de Fritsch-Carlson (monótona)
        const n = vals.length;
        const dx = xs.slice(1).map((x, i) => x - xs[i]);
        const m = ys.slice(1).map((y, i) => (y - ys[i]) / dx[i]);
        const t = new Array(n);
        t[0] = m[0];
        t[n - 1] = m[n - 2];
        for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
        for (let i = 0; i < n - 1; i++) {
            if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
            const a = t[i] / m[i];
            const b = t[i + 1] / m[i];
            const h = Math.hypot(a, b);
            if (h > 3) { t[i] = (3 * a / h) * m[i]; t[i + 1] = (3 * b / h) * m[i]; }
        }
        const f = (v) => v.toFixed(1);
        let d = `M${f(xs[0])},${f(ys[0])}`;
        for (let i = 0; i < n - 1; i++) {
            const w = dx[i] / 3;
            d += ` C${f(xs[i] + w)},${f(ys[i] + t[i] * w)} ${f(xs[i + 1] - w)},${f(ys[i + 1] - t[i + 1] * w)} ${f(xs[i + 1])},${f(ys[i + 1])}`;
        }
        const unit = key === 'xpRate' ? ' XP/h' : key === 'goldRate' ? ' gold/h' : key === 'killRate' ? ' /h' : '%';
        const fmt = (value) => key === 'capPerKill' ? Number(value.toFixed(2)).toLocaleString(document.documentElement.lang || 'pt-BR') : fmtNum(Math.round(value));
        const change = `${tr('Variação no período')}: ${delta > 0 ? '+' : ''}${fmt(delta)}${key === 'capPerKill' ? ' p.p.' : unit}`;
        const windowHint = tr('O gráfico mostra o ritmo recente em janelas de cerca de um minuto.');
        const prefix = `${label} · `;
        const bins = points.map((p, i) => {
            const left = i ? (xs[i - 1] + xs[i]) / 2 : 0;
            const right = i < n - 1 ? (xs[i] + xs[i + 1]) / 2 : 100;
            const time = p.from && p.from !== p.t ? `${tr('Média das amostras')} ${clockOf(p.from)}–${clockOf(p.t)}` : clockOf(p.t);
            const label = `${time} · ${fmt(p[key])}${unit}\n${change}\n${windowHint}`;
            return `<rect class="spark-hit" x="${f(left)}" y="0" width="${f(right - left)}" height="28"><title>${esc(prefix + label)}</title></rect>`;
        }).join('');
        return `<svg class="spark ${cls}" viewBox="0 0 100 28" preserveAspectRatio="none" role="img" aria-label="${esc(prefix + change)}"><title>${esc(prefix + change + '\n' + windowHint)}</title><path class="spark-area" d="${d} L100,28 L0,28 Z"/><path class="spark-line" d="${d}"/>${bins}</svg>`;
    }
    function trendOf(acc, key) {
        const list = hist[acc];
        if (list.length < 6) return 0;
        const now = list[list.length - 1].t;
        const recentList = list.filter((p) => Number.isFinite(p[key]) && now - p.t <= 120_000);
        const older = list.filter((p) => Number.isFinite(p[key]) && now - p.t > 120_000 && now - p.t <= 480_000);
        if (!recentList.length || !older.length) return 0;
        const recent = recentList.reduce((a, b) => a + b[key], 0) / recentList.length;
        const base = older.reduce((a, b) => a + b[key], 0) / older.length;
        if (!base) return 0;
        return (recent - base) / Math.abs(base);
    }
    const SPARK_CACHE_MAX = 256;
    const sparkCache = new Map();
    function sparkCacheGet(cacheKey) {
        if (!sparkCache.has(cacheKey)) return undefined;
        const val = sparkCache.get(cacheKey);
        sparkCache.delete(cacheKey);
        sparkCache.set(cacheKey, val);
        return val;
    }
    function sparkCacheSet(cacheKey, val) {
        if (sparkCache.has(cacheKey)) sparkCache.delete(cacheKey);
        sparkCache.set(cacheKey, val);
        if (sparkCache.size > SPARK_CACHE_MAX) {
            const oldestKey = sparkCache.keys().next().value;
            if (oldestKey !== undefined) sparkCache.delete(oldestKey);
        }
        return val;
    }
    function historySpark(list, key, tone) {
        const arr = Array.isArray(list) ? list : [];
        const len = arr.length;
        const accId = arr === hist[1] ? 1 : arr === hist[2] ? 2 : arr === hist[3] ? 3 : arr === hist[4] ? 4 : 0;
        const first = len > 0 ? arr[0] : null;
        const last = len > 0 ? arr[len - 1] : null;
        const lang = document.documentElement.lang || 'pt-BR';
        const cacheKey = `${accId}|${key}|${tone}|${lang}|${len}|${first?.t || 0}|${last?.t || 0}|${first?.[key] ?? ''}|${last?.[key] ?? ''}`;
        const hit = sparkCacheGet(cacheKey);
        if (hit !== undefined) return hit;
        return sparkCacheSet(cacheKey, sparkSvg(arr, tone, key));
    }
    function pvpStripTooltip({ rankLabel, pr, mon, queued, queueCfg }) {
        const lines = [];
        const head = [
            rankLabel ? `Elo: ${rankLabel}` : '',
            pr > 0 ? `PR: ${fmtNum(pr)}` : '',
        ].filter(Boolean).join(' · ');
        if (head) lines.push(head);
        if (mon?.games > 0) {
            lines.push(`Vitórias/Derrotas: ${fmtNum(mon.wins)} / ${fmtNum(mon.losses)}`);
        }
        if (mon?.netPr != null && Number.isFinite(Number(mon.netPr)) && (mon.games > 0 || Number(mon.netPr) !== 0)) {
            const net = Math.round(Number(mon.netPr));
            lines.push(`Saldo de PR: ${net >= 0 ? '+' : ''}${net} PR`);
        }
        const queueStatus = queued ? 'Na fila' : (queueCfg ? 'Aguardando fila' : 'Fora da fila');
        lines.push(`Fila: ${queueStatus}`);
        return lines.join('\n');
    }
    function accountChartsHtml(list, profit) {
        return [
            ['zap', 'XP/h', 'xpRate', 'xp'],
            ['coins', 'Lucro/h', 'goldRate', profit < 0 ? 'neg' : 'gold'],
            ['pokeball', 'Capturas por abate', 'capPerKill', 'catch'],
        ].map(([icon, label, key, tone]) => `<div class="pcard-spark-item"><span>${IC(icon)}${label}</span>${historySpark(list, key, tone)}</div>`).join('');
    }
    const trendHtml = (t) => {
        if (Math.abs(t) < 0.08) return '<span class="trend flat" title="Estável">→</span>';
        return t > 0
            ? `<span class="trend up" title="Subindo ${Math.round(t * 100)}% nos últimos minutos">↑</span>`
            : `<span class="trend down" title="Caindo ${Math.round(-t * 100)}% nos últimos minutos">↓</span>`;
    };

    // Dados e HTML dos quatro cards grandes (XP/h, Lucro/h, Capturas, Shinies). O painel Desempenho
    // e o resumo de cada conta usam o mesmo desenho; `sig` muda só quando algo visível muda.
    function heroData(acc) {
        const s = snapshots[acc] || {};
        const st = s.stats || {};
        const m = normalizeMetrics(st);
        const list = hist[acc] || [];
        const gold = m.netGoldPerHour;
        const kills = m.kills;
        const caps = m.captures;
        const capPct = kills > 0 ? m.capturePerKillPct : null;
        const capPctTxt = capPct !== null ? `${String(Number(capPct.toFixed(1))).replace('.', ',')}%` : '-';
        const capPerHour = Number(st.uptimeSec || 0) > 0 ? Math.round(caps / (Number(st.uptimeSec) / 3600)) : 0;
        const kpcTxt = st.killsPerCapture > 0
            ? `Média de ${String(st.killsPerCapture).replace('.', ',')} abates por captura`
            : (kills > 0 ? 'sem capturas ainda' : 'aguardando abates');
        const secPerCap = caps > 0 && Number(st.uptimeSec || 0) > 0 ? Number(st.uptimeSec) / caps : 0;
        const timePerCapTxt = secPerCap > 0
            ? (secPerCap >= 3600
                ? `${Math.floor(secPerCap / 3600)}h${String(Math.floor((secPerCap % 3600) / 60)).padStart(2, '0')}min`
                : (secPerCap >= 60 ? `${Math.floor(secPerCap / 60)}min${String(Math.round(secPerCap % 60)).padStart(2, '0')}s` : `${Math.round(secPerCap)}s`))
            : '';
        const own = Array.isArray(s.ownShinies) ? s.ownShinies.slice(0, 3) : [];
        const missed = m.shiniesMissed;
        const balls = Number(st.ballsThrown || 0);
        const selectiveThrow = s.config?.caidosEnabled === false || (kills >= 5 && balls < kills * 0.85);
        const sig = `${acc}|${st.xpGained}|${st.spentGold}|${balls}|${selectiveThrow ? 1 : 0}|${m.xpPerHour}|${st.xpTrainerPerHour}|${gold}|${caps}|${kills}|${capPctTxt}|${st.killsPerCapture}|${m.shiniesCaptured}|${m.shiniesSeen}|${missed}|${timePerCapTxt}|${list.length}|${list[list.length - 1]?.t || 0}|${own.map((o) => o.ts).join(',')}`;
        return { acc, st, m, list, gold, caps, kills, balls, selectiveThrow, capPctTxt, capPerHour, kpcTxt, timePerCapTxt, own, missed, sig };
    }
    function heroHtml(d, { shiny = true, graphs = true } = {}) {
        const { acc, st, m, list, gold, caps, kills, balls, selectiveThrow, capPctTxt, capPerHour, timePerCapTxt, own, missed } = d;
        const graph = (key, tone) => graphs ? historySpark(list, key, tone) : '';
        const shPct = m.shiniesSeen > 0 ? Math.round((m.shiniesCaptured / m.shiniesSeen) * 100) : 0;
        const xpVal = rateText(st, m.xpPerHour, fmtCompact);
        const xpTrVal = fmtCompact(st.xpTrainerPerHour);
        const showTrXp = Number(st.xpTrainerPerHour || 0) > 0;
        const catchSub = selectiveThrow
            ? [timePerCapTxt, balls === 0 ? 'sem arremessar' : `${fmtCompact(balls)} bolas`].filter(Boolean).join(' · ')
            : (timePerCapTxt || (kills > 0 && caps === 0 ? 'sem capturas ainda' : ''));
        return `
          <div class="hero xp" title="XP do Pokémon por hora desde o início da sessão.">
            <div class="hero-top"><span class="hero-lbl">${IC('zap')}XP/h</span>${trendHtml(trendOf(acc, 'xpRate'))}<span class="hero-meta" title="XP total ganho na sessão">Total <b>${fmtCompact(st.xpGained)}</b></span></div>
            <div class="hero-main"><span class="hero-val">${xpVal}</span>${showTrXp ? `<span class="hero-sub" title="XP do treinador por hora">${IC('user', 'sub-ico')}${xpTrVal}/h</span>` : ''}</div>
            ${graph('xpRate', 'xp')}
          </div>
          <div class="hero gold ${gold < 0 ? 'neg' : 'pos'}" title="Gold ganho menos o gasto em itens, por hora.">
            <div class="hero-top"><span class="hero-lbl">${IC('coins')}Lucro/h</span>${trendHtml(trendOf(acc, 'goldRate'))}<span class="hero-meta">${goldSessHtml(st)}</span></div>
            <div class="hero-main"><span class="hero-val">${rateText(st, gold, signed)}</span>${Number(st.spentGold || 0) > 0 ? `<span class="hero-sub" title="Gasto em itens na sessão">-${IC('coins', 'sub-ico')}${fmtCompact(st.spentGold)}</span>` : ''}</div>
            ${graph('goldRate', gold < 0 ? 'neg' : 'gold')}
          </div>
          <div class="hero catch" title="Capturas na sessão e taxa de capturas por abate.">
            <div class="hero-top"><span class="hero-lbl">${IC('pokeball')}Capturas</span>${trendHtml(trendOf(acc, 'capPerKill'))}<span class="hero-meta"><b>${capPctTxt}</b>${capPerHour > 0 ? ` · ${fmtCompact(capPerHour)}/h` : ''}</span></div>
            <div class="hero-main"><span class="hero-val">${fmtCompact(caps)}</span>${catchSub ? `<span class="hero-sub">${catchSub}</span>` : ''}</div>
            ${graph('capPerKill', 'catch')}
          </div>
          ${shiny ? `<div class="hero shiny${missed ? ' has-miss' : ''}" title="Shinies capturados e vistos nesta sessão.">
            <div class="hero-top"><span class="hero-lbl">${IC('sparkles')}Shinies</span><span class="hero-meta"><b>${m.shiniesCaptured}</b>/${m.shiniesSeen} vistos</span></div>
            <span class="sum-bar shiny${m.shiniesSeen === 0 ? ' is-zero' : ''}"><i style="width:${shPct}%"></i></span>
            <div class="hero-sprites">${own.length
                ? own.map((o) => {
                    const dex = resolvePokemonSpriteDex(o.speciesId, o.name, o.spriteDex);
                    const url = pokemonSpriteUrl(o.speciesId, true, dex, o.name);
                    return url ? `<img src="${url}" data-sprite-dex="${dex}" data-sprite-shiny="1" alt="${esc(o.name)}" title="${esc(o.name)} · ${relTime(o.ts)}" loading="lazy" />` : '';
                }).join('')
                : '<span class="hero-sub">Nenhum capturado ainda</span>'}${missed ? `<span class="miss-tag" title="Vistos e não capturados">${missed} escap${missed > 1 ? 'aram' : 'ou'}</span>` : ''}</div>
          </div>` : ''}`;
    }

    // ===== S15: três números grandes no Desempenho =====
    let lastHeroSig = '';
    function renderHero() {
        const box = $('heroKpis');
        if (!box) return;
        const d = heroData(activeAccount);
        if (d.sig === lastHeroSig) return;
        lastHeroSig = d.sig;
        box.innerHTML = heroHtml(d);
    }

    // ===== S1 e S9: abas compactas e bordas de estado =====
    const shinySeenByAcc = {};
    const flashUntil = {};
    function updateShinyFlash() {
        const now = Date.now();
        for (const acc of ACCOUNTS) {
            const seen = Number(snapshots[acc]?.stats?.shiniesSeen || 0);
            const prev = shinySeenByAcc[acc];
            shinySeenByAcc[acc] = seen;
            if (prev != null && seen > prev) flashUntil[acc] = now + 8000;
        }
    }
    function stateClass(acc) {
        const st = statusOf(acc);
        if (st === 'error') return 'st-error';
        if (st === 'paused' || st === 'standby') return 'st-paused';
        const warns = snapshots[acc]?.modeWarnings || [];
        if (warns.some((w) => w.severity === 'danger')) return 'st-error';
        if (warns.length) return 'st-warn';
        if (st === 'connecting') return 'st-busy';
        if (RUNNING.has(st)) return 'st-ok';
        return 'st-idle';
    }
    const STATE_CLASSES = ['st-error', 'st-paused', 'st-warn', 'st-ok', 'st-busy', 'st-idle'];
    function setStateClass(el, cls, flash) {
        if (!el) return;
        const sig = `${cls}|${flash ? 1 : 0}`;
        if (el.__stateSig === sig) return;
        el.__stateSig = sig;
        for (const c of STATE_CLASSES) el.classList.toggle(c, c === cls);
        el.classList.toggle('flash-shiny', Boolean(flash));
    }
    function renderTabs() {
        const now = Date.now();
        for (const acc of ACCOUNTS) {
            const s = snapshots[acc] || {};
            const tab = document.querySelector(`.acc-tab[data-acc="${acc}"]`);
            const flash = (flashUntil[acc] || 0) > now;
            const cls = stateClass(acc);
            setStateClass(tab, cls, flash);
            setStateClass($(`wv-slot-${acc}`), cls, flash);
            setStateClass(document.querySelector(`.pcard[data-acc="${acc}"]`), cls, flash);
            if (!tab) continue;
            const mark = { 'st-error': '!', 'st-warn': '!', 'st-paused': 'Ⅱ', 'st-busy': '…', 'st-ok': '●', 'st-idle': '○' }[cls];
            if (tab.dataset.statusMark !== mark) tab.dataset.statusMark = mark;
            const pressed = String(acc === activeAccount);
            if (tab.getAttribute('aria-pressed') !== pressed) tab.setAttribute('aria-pressed', pressed);
            const img = $(`tabSprite-${acc}`);
            const poke = s.activePokemon;
            if (img) {
                setPokemonSpriteImg(img, poke?.speciesId, poke?.shiny, poke?.spriteDex, poke?.name);
            }
            const st = s.stats || {};
            const hunt = s.trainer?.huntName && s.trainer.huntName !== '-' ? s.trainer.huntName : '';
            const lines = [
                `Conta ${acc} · ${nickOf(acc)} (tecla ${acc})`,
                [STATUS_LABELS[statusOf(acc)] || statusOf(acc), hunt].filter(Boolean).join(' · '),
            ];
            if (RUNNING.has(statusOf(acc))) lines.push(`${fmtCompact(st.xpPerHour)} XP/h · ${signed(st.netGoldPerHour)} gold/h · ${Number(st.shiniesCaptured || 0)} shiny`);
            if (poke) lines.push(`${poke.name} Nv ${poke.level} · ${poke.hpPercent}% HP`);
            for (const warning of s.modeWarnings || []) if (warning.title) lines.push(warning.title);
            const title = lines.join('\n');
            if (tab.title !== title) tab.title = title;
            const label = [...lines.slice(0, 2), ...(s.modeWarnings || []).map((w) => w.title).filter(Boolean)].join('\n');
            if (tab.getAttribute('aria-label') !== label) tab.setAttribute('aria-label', label);
        }
    }

    // ===== S7: painel vivo no lugar do aviso de Headless =====
    // O que entra em "Últimos eventos": a pessoa escolhe (fica salvo).
    const EV_FILTERS = [
        { id: 'catch', label: 'Capturas', kinds: ['catch'] },
        { id: 'shiny', label: 'Shiny', kinds: ['shiny', 'shiny-miss'] },
        { id: 'reward', label: 'Drops e bônus', kinds: ['reward'] },
        { id: 'farm', label: 'Hunt e loja', kinds: ['hunt', 'shop', 'prey'] },
        { id: 'pvp', label: 'PvP', kinds: ['pvp'] },
        { id: 'live', label: 'Lives', kinds: ['live'] },
        { id: 'alert', label: 'Avisos', kinds: ['warn', 'error'] },
    ];
    const defaultEventFilter = ['catch', 'shiny', 'reward', 'alert'];
    const legacyEventFilter = LS.get('nexo.stageEvFilter', defaultEventFilter);
    const savedEventFilters = LS.getObj('nexo.stageEvFilterByAccount');
    const eventFilters = Object.fromEntries(ACCOUNTS.map((acc) => {
        const saved = savedEventFilters[acc];
        return [acc, Array.isArray(saved) ? saved : Array.isArray(legacyEventFilter) ? legacyEventFilter : defaultEventFilter];
    }));
    let stagePrefs = LS.getObj('nexo.stagePrefs', { hidden: [], swapped: false, stacked: false });
    if (!Array.isArray(stagePrefs.hidden)) stagePrefs.hidden = [];
    const MONITOR_SECTIONS = [
        ['poke', 'Pokémon'],
        ['kpis', 'Números da sessão'],
        ['graphs', 'Gráficos'],
        ['events', 'Eventos'],
        ['buffs', 'Buffs das lives'],
        ['drops', 'Drops'],
        ['pvp', 'Barra de PvP'],
    ];
    const savedSections = LS.getObj('nexo.monitorSectionsByAccount');
    const sectionsByAccount = Object.fromEntries(ACCOUNTS.map((acc) => {
        const hidden = Array.isArray(savedSections?.[acc]) ? savedSections[acc] : stagePrefs.hidden;
        return [acc, MONITOR_SECTIONS.map(([id]) => id).filter((id) => hidden.includes(id))];
    }));
    const monitorHiddenFor = (acc) => sectionsByAccount[acc];

    function syncMonitorVisibility() {
        const options = $('monitorDisplayOptions');
        const legend = options?.querySelector('legend');
        if (legend) legend.textContent = `${window.nexoI18n?.t('Dados da conta') || 'Dados da conta'} ${activeAccount}`;
        for (const input of options?.querySelectorAll('[data-monitor-section]') || []) {
            input.checked = !monitorHiddenFor(activeAccount).includes(input.dataset.monitorSection);
        }
        syncEvFilterInputs();
        for (const acc of ACCOUNTS) {
            const slot = $(`wv-slot-${acc}`);
            if (slot) {
                slot.dataset.monitorHidden = monitorHiddenFor(acc).join(' ');
                slot.toggleAttribute('data-monitor-empty', monitorHiddenFor(acc).length === MONITOR_SECTIONS.length);
            }
            applyStagePrefs(acc);
        }
    }
    const targetAccountsForDisplay = () => ($('exibirAllAccounts')?.checked ? ACCOUNTS : [activeAccount]);
    function setMonitorSection(acc, id, visible) {
        if (!MONITOR_SECTIONS.some(([section]) => section === id)) return;
        const targets = Array.isArray(acc) ? acc : [acc];
        let changed = false;
        for (const a of targets) {
            const current = monitorHiddenFor(a);
            if (visible === !current.includes(id)) continue;
            sectionsByAccount[a] = visible ? current.filter((section) => section !== id) : [...current, id];
            changed = true;
        }
        if (!changed) return;
        LS.set('nexo.monitorSectionsByAccount', sectionsByAccount);
        syncMonitorVisibility();
        for (const a of targets) renderStageLive(a);
        renderPcardsExtra();
        renderWvSummaries();
    }

    function wireInterfaceVisibility(menu) {
        const TOP_RETRACT_DELAY_MS = 1000;
        const TOP_COLLAPSE_ANIM_MS = 250;
        const options = $('hubDisplayOptions');
        const topbar = $('hubTopbar');
        const compactToggle = $('btnToggleTopbarCompact');
        const pinModeBtn = $('btnPinTopbarMode');
        const pinModeMenuBtn = $('btnPinTopbarModeMenu');
        const windowBar = $('windowBar');
        const restore = $('windowBarRestore');
        const stored = LS.get('nexo.hiddenInterface', []);
        const hidden = new Set(Array.isArray(stored) ? stored : []);
        let topCompact = LS.get('nexo.topCompact', false) === true;
        let topBarPinned = LS.get('nexo.topBarPinned', false) === true;
        let topAutoReveal = false;
        let suppressRevealUntilLeave = false;
        let pointerInsideHeader = false;
        let topHideTimer = null;
        let topCollapseTimer = null;

        const headerBand = $('hubHeaderBand');
        const hasOpenTopPopover = () => {
            for (const root of [headerBand, topbar, windowBar]) {
                if (!root) continue;
                if (root.querySelector('details[open], .top-popover:not(.hidden), .update-popover:not(.hidden), .pix-popover:not(.hidden), :popover-open')) return true;
            }
            if (document.querySelector('.top-popover:not(.hidden), .update-popover:not(.hidden), .pix-popover:not(.hidden), #bellPopover:not(.hidden)')) return true;
            return false;
        };
        const clearHideTimer = () => {
            if (topHideTimer) {
                clearTimeout(topHideTimer);
                topHideTimer = null;
            }
        };
        const clearCollapseTimer = () => {
            if (topCollapseTimer) {
                clearTimeout(topCollapseTimer);
                topCollapseTimer = null;
            }
        };

        function sync({ keepWindowBarForAnim = false } = {}) {
            if (topbar) topbar.hidden = hidden.has('topbar');
            const compactMode = topCompact && !hidden.has('topbar');
            const effectiveCompact = topCompact && !topAutoReveal;
            const compactChrome = effectiveCompact && !hidden.has('topbar');
            headerBand?.toggleAttribute('data-top-compact-mode', compactMode);
            headerBand?.toggleAttribute('data-top-revealed', compactMode && topAutoReveal);
            if (windowBar) windowBar.hidden = hidden.has('windowbar') || (compactChrome && !keepWindowBarForAnim);
            if (headerBand) headerBand.hidden = Boolean(topbar?.hidden && windowBar?.hidden);
            if (restore) restore.hidden = !hidden.has('windowbar') || compactChrome;
            document.documentElement.toggleAttribute('data-hide-grid-actions', hidden.has('actions'));
            document.documentElement.removeAttribute('data-top-autohide');
            document.documentElement.removeAttribute('data-top-reveal');
            if (options) {
                for (const input of options.querySelectorAll('[data-hub-region]')) {
                    input.checked = !hidden.has(input.dataset.hubRegion);
                }
            }
        }
        const syncCompact = () => {
            const effectiveCompact = topCompact && !topAutoReveal;
            topbar?.toggleAttribute('data-compact', effectiveCompact);
            if (compactToggle) {
                compactToggle.setAttribute('aria-pressed', String(topCompact));
                const title = topBarPinned
                    ? (topCompact ? 'Expandir barra superior (modo fixo)' : 'Retrair barra superior (modo fixo)')
                    : (topCompact ? 'Fixar barra expandida' : 'Retrair barra (expande ao passar o mouse)');
                compactToggle.title = window.nexoI18n?.t(title) || title;
            }
            pinModeBtn?.setAttribute('aria-pressed', String(topBarPinned));
            pinModeBtn?.classList.toggle('active', topBarPinned);
            pinModeMenuBtn?.setAttribute('aria-checked', String(topBarPinned));
        };
        const revealTopChrome = () => {
            clearHideTimer();
            clearCollapseTimer();
            if (topAutoReveal) return;
            if (windowBar && !hidden.has('windowbar') && windowBar.hidden) {
                windowBar.hidden = false;
                void windowBar.offsetHeight;
            }
            topAutoReveal = true;
            syncCompact();
            sync();
        };
        const collapseTopChromeSmooth = () => {
            clearCollapseTimer();
            if (!topAutoReveal) return;
            topAutoReveal = false;
            syncCompact();
            sync({ keepWindowBarForAnim: true });
            topCollapseTimer = setTimeout(() => {
                topCollapseTimer = null;
                if (topCompact && !topAutoReveal) sync();
            }, TOP_COLLAPSE_ANIM_MS);
        };
        const scheduleRetractTopChrome = () => {
            if (!topCompact || topBarPinned || !topAutoReveal || topHideTimer) return;
            topHideTimer = setTimeout(() => {
                topHideTimer = null;
                if (!topCompact || topBarPinned || pointerInsideHeader || hasOpenTopPopover()) return;
                collapseTopChromeSmooth();
            }, TOP_RETRACT_DELAY_MS);
        };
        const togglePinTopbarMode = () => {
            topBarPinned = !topBarPinned;
            if (topBarPinned && topCompact && topAutoReveal) {
                topCompact = false;
                topAutoReveal = false;
                LS.set('nexo.topCompact', false);
            }
            LS.set('nexo.topBarPinned', topBarPinned);
            clearHideTimer();
            clearCollapseTimer();
            syncCompact();
            sync();
        };
        pinModeBtn?.addEventListener('click', togglePinTopbarMode);
        pinModeMenuBtn?.addEventListener('click', togglePinTopbarMode);
        compactToggle?.addEventListener('click', () => {
            topCompact = !topCompact;
            LS.set('nexo.topCompact', topCompact);
            clearHideTimer();
            clearCollapseTimer();
            topAutoReveal = false;
            suppressRevealUntilLeave = topCompact;
            syncCompact();
            sync();
        });
        topbar?.addEventListener('focusin', (ev) => {
            if (topCompact && !topAutoReveal && ev.target.matches('.acc-tab:focus-visible[data-tip]')) showTip(ev.target);
        });
        topbar?.addEventListener('focusout', (ev) => {
            if (tipTarget === ev.target) hideTip();
        });
        if (topbar && typeof ResizeObserver === 'function') {
            const topSize = new ResizeObserver(() => {
                if (topbar.offsetHeight) document.documentElement.style.setProperty('--topbar-h', `${topbar.offsetHeight}px`);
            });
            topSize.observe(topbar);
        }
        window.addEventListener('nexo:lang-change', syncCompact);
        syncCompact();
        options?.addEventListener('change', (event) => {
            const { checked, dataset: { hubRegion } } = event.target;
            if (!hubRegion) return;
            if (checked) hidden.delete(hubRegion);
            else hidden.add(hubRegion);
            LS.set('nexo.hiddenInterface', [...hidden]);
            sync();
            if (windowBar?.hidden) {
                menu.open = false;
                $('btnRestoreWindowBar')?.focus();
            }
        });
        $('btnRestoreWindowBar')?.addEventListener('click', () => {
            hidden.delete('windowbar');
            LS.set('nexo.hiddenInterface', [...hidden]);
            sync();
            menu.querySelector('summary')?.focus();
        });
        headerBand?.addEventListener('pointerenter', () => {
            pointerInsideHeader = true;
            if (!topCompact || topBarPinned || suppressRevealUntilLeave) return;
            revealTopChrome();
        });
        headerBand?.addEventListener('pointerleave', () => {
            pointerInsideHeader = false;
            suppressRevealUntilLeave = false;
            if (!topCompact || topBarPinned) return;
            const active = document.activeElement;
            if (active && headerBand.contains(active) && !active.matches('input, textarea, select')) {
                active.blur();
            }
            scheduleRetractTopChrome();
        });
        window.addEventListener('blur', () => {
            pointerInsideHeader = false;
            suppressRevealUntilLeave = false;
            if (topCompact && !topBarPinned && topAutoReveal && !hasOpenTopPopover()) {
                scheduleRetractTopChrome();
            }
        });
        document.addEventListener('click', () => {
            if (topCompact && !topBarPinned && topAutoReveal && !pointerInsideHeader && !hasOpenTopPopover()) {
                scheduleRetractTopChrome();
            }
        }, true);
        document.addEventListener('toggle', () => {
            if (topCompact && !topBarPinned && topAutoReveal && !pointerInsideHeader && !hasOpenTopPopover()) {
                scheduleRetractTopChrome();
            }
        }, true);
        sync();
    }

    function syncEvFilterInputs() {
        for (const inp of document.querySelectorAll('#monitorDisplayOptions [data-ev-toggle]')) {
            inp.checked = eventFilters[activeAccount].includes(inp.dataset.evToggle);
        }
    }

    function setEventFilter(acc, id, enabled) {
        const targets = Array.isArray(acc) ? acc : [acc];
        let changed = false;
        for (const a of targets) {
            const filter = eventFilters[a];
            if (!filter || filter.includes(id) === enabled) continue;
            eventFilters[a] = enabled ? [...filter, id] : filter.filter((value) => value !== id);
            const events = $(`stageLive-${a}`)?.querySelector('.sl-events');
            if (events) delete events.dataset.sig;
            changed = true;
        }
        if (!changed) return;
        LS.set('nexo.stageEvFilterByAccount', eventFilters);
        syncEvFilterInputs();
        for (const a of targets) renderStageLive(a);
        renderPcardsExtra();
        renderWvSummaries();
    }

    function wireMonitorVisibility() {
        const menu = $('monitorDisplay');
        const options = $('monitorDisplayOptions');
        if (!menu || !options) return;
        wireInterfaceVisibility(menu);
        for (const [id, label] of MONITOR_SECTIONS) {
            const row = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.dataset.monitorSection = id;
            checkbox.checked = !monitorHiddenFor(activeAccount).includes(id);
            row.append(checkbox, document.createTextNode(label));
            options.append(row);
        }
        const pvpRow = document.createElement('label');
        const pvpCheckbox = document.createElement('input');
        pvpCheckbox.type = 'checkbox';
        pvpCheckbox.dataset.evToggle = 'pvp';
        pvpCheckbox.checked = eventFilters[activeAccount].includes('pvp');
        pvpRow.append(pvpCheckbox, document.createTextNode('Mostrar PvP em Eventos recentes'));
        options.append(pvpRow);
        options.addEventListener('change', (event) => {
            const checkbox = event.target;
            if (checkbox.id === 'exibirAllAccounts') return;
            const evId = checkbox.dataset.evToggle;
            if (evId) {
                setEventFilter(targetAccountsForDisplay(), evId, checkbox.checked);
                return;
            }
            const id = checkbox.dataset.monitorSection;
            if (!id) return;
            setMonitorSection(targetAccountsForDisplay(), id, checkbox.checked);
        });
        renderMonitorTilesMenu();
        $('monitorTilesOptions')?.addEventListener('change', (event) => {
            const tileId = event.target?.dataset?.sumTileToggle;
            if (!tileId) return;
            for (const a of targetAccountsForDisplay()) {
                const sumPrefs = sumPrefsFor(a);
                if (event.target.checked) sumPrefs.hidden = sumPrefs.hidden.filter((x) => x !== tileId);
                else if (!sumPrefs.hidden.includes(tileId)) sumPrefs.hidden = [...sumPrefs.hidden, tileId];
            }
            saveSumPrefs();
            renderMonitorTilesMenu();
            renderWvSummaries();
        });
        document.addEventListener('click', (event) => {
            const hideBtn = event.target.closest?.('[data-monitor-hide]');
            if (!hideBtn) return;
            const id = hideBtn.dataset.monitorHide;
            const acc = Number(hideBtn.closest('.wv-slot')?.dataset.slot) || activeAccount;
            setMonitorSection(acc, id, false);
        });
        document.addEventListener('click', (event) => {
            if (!menu.open) return;
            const path = event.composedPath?.();
            if (path ? path.includes(menu) : (!event.target?.isConnected || menu.contains(event.target))) return;
            menu.open = false;
        });
        menu.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || !menu.open) return;
            menu.open = false;
            menu.querySelector('summary')?.focus();
        });
        syncMonitorVisibility();
    }

    function inventoryTotals(s) {
        const balls = Object.values(s?.inventory?.balls || {}).reduce((sum, v) => sum + Number(v || 0), 0);
        const items = s?.inventory?.items || {};
        const potions = [200, 201, 202, 203, 204, 70070].reduce((sum, id) => sum + Number(items[id] || 0), 0);
        const revives = Number(items[205] || 0) + Number(items[206] || 0);
        return { balls, potions, revives };
    }

    const STAGE_HTML = `
      <dl class="overview-summary sl-account-summary" aria-label="Resumo da conta"></dl>
      <div class="sl-hero">
        <div class="sl-poke">
          <div class="sl-ring"><img class="sl-sprite" alt="" /></div>
          <div class="sl-poke-name"></div>
          <div class="sl-poke-hp"></div>
          <div class="sl-poke-xp wv-sum-bar-row" hidden><span class="wv-sum-bar-lbl">XP</span><div class="wv-sum-xp"><i></i></div><span class="wv-sum-bar-pct"></span></div>
        </div>
        <div class="sl-main">
          <div class="sl-kpis">
            <div class="sl-kpi xp"><div class="hero-top"><span class="hero-lbl">${IC('zap')}XP/h</span><span class="hero-meta" data-k="xpSess"></span></div><div class="hero-main"><b data-k="xp"></b><small data-k="xpTr"></small></div><i data-k="xpSpark"></i></div>
            <div class="sl-kpi gold"><div class="hero-top"><span class="hero-lbl">${IC('coins')}Lucro/h</span><span class="hero-meta" data-k="goldSess"></span></div><div class="hero-main"><b data-k="gold"></b><small data-k="goldSpent"></small></div><i data-k="goldSpark"></i></div>
            <div class="sl-kpi catch"><div class="hero-top"><span class="hero-lbl">${IC('pokeball')}Capturas</span><span class="hero-meta" data-k="capturesSub"></span></div><div class="hero-main"><b data-k="captures"></b><small data-k="capturesSub2"></small></div></div>
            <div class="sl-kpi kills"><div class="hero-top"><span class="hero-lbl">${IC('swords')}Abates</span><span class="hero-meta" data-k="killsHour"></span></div><div class="hero-main"><b data-k="kills"></b><small data-k="killsSub"></small></div><i data-k="killSpark"></i></div>
          </div>
          <div class="sl-kpis sl-kpis-detail">
            <div class="sl-kpi catch"><span class="hero-lbl">Capturas por abate</span><div class="hero-main"><b data-k="capPct"></b></div><i data-k="capSpark"></i></div>
            <div class="sl-kpi shiny"><span class="hero-lbl">Shinies</span><div class="hero-main"><b data-k="shinyInline"></b></div></div>
            <div class="sl-kpi"><span class="hero-lbl">Tempo por abate</span><div class="hero-main"><b data-k="killTime"></b></div></div>
            <div class="sl-kpi"><span class="hero-lbl">Tempo ativo</span><div class="hero-main"><b data-k="activeTime"></b></div></div>
          </div>
          <div class="monitor-charts" data-k="charts"></div>
          <div class="sl-hero-foot">
            <div class="sl-pvp" hidden></div>
            <div class="sl-custom-bar">
              <button type="button" class="sl-cb-btn sl-actions-trigger" popovertarget="stage-actions-ACCOUNT" aria-controls="stage-actions-ACCOUNT">Ações do farm</button>
              <div class="sl-actions-menu" id="stage-actions-ACCOUNT" popover="auto" role="group" aria-label="Ações do farm">
                <button type="button" class="sl-cb-btn" data-sl-act="restock" title="Repor bolas, poções e revives" autofocus>${IC('cart')}Repor itens</button>
                <button type="button" class="sl-cb-btn" data-sl-act="center">${IC('hospital')}Ir ao Centro Pokémon</button>
                <button type="button" class="sl-cb-btn" data-sl-act="prey" title="Rolar ou escolher Prey">${IC('crosshair')}Rolar Prey</button>
                <button type="button" class="sl-cb-btn" data-sl-opt="swap" aria-pressed="false">${IC('refresh')}Inverter eventos e buffs</button>
                <button type="button" class="sl-cb-btn" data-sl-opt="stack" aria-pressed="false">${IC('columns')}Usar uma coluna</button>
                <button type="button" class="sl-cb-btn" data-sl-act="reset-session" title="Zerar sessão do Hub e do jogo, capturas e eventos desta conta">${IC('trash')}Zerar sessão</button>
              </div>
            </div>
          </div>
          <div class="sl-meta-strip" data-k="metaStrip"></div>
        </div>
      </div>
      <div class="sl-bottom">
        <div class="sl-col">
          <div class="sl-ev-head"><h4>${IC('activity')}Últimos eventos</h4><details class="sl-event-controls"><summary>Filtrar</summary><div class="sl-ev-filter" role="group" aria-label="O que aparece aqui">${EV_FILTERS.map((f) => `<button type="button" data-ev-f="${f.id}" aria-pressed="false">${f.label}</button>`).join('')}</div></details></div>
          <ul class="sl-events" tabindex="0" aria-label="Eventos recentes"></ul>
        </div>
        <div class="sl-col sl-side">
          <div class="sl-ev-head"><h4>${IC('tv')}Buffs das lives</h4><div class="bview-seg" role="radiogroup" aria-label="Como mostrar os buffs"><button type="button" data-bview-pick="flat" role="radio">Resumo</button><button type="button" data-bview-pick="detalhe" role="radio">Detalhado</button></div></div>
          <div class="sl-buffs"></div>
          <h4>${IC('package')}Drops da sessão</h4>
          <div class="sl-drops"></div>
        </div>
      </div>`;
    // A escolha vale para Visão geral, aba Lives e tela grande.
    let buffView = LS.get('nexo.buffView', 'flat') === 'detalhe' ? 'detalhe' : 'flat';
    document.documentElement.dataset.buffView = buffView;
    document.addEventListener('click', (ev) => {
        const b = ev.target.closest?.('[data-bview-pick]');
        if (!b) return;
        buffView = b.dataset.bviewPick === 'detalhe' ? 'detalhe' : 'flat';
        LS.set('nexo.buffView', buffView);
        document.documentElement.dataset.buffView = buffView;
        syncBuffViewButtons();
        renderOverviewExtras();
        for (const acc of ACCOUNTS) renderStageLive(acc);
    });
    function syncBuffViewButtons(scope = document) {
        scope.querySelectorAll('[data-bview-pick]').forEach((b) => {
            const checked = b.dataset.bviewPick === buffView ? 'true' : 'false';
            if (b.getAttribute('aria-checked') !== checked) b.setAttribute('aria-checked', checked);
        });
    }
    const MISS_BALL_LABELS = { 1: 'Poke Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball', 5: 'Beast Ball' };
    const eventCache = new Map();
    function recentEvents(acc, n) {
        const evFilter = eventFilters[acc];
        const logs = snapshots[acc]?.logs || [];
        const cached = eventCache.get(acc);
        if (cached?.logs === logs && cached.filter === evFilter) return cached.rows.slice(0, n);
        const kinds = new Set(EV_FILTERS.filter((f) => evFilter.includes(f.id)).flatMap((f) => f.kinds));
        const out = [];
        for (let i = logs.length - 1; i >= 0; i--) {
            if (kinds.has(classifyLogEntry(logs[i]).vKind)) out.push(logs[i]);
        }
        const rows = out.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0)).slice(0, 12);
        eventCache.set(acc, { logs, filter: evFilter, rows });
        return rows.slice(0, n);
    }
    function monitorEventHtml(acc, color, entry, shorten = false) {
        const { vKind, cleanText, icon } = classifyLogEntry(entry);
        const line = shorten ? cleanText.replace(/\.\s*Placar da sessão:.*$/i, '') : cleanText;
        const ts = Number(entry.ts) || 0;
        return `<li class="ev ${esc(vKind)}" data-acc="${acc}" data-acc-color="${esc(color)}" data-event-time="${ts}">${IC(icon)}<span class="ev-text" title="${esc(cleanText)}">${evTextHtml(line)}</span><time>${ts ? clockOf(ts) : '–'}</time></li>`;
    }
    function closeStageActions(menu, closeSlotMenu = false) {
        if (!menu?.hidePopover) return;
        const slotMenu = menu.closest('.wv-slot')?.querySelector('.wv-options:popover-open');
        menu.hidePopover();
        if (closeSlotMenu) slotMenu?.hidePopover();
        const trigger = slotMenu
            ? (closeSlotMenu ? slotMenu.previousElementSibling : slotMenu.querySelector('.sl-compact-actions'))
            : menu.previousElementSibling;
        trigger?.focus();
    }
    document.addEventListener('click', (ev) => {
        const slAct = ev.target.closest?.('[data-sl-act]');
        if (slAct) {
            closeStageActions(slAct.closest('.sl-actions-menu'), true);
            const stageEl = slAct.closest('[id^="stageLive-"]');
            const acc = Number(stageEl?.id?.replace('stageLive-', '') || activeAccount);
            const act = slAct.dataset.slAct;
            if (act === 'restock') void runGameAction('restock-now', {}, '', acc);
            else if (act === 'center') void runGameAction('go-center', {}, '', acc);
            else if (act === 'prey') void runGameAction('roll-prey', {}, '', acc);
            else if (act === 'reset-session') void window.nexoResetAccountSession?.(acc);
            return;
        }
        const slOpt = ev.target.closest?.('[data-sl-opt]');
        if (slOpt) {
            closeStageActions(slOpt.closest('.sl-actions-menu'), true);
            if (slOpt.dataset.slOpt === 'swap') stagePrefs.swapped = !stagePrefs.swapped;
            else if (slOpt.dataset.slOpt === 'stack') stagePrefs.stacked = !stagePrefs.stacked;
            LS.set('nexo.stagePrefs', stagePrefs);
            for (const acc of ACCOUNTS) applyStagePrefs(acc);
            return;
        }
        const b = ev.target.closest?.('[data-ev-f]');
        if (!b) return;
        const id = b.dataset.evF;
        const slot = b.closest('.wv-slot');
        const acc = Number(slot?.dataset.slot) || activeAccount;
        setEventFilter(acc, id, !eventFilters[acc].includes(id));
    });
    function applyStagePrefs(acc) {
        const host = $(`stageLive-${acc}`);
        if (!host) return;
        for (const [id] of MONITOR_SECTIONS) {
            host.classList.toggle(`sl-hide-${id}`, monitorHiddenFor(acc).includes(id));
        }
        host.classList.toggle('sl-swapped', Boolean(stagePrefs.swapped));
        host.classList.toggle('sl-stacked', Boolean(stagePrefs.stacked));
        const swBtn = host.querySelector('[data-sl-opt="swap"]');
        if (swBtn) swBtn.setAttribute('aria-pressed', stagePrefs.swapped ? 'true' : 'false');
        const stBtn = host.querySelector('[data-sl-opt="stack"]');
        if (stBtn) stBtn.setAttribute('aria-pressed', stagePrefs.stacked ? 'true' : 'false');
    }
    const stageElements = new WeakMap();
    function renderStageLive(acc) {
        if (viewMode !== 'grid' && (viewMode !== 'split' || acc !== activeAccount)) return;
        const host = $(`stageLive-${acc}`);
        const ph = $(`wv-ph-${acc}`);
        if (!host || !ph || (viewMode === 'grid' && !slotVisibleInGrid(acc))) return;
        const hiddenSections = monitorHiddenFor(acc);
        const s = snapshots[acc] || {};
        const status = statusOf(acc);
        const live = Boolean(s.session) && ['connected', 'paused', 'connecting', 'standby', 'error'].includes(status) && !isEmbedded(acc);
        if (ph.classList.contains('has-live') !== live) ph.classList.toggle('has-live', live);
        if (!live) return;
        if (!host.dataset.built) {
            host.dataset.built = '1';
            host.innerHTML = STAGE_HTML.replaceAll('stage-actions-ACCOUNT', `stage-actions-${acc}`);
            host.querySelector('.sl-actions-menu').addEventListener('keydown', (ev) => {
                if (ev.key !== 'Escape') return;
                ev.preventDefault();
                ev.stopPropagation();
                closeStageActions(ev.currentTarget);
            });
            const slotOptions = $(`wv-options-${acc}`);
            if (slotOptions && !slotOptions.querySelector('.sl-compact-actions')) {
                const trigger = host.querySelector('.sl-actions-trigger').cloneNode(true);
                trigger.className = 'btn sm sl-compact-actions';
                trigger.setAttribute('aria-label', `Ações do farm da Conta ${acc}`);
                slotOptions.prepend(trigger);
            }
            stageElements.set(host, Object.fromEntries([...host.querySelectorAll('[data-k]')].map((el) => [el.dataset.k, el])));
            applyStagePrefs(acc);
        }
        if (viewMode === 'split') {
            applyStagePrefs(acc);
            return;
        }
        const st = s.stats || {};
        const poke = s.activePokemon;
        const slPvpm = s.gameIntel?.pvpMeta;
        const slPvpMon = slPvpm?.monitor;
        const slAutoTeam = slPvpm?.autoTeamStatus;
        const slList = hist[acc] || [];
        const slLogs = s.logs || [];
        const slLivesSig = s.lives
            ? `${s.lives.hasTwitchToken ? 1 : 0}:${s.lives.hasKickToken ? 1 : 0}:${liveHoursSig(s.lives)}:${BUFF_KINDS.map(([k]) => `${Math.round(Number(s.lives.activeBonuses?.twitch?.[k] || 0))},${Math.round(Number(s.lives.activeBonuses?.kick?.[k] || 0))}`).join(';')}`
            : '';
        const slDropsSig = (s.drops?.featured || []).map((d) => `${d.key}:${d.qty}`).join(',');
        const slAccColor = window.nexoIcons?.accountUiAccent?.(acc) || window.nexoIcons?.accountAccent?.(acc) || 'azul';
        const stageSig = [
            hiddenSections.join(','), buffView, document.documentElement.lang, slAccColor,
            s.status || '', s.trainer?.huntName || '', s.config?.farmObjective || '', s.config?.huntGuideMetric || '',
            s.config?.pvpQueueEnabled ? 1 : 0, s.config?.caidosEnabled === false ? 0 : 1,
            s.collection?.mode || '', s.collection?.topCatch?.loaded || '', s.collection?.topCatch?.count || '', s.collection?.targetName || '',
            st.uptimeSec, st.xpPerHour, st.netGoldPerHour, st.xpGained, st.xpTrainerPerHour, st.spentGold,
            st.kills, st.captures, st.shiniesCaptured, st.shiniesSeen, st.avgKillSec, st.killsPerMin, st.ballsThrown,
            poke?.speciesId, poke?.shiny ? 1 : 0, poke?.name, poke?.level, poke?.hpPercent, poke?.hp, poke?.maxHp, poke?.xp, poke?.maxXp, poke?.spriteDex,
            slPvpm?.rankIntel?.pr || 0, slPvpm?.rankIntel?.inQueue ? 1 : 0, slPvpMon?.queued ? 1 : 0, slPvpMon?.rankLabel || '', slPvpMon?.games || 0, slPvpMon?.wins || 0, slPvpMon?.losses || 0, slPvpMon?.netPr || 0,
            slAutoTeam ? `${slAutoTeam.phase || ''}:${(slAutoTeam.members || []).map((x) => `${x.name}:${x.power}`).join(',')}` : '',
            slLivesSig, slDropsSig,
            slList.length, slList[slList.length - 1]?.t || 0,
            slLogs.length, slLogs[slLogs.length - 1]?.ts || 0, eventFilters[acc].join(','),
        ].join('|');
        if (host.dataset.stageSig === stageSig) return;
        host.dataset.stageSig = stageSig;
        const q = (sel) => host.querySelector(sel);
        const m = normalizeMetrics(st);
        const summaryEl = q('.sl-account-summary');
        if (summaryEl) {
            const sumSig = `${s.status || ''}|${s.trainer?.huntName || ''}|${poke?.name || ''}|${poke?.level || ''}|${s.collection?.mode || ''}|${s.collection?.topCatch?.loaded || ''}|${s.collection?.topCatch?.count || ''}|${s.collection?.targetName || ''}|${s.config?.farmObjective || ''}|${s.config?.huntGuideMetric || ''}|${m.xpPerHour}|${m.netGoldPerHour}|${m.captures}|${m.kills}|${m.shiniesCaptured}`;
            if (summaryEl.dataset.sumSig !== sumSig) {
                summaryEl.dataset.sumSig = sumSig;
                renderAccountSummary(summaryEl, s);
            }
        }
        const evFilter = eventFilters[acc];
        const filterSig = evFilter.join(',');
        if (host.dataset.filterSig !== filterSig) {
            host.dataset.filterSig = filterSig;
            host.querySelectorAll('[data-ev-f]').forEach((b) => b.setAttribute('aria-pressed', String(evFilter.includes(b.dataset.evF))));
        }
        const img = q('.sl-sprite');
        setPokemonSpriteImg(img, poke?.speciesId, poke?.shiny, poke?.spriteDex, poke?.name);
        const hp = poke ? Math.max(0, Math.min(100, Number(poke.hpPercent || 0))) : 0;
        const ring = q('.sl-ring');
        const ringClass = `sl-ring ${hp > 50 ? 'ok' : hp > 20 ? 'mid' : 'low'}`;
        if (ring.style.getPropertyValue('--hp') !== String(hp)) ring.style.setProperty('--hp', String(hp));
        if (ring.className !== ringClass) ring.className = ringClass;
        const name = poke ? `${poke.name}${poke.shiny ? ' ★' : ''}` : 'Aguardando Pokémon';
        const lvTxt = poke ? `Nv ${poke.level}` : '';
        const hpText = poke ? `${fmtNum(poke.hp)} / ${fmtNum(poke.maxHp)} HP` : '';
        const nameEl = q('.sl-poke-name');
        const hpEl = q('.sl-poke-hp');
        const nameHtml = lvTxt ? `${escapeHtml(name)}<span class="sl-poke-lv">${escapeHtml(lvTxt)}</span>` : escapeHtml(name);
        if (nameEl.__h !== nameHtml) { nameEl.__h = nameHtml; nameEl.innerHTML = nameHtml; }
        if (hpEl.textContent !== hpText) hpEl.textContent = hpText;
        const slXpd = activePokemonXp(acc, poke);
        const slXpPct = slXpd && Number.isFinite(slXpd.pct) ? Math.max(0, Math.min(100, slXpd.pct)) : null;
        const slXpRow = q('.sl-poke-xp');
        if (slXpRow) {
            if (slXpRow.hidden !== (slXpPct === null)) slXpRow.hidden = slXpPct === null;
            if (slXpPct !== null) {
                const slXpTitle = slXpd.max > 0 ? `${fmtNum(slXpd.cur)} / ${fmtNum(slXpd.max)} XP (${Math.round(slXpPct)}%)` : `XP ${Math.round(slXpPct)}%`;
                if (slXpRow.title !== slXpTitle) slXpRow.title = slXpTitle;
                const xpFill = slXpRow.querySelector('.wv-sum-xp i');
                const slXpW = `${slXpPct.toFixed(1)}%`;
                if (xpFill && xpFill.style.width !== slXpW) xpFill.style.width = slXpW;
                const xpPctEl = slXpRow.querySelector('.wv-sum-bar-pct');
                if (xpPctEl && xpPctEl.textContent !== `${Math.round(slXpPct)}%`) xpPctEl.textContent = `${Math.round(slXpPct)}%`;
            }
        }
        const slPvpPr = Number(slPvpm?.rankIntel?.pr || 0);
        const slPvpQueued = Boolean(slPvpMon?.queued || slPvpm?.rankIntel?.inQueue);
        const slPvpQueueCfg = Boolean(s.config?.pvpQueueEnabled);
        const slHasPvp = Boolean(slPvpQueued || slPvpPr > 0 || slPvpMon?.rankLabel || slPvpMon?.games > 0 || slPvpQueueCfg);
        const slPvpBox = q('.sl-pvp');
        if (slPvpBox) {
            if (slPvpBox.hidden === slHasPvp) slPvpBox.hidden = !slHasPvp;
            if (slHasPvp) {
                const slPvpSig = [slPvpQueued, slPvpQueueCfg, slPvpPr, slPvpMon?.rankLabel, slPvpMon?.games, slPvpMon?.wins, slPvpMon?.losses, slPvpMon?.netPr ?? ''].join(':');
                if (slPvpBox.dataset.sig !== slPvpSig) {
                    slPvpBox.dataset.sig = slPvpSig;
                    const score = slPvpMon?.games > 0
                        ? `<span class="pvp-score" title="${fmtNum(slPvpMon.wins)} vitórias / ${fmtNum(slPvpMon.losses)} derrotas"><span class="pvp-w" aria-label="vitórias">${fmtNum(slPvpMon.wins)}</span><span class="pvp-l" aria-label="derrotas">${fmtNum(slPvpMon.losses)}</span></span>`
                        : '';
                    const pill = slPvpQueued
                        ? '<span class="pvp-pill on" title="Na fila"><span class="sr-only">Na fila</span></span>'
                        : (slPvpQueueCfg
                            ? '<span class="pvp-pill wait" title="Aguardando fila"><span class="sr-only">Aguardando</span></span>'
                            : '<span class="pvp-pill off" title="Fora da fila"><span class="sr-only">Fora da fila</span></span>');
                    const rankBadge = window.nexoIcons?.rankBadge?.(slPvpMon?.rankLabel) || (slPvpMon?.rankLabel ? `<b class="pvp-rank" data-liga="${String(slPvpMon.rankLabel).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')}">${escapeHtml(slPvpMon.rankLabel)}</b>` : '');
                    const leadIco = rankBadge || `<span class="pvp-ttl" title="PvP">${IC('swords')}</span>`;
                    const slPvpTip = pvpStripTooltip({
                        rankLabel: slPvpMon?.rankLabel,
                        pr: slPvpPr,
                        mon: slPvpMon,
                        queued: slPvpQueued,
                        queueCfg: slPvpQueueCfg,
                    });
                    slPvpBox.innerHTML = `<div class="wv-sum-pvp" data-monitor-block="pvp" title="${esc(slPvpTip)}">${leadIco}${slPvpPr > 0 ? `<b class="pvp-pr">${fmtNum(slPvpPr)} PR</b>` : ''}${score}${pill}<button type="button" class="wv-pvp-hide" data-monitor-hide="pvp" title="Ocultar barra de PvP (reative em Exibir)" aria-label="Ocultar barra de PvP">×</button></div>`;
                }
            }
        }
        const fields = stageElements.get(host);
        const setText = (k, v) => {
            const el = fields[k];
            if (!el || el.__v === v) return;
            el.__v = v;
            el.textContent = v;
        };
        const setHtml = (k, v) => {
            const el = fields[k];
            if (!el || el.__v === v) return;
            el.__v = v;
            el.innerHTML = v;
        };
        const fmtSlUptime = (sec) => {
            const sn = Math.max(0, Math.floor(Number(sec) || 0));
            const h = Math.floor(sn / 3600);
            const mMin = Math.floor((sn % 3600) / 60);
            const sc = sn % 60;
            return `${String(h).padStart(2, '0')}:${String(mMin).padStart(2, '0')}:${String(sc).padStart(2, '0')}`;
        };
        setText('xp', rateText(st, m.xpPerHour, fmtCompact));
        setHtml('xpSess', `<span title="XP total ganho na sessão">Total <b>${fmtCompact(st.xpGained)}</b></span>`);
        setHtml('xpTr', `<span class="sub-ico-wrap" title="XP do treinador por hora">${IC('user', 'sub-ico')}${fmtCompact(st.xpTrainerPerHour)}/h</span>`);
        setText('gold', rateText(st, m.netGoldPerHour, signed));
        setHtml('goldSess', goldSessHtml(st));
        setHtml('goldSpent', Number(st.spentGold || 0) > 0 ? `<span class="sub-ico-wrap" title="Gasto em itens na sessão">-${IC('coins', 'sub-ico')}${fmtCompact(st.spentGold)}</span>` : '');
        host.querySelector('.sl-kpi.gold').classList.toggle('neg', m.netGoldPerHour < 0);
        const slCapPctVal = m.kills > 0 ? `${String(Number(m.capturePerKillPct.toFixed(1))).replace('.', ',')}%` : '-';
        const capPerHour = Number(st.uptimeSec || 0) > 0 ? Math.round(m.captures / (Number(st.uptimeSec) / 3600)) : 0;
        setText('captures', fmtCompact(m.captures));
        setText('capturesSub', capPerHour > 0 ? `${fmtCompact(capPerHour)}/h` : '');
        setText('capPct', slCapPctVal);
        {
            const secPerCap = m.captures > 0 && Number(st.uptimeSec || 0) > 0 ? Number(st.uptimeSec) / m.captures : 0;
            const tpc = secPerCap >= 3600
                ? `${Math.floor(secPerCap / 3600)}h${String(Math.floor((secPerCap % 3600) / 60)).padStart(2, '0')}min`
                : (secPerCap >= 60 ? `${Math.floor(secPerCap / 60)}min${String(Math.round(secPerCap % 60)).padStart(2, '0')}s` : (secPerCap > 0 ? `${Math.round(secPerCap)}s` : ''));
            setText('capturesSub2', m.captures > 0 && tpc ? tpc : (m.kills > 0 && m.captures === 0 ? 'sem capturas ainda' : ''));
        }
        const slMissed = m.shiniesMissed;
        const slShinyEl = host.querySelector('[data-k="shinyInline"]');
        if (slShinyEl) {
            slShinyEl.classList.toggle('has-shiny', m.shiniesCaptured > 0 || m.shiniesSeen > 0);
            const title = `Shinies: ${m.shiniesCaptured} capturados · ${m.shiniesSeen} vistos`;
            if (slShinyEl.dataset.rawTitle !== title) {
                slShinyEl.dataset.rawTitle = title;
                slShinyEl.title = title;
            }
        }
        setHtml('shinyInline', `${m.shiniesCaptured}/${m.shiniesSeen}${slMissed ? ` <small class="miss-tag" title="Vistos e não capturados">${slMissed} escap${slMissed > 1 ? 'aram' : 'ou'}</small>` : ''}`);
        if (!hiddenSections.includes('graphs')) {
            const goldTone = m.netGoldPerHour < 0 ? 'neg' : 'gold';
            const slSparkSig = `${hist[acc].length}|${hist[acc][hist[acc].length - 1]?.t || 0}|${goldTone}`;
            if (host.dataset.sparkSig !== slSparkSig) {
                host.dataset.sparkSig = slSparkSig;
                setHtml('xpSpark', historySpark(hist[acc], 'xpRate', 'xp'));
                setHtml('goldSpark', historySpark(hist[acc], 'goldRate', goldTone));
                setHtml('capSpark', historySpark(hist[acc], 'capPerKill', 'catch'));
                setHtml('killSpark', historySpark(hist[acc], 'killRate', 'kills'));
            }
            const standalone = q('.monitor-charts');
            if (hiddenSections.includes('kpis') && standalone.dataset.sig !== slSparkSig) {
                standalone.dataset.sig = slSparkSig;
                setHtml('charts', accountChartsHtml(hist[acc], m.netGoldPerHour));
            }
        }
        const slKillsPerMin = Number(st.uptimeSec || 0) > 0 ? (m.kills / (Number(st.uptimeSec) / 60)) : m.killsPerMin;
        const slKillsPerHour = slKillsPerMin > 0 ? Math.round(slKillsPerMin * 60) : 0;
        setText('kills', fmtCompact(m.kills));
        setHtml('killsHour', slKillsPerHour > 0 ? `<b>${fmtCompact(slKillsPerHour)}/h</b>` : '');
        setText('killsSub', `${String(m.killsPerMin || 0).replace('.', ',')}/min`);
        const killSeconds = Number(st.avgKillSec) || m.secPerKill;
        setText('killTime', killSeconds > 0 ? `${String(Number(killSeconds.toFixed(2))).replace('.', ',')}s` : '-');
        setText('activeTime', fmtSlUptime(st.uptimeSec));
        const slBalls = Number(st.ballsThrown || 0);
        const slSelectiveThrow = s.config?.caidosEnabled === false || (m.kills >= 5 && slBalls < m.kills * 0.85);
        const slBallHtml = slSelectiveThrow
            ? `<span class="sl-meta-item" title="Bolas lançadas na sessão">${IC('pokeball')}<b>${slBalls === 0 ? 'sem arremessar' : `${fmtNum(slBalls)} bolas`}</b></span>`
            : '';
        setHtml('metaStrip', slBallHtml);
        syncBuffViewButtons(host);
        const bbox = q('.sl-buffs');
        const bHtml = buffView === 'detalhe'
            ? buffManagerHtml(s.lives, { head: false })
            : flatBuffsHtml(acc, { mini: true });
        const bSig = `${buffView}|${bHtml}`;
        if (bbox.dataset.sig !== bSig) {
            bbox.dataset.sig = bSig;
            bbox.className = `sl-buffs ${buffView === 'detalhe' ? 'buff-manager' : 'pcard-buffs wv-sum-buffs'}`;
            bbox.innerHTML = bHtml || '<span class="hint-text">Sem dados das lives ainda.</span>';
        }
        const drops = (s.drops?.featured || []).filter((d) => d.qty > 0).slice(0, 3);
        const dropSig = drops.map((d) => `${d.key}:${d.qty}`).join(',') || '-';
        const dbox = q('.sl-drops');
        if (dbox.dataset.sig !== dropSig) {
            dbox.dataset.sig = dropSig;
            dbox.innerHTML = drops.length
                ? drops.map((d) => {
                    const tip = window.nexoDropInsight ? window.nexoDropInsight(d, s) : `${d.name}: ${d.qty} na sessão (${String(d.perHour).replace('.', ',')}/h)`;
                    return `<span class="sl-drop${d.rare ? ' rare' : ''}" title="${esc(tip)}">${IC(d.rare ? 'gift' : 'package')}<span>${escapeHtml(d.name)}</span><b>${fmtNum(d.qty)}</b></span>`;
                }).join('')
                : '<span class="hint-text">Nenhum drop ainda nesta sessão.</span>';
        }
        const evs = hiddenSections.includes('events') ? [] : recentEvents(acc, 12);
        const evSig = evs.map((e) => `${e.id}:${e.ts}`).join(',');
        const ul = q('.sl-events');
        const accColor = window.nexoIcons?.accountUiAccent?.(acc) || window.nexoIcons?.accountAccent?.(acc) || 'azul';
        if (ul.dataset.sig !== `${evSig}|${accColor}`) {
            ul.dataset.sig = `${evSig}|${accColor}`;
            ul.innerHTML = evs.length
                ? evs.map((e) => monitorEventHtml(acc, accColor, e)).join('')
                : `<li class="ev empty">${evFilter.length ? 'Nada desse tipo ainda nesta sessão.' : 'Escolha acima o que mostrar aqui.'}</li>`;
        }
    }

    // ===== S8: barra fina sobre o jogo embutido =====
    let hudPos = LS.get('nexo.hudPos', 'top');
    function renderHud(acc) {
        const body = $(`wv-body-${acc}`);
        if (!body) return;
        let hud = body.querySelector('.wv-hud');
        const show = isEmbedded(acc) && hudPos !== 'off' && !POPOUT;
        if (!show) {
            if (hud) hud.hidden = true;
            return;
        }
        if (!hud) {
            hud = document.createElement('div');
            hud.className = 'wv-hud';
            hud.innerHTML = `<span class="hud-grip" title="Arraste para mover a barra (duplo clique volta para cima)" aria-hidden="true"></span><span class="acc-dot"></span><img class="hud-sprite" alt="" hidden /><span class="hud-poke"><b></b><span class="hud-hp"><i></i></span></span>
              <span class="hud-hunt" data-h="hunt" title="Hunt ativa" hidden></span>
              <span class="hud-mode" data-h="mode" hidden></span>
              <span class="hud-stat" data-h="xp" title="XP por hora">${IC('zap')}<b></b><i>/h</i></span>
              <span class="hud-stat" data-h="gold" title="Lucro por hora">${IC('coins')}<b></b><i>/h</i></span>
              <span class="hud-stat" data-h="kills" title="Abates na sessão">${IC('swords')}<b></b></span>
              <span class="hud-stat shiny" data-h="shiny" title="Shinies capturados / vistos">${IC('sparkles')}<b></b></span>
              <button type="button" class="hud-inv" data-hud-act="restock" data-h="inv" title="Bolas / Poções (clique para repor)">${IC('package')}<b></b></button>
              <button type="button" class="hud-warn" data-hud-act="panel" data-h="warn" hidden aria-label="Avisos da conta">${IC('alert')}<b></b></button>
              <button type="button" class="hud-btn" data-hud-act="restock" title="Repor suprimentos agora" aria-label="Repor suprimentos agora">${IC('cart')}</button>
              <button type="button" class="hud-btn" data-hud-act="center" title="Ir ao Centro Pokémon" aria-label="Ir ao Centro Pokémon">${IC('hospital')}</button>
              <button type="button" class="hud-btn" data-hud-act="eco" title="Mover esta conta para o Modo Eco" aria-label="Mover esta conta para o Modo Eco">${IC('leaf')}</button>
              <button type="button" class="hud-btn" data-hud-act="panel" title="Ver o painel desta conta" aria-label="Ver o painel desta conta">${IC('panel')}</button>
              <button type="button" class="hud-btn" data-hud-act="hide" title="Esconder a barra (volta no menu ⋯)" aria-label="Esconder a barra sobre o jogo">${IC('eyeoff')}</button>`;
            hud.addEventListener('click', (ev) => {
                const btn = ev.target.closest('[data-hud-act]');
                if (!btn) return;
                const act = btn.dataset.hudAct;
                if (act === 'hide') setHudPos('off');
                else if (act === 'restock') void runGameAction('restock-now', {}, '', acc);
                else if (act === 'center') void runGameAction('go-center', {}, '', acc);
                else if (act === 'eco') void runAccountAction(acc, 'eco');
                else if (act === 'panel') {
                    selectAccount(acc);
                    if (viewMode === 'grid') setViewMode('split');
                    setSubtab('overview');
                }
            });
            hud.querySelector('.hud-grip').addEventListener('pointerdown', (ev) => startHudDrag(ev, hud, body));
            hud.querySelector('.hud-grip').addEventListener('dblclick', () => setHudPos('top'));
            body.append(hud);
        }
        hud.hidden = false;
        hud.classList.toggle('bottom', hudPos === 'bottom');
        placeFreeHud(hud, body);
        const s = snapshots[acc] || {};
        const st = s.stats || {};
        const m = normalizeMetrics(st);
        const poke = s.activePokemon;
        const warns = Array.isArray(s.modeWarnings) ? s.modeWarnings : [];
        const huntName = s.trainer?.huntName && s.trainer.huntName !== '-' ? s.trainer.huntName : '';
        const inTower = Boolean(s.trainer?.inTower || s.gameIntel?.tower?.inTower);
        const modeTag = inTower ? `Torre A${Number(s.gameIntel?.tower?.floor || 1)}` : (s.trainer?.noCentro ? 'Centro' : '');
        const invTotals = inventoryTotals(s);
        // Sem mudança nos números da barra, nada a reescrever (evita 4 contas x 8 escritas no DOM por tique).
        const hudSig = [
            statusOf(acc), poke?.speciesId, poke?.shiny, poke?.name, poke?.level, poke?.spriteDex, poke?.hpPercent, nickOf(acc),
            huntName, modeTag, invTotals.balls, invTotals.potions, warns.length, warns.map((w) => w.code).join(','),
            m.xpPerHour, m.netGoldPerHour, m.kills, m.shiniesCaptured, m.shiniesSeen,
        ].join('|');
        if (hud.__sig === hudSig) return;
        hud.__sig = hudSig;
        hud.querySelector('.acc-dot').className = `acc-dot ${statusOf(acc)}`;
        const img = hud.querySelector('.hud-sprite');
        setPokemonSpriteImg(img, poke?.speciesId, poke?.shiny, poke?.spriteDex, poke?.name);
        hud.querySelector('.hud-poke b').textContent = poke ? `${poke.name} ${poke.level}` : nickOf(acc);
        const huntEl = hud.querySelector('[data-h="hunt"]');
        if (huntEl) {
            huntEl.hidden = !huntName;
            huntEl.textContent = huntName;
            huntEl.title = huntName ? `Hunt ativa: ${huntName}` : '';
        }
        const modeEl = hud.querySelector('[data-h="mode"]');
        if (modeEl) {
            modeEl.hidden = !modeTag;
            modeEl.textContent = modeTag;
            modeEl.classList.toggle('tower', inTower);
            modeEl.classList.toggle('center', !inTower && Boolean(modeTag));
        }
        const invBtn = hud.querySelector('[data-h="inv"]');
        if (invBtn) {
            invBtn.querySelector('b').textContent = `${fmtCompact(invTotals.balls)}/${fmtCompact(invTotals.potions)}`;
            const empty = invTotals.balls === 0 || invTotals.potions === 0;
            invBtn.classList.toggle('empty', empty);
            invBtn.classList.toggle('low', !empty && (invTotals.balls < 25 || invTotals.potions < 15));
            invBtn.title = `Bolas: ${invTotals.balls} | Poções: ${invTotals.potions} | Revives: ${invTotals.revives} (clique para repor)`;
        }
        const warnBtn = hud.querySelector('[data-h="warn"]');
        if (warnBtn) {
            warnBtn.hidden = warns.length === 0;
            warnBtn.classList.toggle('danger', warns.some((w) => w.severity === 'danger'));
            warnBtn.querySelector('b').textContent = String(warns.length || '');
            warnBtn.title = warns.map((w) => w.title).filter(Boolean).join('\n') || 'Avisos da conta';
        }
        const hp = poke ? Number(poke.hpPercent || 0) : 0;
        const bar = hud.querySelector('.hud-hp i');
        bar.style.width = `${hp}%`;
        bar.className = hp > 50 ? 'ok' : hp > 20 ? 'mid' : 'low';
        hud.querySelector('[data-h="xp"] b').textContent = fmtCompact(m.xpPerHour);
        const g = hud.querySelector('[data-h="gold"]');
        g.querySelector('b').textContent = signed(m.netGoldPerHour);
        g.classList.toggle('neg', m.netGoldPerHour < 0);
        hud.querySelector('[data-h="kills"] b').textContent = fmtCompact(m.kills);
        hud.querySelector('[data-h="shiny"] b').textContent = `${m.shiniesCaptured}/${m.shiniesSeen}`;
    }
    let hudXY = LS.getObj('nexo.hudXY', { x: 0.5, y: 0 });
    function placeFreeHud(hud, body) {
        const free = hudPos === 'free';
        hud.classList.toggle('free', free);
        if (!free) { hud.style.left = ''; hud.style.top = ''; return; }
        const maxX = Math.max(0, body.clientWidth - hud.offsetWidth);
        const maxY = Math.max(0, body.clientHeight - hud.offsetHeight);
        hud.style.left = `${Math.round(Math.min(1, Math.max(0, Number(hudXY.x) || 0)) * maxX)}px`;
        hud.style.top = `${Math.round(Math.min(1, Math.max(0, Number(hudXY.y) || 0)) * maxY)}px`;
    }
    function startHudDrag(ev, hud, body) {
        if (ev.button !== 0) return;
        ev.preventDefault();
        const r0 = hud.getBoundingClientRect();
        const offX = ev.clientX - r0.left;
        const offY = ev.clientY - r0.top;
        if (hudPos !== 'free') {
            const b = body.getBoundingClientRect();
            const maxX = Math.max(1, b.width - r0.width);
            const maxY = Math.max(1, b.height - r0.height);
            hudXY = { x: (r0.left - b.left) / maxX, y: (r0.top - b.top) / maxY };
            hudPos = 'free';
            LS.set('nexo.hudPos', hudPos);
            syncMenuState();
            for (const acc of ACCOUNTS) renderHud(acc);
        }
        document.body.classList.add('hud-dragging');
        hud.classList.add('dragging');
        const move = (e) => {
            const b = body.getBoundingClientRect();
            const maxX = Math.max(1, b.width - hud.offsetWidth);
            const maxY = Math.max(1, b.height - hud.offsetHeight);
            const x = Math.min(maxX, Math.max(0, e.clientX - b.left - offX));
            const y = Math.min(maxY, Math.max(0, e.clientY - b.top - offY));
            hudXY = { x: x / maxX, y: y / maxY };
            hud.style.left = `${Math.round(x)}px`;
            hud.style.top = `${Math.round(y)}px`;
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            document.body.classList.remove('hud-dragging');
            hud.classList.remove('dragging');
            LS.set('nexo.hudXY', hudXY);
            for (const acc of ACCOUNTS) renderHud(acc);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }
    function setHudPos(pos) {
        hudPos = ['top', 'bottom', 'free', 'off'].includes(pos) ? pos : 'top';
        LS.set('nexo.hudPos', hudPos);
        syncMenuState();
        for (const acc of ACCOUNTS) renderHud(acc);
    }

    // ===== S10: avisos dentro da tela da conta, na grade =====
    function slotVisibleInGrid(acc) {
        if (viewMode !== 'grid') return false;
        if (Array.isArray(gridState?.hidden) && gridState.hidden.includes(acc)) return false;
        if (gridState?.max && gridState.max !== acc) return false;
        return Boolean($(`wv-slot-${acc}`));
    }
    function slotToast(acc, { kind, category, title, text, card, onClick, actionLabel }) {
        const slot = $(`wv-slot-${acc}`);
        if (!slot) return;
        let stack = slot.querySelector('.slot-toasts');
        if (!stack) {
            stack = document.createElement('div');
            stack.className = 'slot-toasts';
            stack.setAttribute('aria-live', 'polite');
            slot.append(stack);
        }
        while (stack.children.length >= 3) stack.firstElementChild.remove();
        const item = document.createElement('div');
        const meta = classifyLogEntry({ kind, text });
        const tone = category === 'live' || meta.cat === 'live' ? (kind === 'warn' ? 'warn' : 'live') : (kind || 'info');
        const accColor = window.nexoIcons?.accountIdentity?.(acc) || 'azul';
        item.className = `slot-toast ${tone}`;
        item.dataset.acc = String(acc);
        item.dataset.accColor = accColor;
        item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
        const sprite = card?.sprite ? `<img src="${esc(card.sprite)}" alt="" />` : IC(meta.icon || KIND_ICON[kind] || 'info');
        const body = card ? `${escapeHtml(card.name || '')}${card.level ? ` Nv ${card.level}` : ''}` : escapeHtml(meta.cleanText || text);
        const headLabel = meta.cat === 'live' ? `Conta ${acc} · Live` : String(title || `Conta ${acc}`).split(' · ')[0];
        const sale = card?.sold && text ? `<span class="toast-sale">${IC('coins')}<span>${escapeHtml(text)}</span></span>` : '';
        item.innerHTML = `${sprite}<span class="st-text"><b>${escapeHtml(headLabel)}</b><span>${body}</span>${sale}</span>${onClick && actionLabel ? `<button type="button" class="st-act">${escapeHtml(actionLabel)}</button>` : ''}`;
        const life = kind === 'shiny' ? 9000 : 6000;
        let killed = false;
        let autoTimer = null;
        const kill = () => {
            if (killed) return;
            killed = true;
            if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
            item.classList.add('out');
            setTimeout(() => item.remove(), 220);
        };
        item.addEventListener('click', () => {
            if (typeof onClick === 'function') { try { onClick(); } catch { /* ignore */ } }
            kill();
        });
        stack.append(item);
        autoTimer = setTimeout(kill, life);
    }

    // ===== registro de eventos (para "Enquanto você estava fora") =====
    const eventLog = [];
    let suppressToastsUntil = 0;

    // ===== S3: sino de notificações =====
    // Duas abas: "Precisa de você" (pendências que ainda valem agora: erro, pausa, voto...) e
    // "Notificações" (o que aconteceu: capturas, shiny, drops...). O número do sino é a soma das duas;
    // cada aba mostra a sua parte e cada conta mostra o seu na aba da conta.
    const DISMISS_KEY = 'nexo.bellDismissed';
    const BELL_OFF_KEY = 'nexo.bellOff';
    const BELL_FEED_KEY = 'nexo.bellFeed';
    const BELL_FEED_MAX = 150;
    let dismissed = LS.getObj(DISMISS_KEY);
    (function pruneDismissed() {
        const cut = Date.now() - 7 * 86_400_000;
        for (const [k, ts] of Object.entries(dismissed)) if (ts < cut) delete dismissed[k];
    })();
    // Pendências (aba "Precisa de você"): o prefixo da chave diz o tipo
    const BELL_NEED_KINDS = [
        ['mw', 'Avisos de modo e configuração'],
        ['session', 'Sessão precisa de reconexão'],
        ['farm', 'Avisos importantes do farm'],
        ['err', 'Conta com erro'],
        ['pause', 'Conta pausada'],
        ['chest', 'Caixinha +50 liberada'],
        ['vote', 'Voto diário liberado'],
        ['miss', 'Shiny que escapou'],
        ['upd', 'Atualização disponível'],
    ];
    let bellNeedOff = LS.get(BELL_OFF_KEY, []);
    if (!Array.isArray(bellNeedOff)) bellNeedOff = [];
    // Eventos (aba "Notificações"): mesmas chaves da tela de Sons (soundCfg.events[ev].bell)
    const BELL_EVENTS = {
        shinyMiss: { label: 'Shiny escapou', sev: 'shiny', icon: 'sparkles' },
        shinyCaught: { label: 'Shiny capturado', sev: 'shiny', icon: 'sparkles' },
        friendShiny: { label: 'Shiny de amigo', sev: 'shiny', icon: 'star' },
        capture: { label: 'Capturas', sev: 'info', icon: 'pokeball' },
        collectionCatch: { label: 'Coleção', sev: 'reward', icon: 'star' },
        rareDrop: { label: 'Drop raro', sev: 'reward', icon: 'gift' },
        error: { label: 'Erro na conta', sev: 'danger', icon: 'x' },
        chest: { label: 'Caixinha +50', sev: 'reward', icon: 'gift' },
        vote: { label: 'Voto diário', sev: 'reward', icon: 'thumbs' },
        routine: { label: 'Rotina do bot', sev: 'info', icon: 'info' },
        accWarn: { label: 'Aviso da conta', sev: 'warn', icon: 'alert' },
        liveInfo: { label: 'Lives', sev: 'info', icon: 'tv' },
        eventClosing: { label: 'Raid ou Showdown fechando', sev: 'warn', icon: 'alert' },
        depotCapDanger: { label: 'Capacidade crítica', sev: 'danger', icon: 'alert' },
        pityShiny: { label: 'Pity Shiny garantido', sev: 'shiny', icon: 'sparkles' },
        gymLost: { label: 'Ginásio perdido', sev: 'warn', icon: 'alert' },
    };
    // Estes chegam do processo principal (mesma fonte do som); os demais nascem dos avisos do Hub.
    const BELL_FROM_MAIN = new Set(['shinyMiss', 'shinyCaught', 'friendShiny', 'capture', 'collectionCatch', 'rareDrop', 'error', 'chest', 'vote', 'eventClosing', 'depotCapDanger', 'pityShiny', 'gymLost']);
    const BELL_DEFAULT_OFF = new Set(['routine', 'liveInfo']);
    let bellChan = {}; // evento -> true/false, vindo da configuração de sons
    const bellOn = (ev) => (typeof bellChan[ev] === 'boolean' ? bellChan[ev] : !BELL_DEFAULT_OFF.has(ev));

    let bellFeed = LS.get(BELL_FEED_KEY, []); // mais novo primeiro
    if (!Array.isArray(bellFeed)) bellFeed = [];
    bellFeed = bellFeed.filter((r) => r && BELL_EVENTS[r.event]).slice(0, BELL_FEED_MAX);
    let bellSeq = bellFeed.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    let bellTab = 'need';
    let bellAccFilter = 0; // 0 = todas as contas
    let bellCfgOpen = false;
    let saveFeedTimer = null;
    const FARM_ALERT_SECTIONS = ['connections', 'automation', 'overview', 'performance']; // overview = farm parado: abre a conta
    const pendingFarmAlert = (r) => !r.read && !bellNeedOff.includes('farm') && r.event === 'accWarn' && FARM_ALERT_SECTIONS.includes(r.section);
    const limitedBellFeed = (max) => {
        const pending = bellFeed.filter(pendingFarmAlert).slice(0, max);
        return [...pending, ...bellFeed.filter((r) => !pendingFarmAlert(r)).slice(0, max - pending.length)]
            .sort((a, b) => b.id - a.id);
    };
    function saveBellFeed() {
        if (saveFeedTimer) return;
        saveFeedTimer = setTimeout(() => {
            saveFeedTimer = null;
            LS.set(BELL_FEED_KEY, limitedBellFeed(60));
        }, 1000);
    }
    const bellFeedText = (r) => (r.event === 'capture' ? `+${r.count} captura${r.count > 1 ? 's' : ''}` : String(r.text || ''));
    function pushBell({ event, account, text = '', count = 1, ts = Date.now(), farmAlert }) {
        if (POPOUT || !BELL_EVENTS[event] || !bellOn(event)) return;
        const acc = ACCOUNTS.includes(Number(account)) ? Number(account) : 0;
        const n = Math.max(1, Math.floor(Number(count)) || 1);
        if (event === 'capture') {
            // capturas viram uma linha por conta: "+N capturas", sem encher a lista
            const i = bellFeed.findIndex((r) => r.event === 'capture' && r.acc === acc);
            if (i >= 0) {
                const row = bellFeed.splice(i, 1)[0];
                row.count = row.read ? n : row.count + n;
                row.read = false;
                row.ts = ts;
                bellFeed.unshift(row);
                saveBellFeed();
                return;
            }
        }
        const row = { id: ++bellSeq, ts, acc, event, text: String(text).slice(0, 300), count: n, read: false };
        if (acc && event === 'accWarn' && FARM_ALERT_SECTIONS.includes(farmAlert?.section)) {
            row.section = farmAlert.section;
            const repeated = bellFeed.findIndex((r) => pendingFarmAlert(r) && r.acc === acc && r.section === row.section && (row.section === 'overview' || r.text === row.text));
            if (repeated >= 0) bellFeed.splice(repeated, 1);
        }
        bellFeed.unshift(row);
        if (bellFeed.length > BELL_FEED_MAX) bellFeed = limitedBellFeed(BELL_FEED_MAX);
        saveBellFeed();
        return row;
    }
    function bellFromMain(d = {}) {
        const row = pushBell(d);
        renderBell();
        if (d.farmAlert && soundCfg?.events?.accWarn?.toast !== false) {
            const acc = Number(d.account);
            const openAccount = d.farmAlert.section === 'overview';
            showToast({
                kind: 'warn', account: acc, title: 'Aviso da conta', text: d.text,
                actionLabel: openAccount ? 'Ver conta' : 'Configurações', onClick: () => {
                    if (row && pendingFarmAlert(row)) dismissBell([`farm:${row.id}`]);
                    if (openAccount) goAccount(acc, 'overview');
                    else openSettings(d.farmAlert.section, acc);
                },
            });
        }
    }
    function bellFromToast(d = {}) {
        if (BELL_FROM_MAIN.has(d.event)) return; // o som e o aviso já vêm do processo principal
        pushBell(d);
        renderBell();
    }
    const unreadOf = (acc) => bellFeed.filter((r) => !r.read && !pendingFarmAlert(r) && (!acc || r.acc === acc)).length;
    function markBellRead(acc = 0) {
        let changed = false;
        for (const r of bellFeed) if (!r.read && !pendingFarmAlert(r) && (!acc || r.acc === acc)) { r.read = true; changed = true; }
        if (changed) saveBellFeed();
        return changed;
    }

    function collectAlerts() {
        const items = [];
        const now = Date.now();
        const sameFix = new Map(); // mesmo aviso com o mesmo ajuste em várias contas vira um item só
        for (const acc of ACCOUNTS) {
            const s = snapshots[acc];
            if (!s) continue;
            const who = `Conta ${acc} · ${nickOf(acc)}`;
            const reconnect = accountConnectionAction(s)?.reconnect;
            if (reconnect) {
                items.push({
                    key: `session:${acc}:${s.session?.exp || s.lastError || ''}`, sev: 'danger', icon: 'link', acc,
                    title: 'Sessão precisa de reconexão',
                    actions: [
                        ['Reconectar', () => { setPopover('bell', false); void runAccountAction(acc, 'login-pokeidle'); }],
                        ['Abrir conexões', () => openBellSettings('connections', acc)],
                    ],
                });
            }
            for (const w of s.modeWarnings || []) {
                if (reconnect && ['session-expired', 'session-unreadable'].includes(w.code)) continue;
                const key = `mw:${acc}:${w.code}`;
                if (dismissed[key]) continue;
                const sig = w.fixConfig ? JSON.stringify([w.code, w.title, w.fixConfig]) : '';
                const group = sameFix.get(sig);
                if (group) {
                    group.accs.push(acc);
                    group.keys.push(key);
                    if (w.severity === 'danger') group.sev = 'danger';
                    group.acc = 0;
                    group.title = `${w.title} · ${accountListLabel(group.accs)}`;
                    group.text = w.detail || '';
                    group.actions[0][0] = `Corrigir nas ${group.accs.length}`;
                    continue;
                }
                const accs = [acc];
                const item = {
                    key, keys: [key], accs, sev: w.severity === 'danger' ? 'danger' : 'warn', icon: 'alert', acc,
                    title: w.title, text: `${who}. ${w.detail || ''}`,
                    actions: w.fixConfig ? [['Corrigir', () => void applyModeFix(accs, w.fixConfig, w.fixLabel || w.title)]] : [['Ver conta', () => goAccount(acc, 'overview')]],
                };
                if (sig) sameFix.set(sig, item);
                items.push(item);
            }
            if (s.status === 'error' && !reconnect) {
                items.push({
                    key: `err:${acc}:${s.lastError || ''}`, sev: 'danger', icon: 'x', acc,
                    title: 'Conta com erro', text: `${who}. ${s.lastError || 'Veja o registro para detalhes.'}`,
                    actions: [['Iniciar de novo', () => void runGameAction('start', {}, '', acc)], ['Ver registro', () => goAccount(acc, 'activity')]],
                });
            }
            if (s.status === 'paused' && s.session && !reconnect) {
                items.push({
                    key: `pause:${acc}:${s.stats?.startedAt || ''}`, sev: 'warn', icon: 'pause', acc,
                    title: 'Conta pausada', text: `${who} não está farmando.`,
                    actions: [['Retomar', () => void runGameAction('start', {}, '', acc)], ['Ver conta', () => goAccount(acc, 'overview')]],
                });
            }
            if (s.config?.liveAutoClaimChest === false) {
                for (const [ch, stt] of Object.entries(s.lives?.twitch || {})) {
                    if (!stt?.manualChest) continue;
                    items.push({
                        key: `chest:${acc}:${ch}:${Math.floor(now / 3_600_000)}`, sev: 'reward', icon: 'gift', acc,
                        title: 'Caixinha +50 liberada', text: `${who} em ${ch}.`,
                        actions: [['Resgatar', () => void claimTwitchChest(ch, acc)]],
                    });
                }
            }
            if (s.vote?.available) {
                items.push({
                    key: `vote:${acc}:${new Date().toDateString()}`, sev: 'reward', icon: 'thumbs', acc,
                    title: 'Voto diário liberado', text: `${who} pode votar pelo jogo, no menu Vote & Ganhe.`,
                    actions: [['Ver conta', () => goAccount(acc, 'overview')]],
                });
            }
            for (const m of s.missedShinies || []) {
                if (now - Number(m.ts || 0) > 30 * 60_000) continue;
                items.push({
                    key: `miss:${acc}:${m.id}:${m.ts}`, sev: 'shiny', icon: 'sparkles', acc, ts: m.ts,
                    title: m.name ? `Shiny escapou: ${m.name}` : 'Shiny visto não capturado', text: `${who}${m.level ? `, Nv ${m.level}` : ''}${m.hunt ? `, hunt ${m.hunt}` : ''}${MISS_BALL_LABELS[m.ballId] ? `, escapou da ${MISS_BALL_LABELS[m.ballId]}` : ''}. ${relTime(m.ts)}.`,
                    actions: [['Ver registro', () => goAccount(acc, 'activity')]],
                });
            }
        }
        if (typeof currentUpdateState === 'object' && currentUpdateState?.hasUpdate) {
            items.push({
                key: `upd:${currentUpdateState.updateId || currentUpdateState.latestVersion}`, sev: 'info', icon: 'download', acc: 0,
                title: `Versão ${String(currentUpdateState.latestVersion || '').replace(/\.0$/, '')} disponível`, text: 'Contas e sessões ficam preservadas.',
                actions: [['Ver atualização', () => $('btnUpdateToggle')?.click()]],
            });
        }
        for (const row of bellFeed.filter(pendingFarmAlert)) {
            if (row.section === 'overview') {
                // Voltou a abater: a pendência se resolve sozinha.
                if (Number(snapshots[row.acc]?.stats?.lastKillAt || 0) > row.ts) { row.read = true; saveBellFeed(); continue; }
                items.push({
                    key: `farm:${row.id}`, sev: 'danger', icon: 'alert', acc: row.acc, title: 'Aviso importante do farm', text: row.text,
                    actions: [
                        ...(returnHuntSlug(row.acc) ? [['Voltar à hunt', () => returnToHunt(row.acc)]] : []),
                        ['Ver conta', () => goAccount(row.acc, 'overview')],
                    ],
                });
                continue;
            }
            items.push({
                key: `farm:${row.id}`, sev: 'danger', icon: 'alert', acc: row.acc, title: 'Aviso importante do farm', text: row.text,
                actions: [[{ connections: 'Abrir conexões', performance: 'Abrir desempenho' }[row.section] || 'Abrir automação', () => openBellSettings(row.section, row.acc)]],
            });
        }
        return items.filter((it) => !dismissed[it.key] && !bellNeedOff.includes(String(it.key).split(':')[0]))
            .sort((a, b) => Number(b.sev === 'danger') - Number(a.sev === 'danger'));
    }
    // Mesmo pedido do botão de trocar hunt, só com a conta parada fora dela (Torre, Boss e afins zeram farmIdle).
    function returnHuntSlug(acc) {
        const s = snapshots[acc];
        return ['center', 'noHunt'].includes(s?.farmIdle) && s.trainer?.canSwapHunt ? s.trainer.huntSlug || '' : '';
    }
    function returnToHunt(acc) {
        const slug = returnHuntSlug(acc);
        if (slug) void runGameAction('set-hunt', { slug }, 'Pedido de troca de hunt', acc);
        else goAccount(acc, 'overview');
    }
    function openBellSettings(section, acc) {
        setPopover('bell', false);
        openSettings(section, acc);
    }
    function goAccount(acc, tab) {
        selectAccount(acc);
        if (viewMode === 'panels-grid') setViewMode('split');
        if (tab) setSubtab(tab);
        setPopover('bell', false);
    }
    let bellItems = [];
    let lastBellSig = '';
    const bellAccPill = (acc) => {
        const color = window.nexoIcons?.accountIdentity?.(acc) || 'azul';
        const label = `Conta ${acc} · ${nickOf(acc)}`;
        return `<span class="acc-pill" data-acc="${acc}" data-acc-color="${esc(color)}" title="${esc(label)}"><i class="acc-pill-dot"></i><span>${escapeHtml(label)}</span></span>`;
    };
    function needHtml() {
        if (!bellItems.length) {
            const off = bellNeedOff.length ? ' Alguns tipos estão desligados na engrenagem.' : '';
            return `<li class="bell-empty">${IC('check')}<span>Tudo certo. Nada pede atenção agora.${off}</span></li>`;
        }
        return bellItems.map((it, idx) => {
            const hasAcc = ACCOUNTS.includes(Number(it.acc));
            const accColor = hasAcc ? (window.nexoIcons?.accountIdentity?.(it.acc) || 'azul') : '';
            const bodyTxt = hasAcc ? String(it.text || '').replace(/^Conta \d+ · [^.:]+(?:\.\s*|\s+)/, '') : String(it.text || '');
            const acts = (it.actions || []).map(([label], ai) => `<button type="button" class="btn sm" data-bell="${idx}" data-bell-act="${ai}">${escapeHtml(label)}</button>`).join('');
            return `<li class="bell-item ${it.sev}"${hasAcc ? ` data-acc="${it.acc}" data-acc-color="${esc(accColor)}"` : ''}>
                <span class="bell-ico">${IC(it.icon)}</span>
                <div class="bell-body">${hasAcc ? bellAccPill(it.acc) : ''}<b>${escapeHtml(it.title)}</b>${bodyTxt ? `<span>${escapeHtml(bodyTxt)}</span>` : ''}
                  ${acts ? `<div class="bell-acts">${acts}</div>` : ''}
                </div>
                <button type="button" class="bell-x" data-bell-dismiss="${idx}" title="Dispensar" aria-label="Dispensar aviso">${IC('x')}</button>
              </li>`;
        }).join('');
    }
    function feedRows() {
        return bellFeed.filter((r) => !bellAccFilter || r.acc === bellAccFilter);
    }
    function feedHtml() {
        const rows = feedRows();
        if (!rows.length) {
            return `<li class="bell-empty muted">${IC('bell')}<span>${bellFeed.length ? 'Nada dessa conta ainda.' : 'Nada novo. Capturas, shiny, drops e avisos aparecem aqui, conforme o que você deixar ligado na engrenagem.'}</span></li>`;
        }
        return rows.map((r) => {
            const meta = BELL_EVENTS[r.event];
            if (!meta) return '';
            const hasAcc = ACCOUNTS.includes(Number(r.acc));
            const accColor = hasAcc ? (window.nexoIcons?.accountIdentity?.(r.acc) || 'azul') : '';
            const body = bellFeedText(r);
            const times = r.event !== 'capture' && r.count > 1 ? `<i class="bell-times">×${r.count}</i>` : '';
            return `<li class="bell-item feed ${meta.sev}${r.read ? '' : ' unread'}" data-bell-row="${r.id}"${hasAcc ? ` data-acc="${r.acc}" data-acc-color="${esc(accColor)}"` : ''}>
                <span class="bell-ico">${IC(meta.icon)}</span>
                <div class="bell-body">${hasAcc ? bellAccPill(r.acc) : ''}<b>${escapeHtml(meta.label)}${times}<time>${escapeHtml(relTime(r.ts))}</time></b>${body ? `<span>${escapeHtml(body)}</span>` : ''}</div>
                <button type="button" class="bell-x" data-bell-rm="${r.id}" title="Remover da lista" aria-label="Remover notificação">${IC('x')}</button>
              </li>`;
        }).join('');
    }
    function accChipsHtml() {
        const chips = [[0, 'Todas', unreadOf(0)], ...ACCOUNTS.map((a) => [a, `Conta ${a}`, unreadOf(a)])];
        return chips.map(([a, label, n]) => `<button type="button" class="bell-chip${bellAccFilter === a ? ' active' : ''}" data-bell-acc="${a}" aria-pressed="${bellAccFilter === a}">${label}${n ? `<b>${n > 99 ? '99+' : n}</b>` : ''}</button>`).join('');
    }
    function cfgHtml(onlyNeed = false) {
        const need = BELL_NEED_KINDS.map(([k, label]) => `<label class="ch-chk"><input type="checkbox" data-bell-need="${k}"${bellNeedOff.includes(k) ? '' : ' checked'} /> ${escapeHtml(label)}</label>`).join('');
        const needMarkup = `<div class="bell-cfg-sec"><b>Precisa de você</b><span class="hint-text">Pendências que ficam no sino enquanto valem.</span><div class="bell-cfg-grid">${need}</div></div>`;
        if (onlyNeed) return needMarkup;
        const feed = Object.entries(BELL_EVENTS).map(([ev, m]) => `<label class="ch-chk"><input type="checkbox" data-bell-ev="${ev}"${bellOn(ev) ? ' checked' : ''} /> ${escapeHtml(m.label)}</label>`).join('');
        return needMarkup + `<div class="bell-cfg-sec"><b>Notificações</b><span class="hint-text">O que entra na lista do sino.</span><div class="bell-cfg-grid">${feed}</div></div>`;
    }
    function renderAccBadges() {
        for (const acc of ACCOUNTS) {
            const tab = document.querySelector(`.acc-tab[data-acc="${acc}"]`);
            if (!tab) continue;
            let badge = tab.querySelector('.acc-notif');
            const n = unreadOf(acc);
            if (!badge) {
                if (!n) continue;
                badge = document.createElement('span');
                badge.className = 'acc-notif';
                tab.append(badge);
            }
            const txt = n > 99 ? '99+' : String(n);
            if (badge.textContent !== txt) badge.textContent = txt;
            badge.classList.toggle('hidden', n === 0);
            badge.title = n ? `${n} notificaç${n > 1 ? 'ões novas' : 'ão nova'} (sino)` : '';
        }
    }
    function renderBell() {
        bellItems = collectAlerts();
        const need = bellItems.length;
        const unread = unreadOf(0);
        const total = need + unread;
        const badge = $('bellCount');
        const btn = $('btnBell');
        const list = $('bellList');
        if (!badge || !btn || !list) return;
        const badgeText = total > 9 ? '9+' : String(total);
        if (badge.textContent !== badgeText) badge.textContent = badgeText;
        badge.classList.toggle('hidden', total === 0);
        btn.classList.toggle('has-alerts', total > 0);
        btn.classList.toggle('danger', bellItems.some((i) => i.sev === 'danger'));
        const parts = [need ? `${need} pendência${need > 1 ? 's' : ''}` : '', unread ? `${unread} notificaç${unread > 1 ? 'ões novas' : 'ão nova'}` : ''].filter(Boolean);
        const summary = parts.length ? parts.join(' e ') : 'nada pendente';
        const ariaLabel = `Notificações: ${summary}`;
        const titleLabel = `Notificações (tecla B): ${summary}`;
        if (btn.getAttribute('aria-label') !== ariaLabel) btn.setAttribute('aria-label', ariaLabel);
        if (btn.title !== titleLabel) btn.title = titleLabel;
        renderAccBadges();

        const open = !$('bellPopover')?.classList.contains('hidden');
        if (!open) return; // fechado: só o número; a lista monta ao abrir
        $('bellTabNeedN').textContent = String(need);
        $('bellTabFeedN').textContent = String(unread);
        for (const t of document.querySelectorAll('[data-bell-tab]')) t.setAttribute('aria-selected', String(t.dataset.bellTab === bellTab && !bellCfgOpen));
        const feedTab = bellTab === 'feed';
        $('btnBellClear').textContent = feedTab ? 'Marcar lidas' : 'Dispensar tudo';
        $('btnBellClear').classList.toggle('hidden', bellCfgOpen);
        $('btnBellWipe').classList.toggle('hidden', !feedTab || bellCfgOpen || !bellFeed.length);
        $('btnBellCfg').setAttribute('aria-expanded', String(bellCfgOpen));
        $('bellCfg').classList.toggle('hidden', !bellCfgOpen);
        list.classList.toggle('hidden', bellCfgOpen);
        const chips = $('bellAccs');
        chips.classList.toggle('hidden', !feedTab || bellCfgOpen);
        if (bellCfgOpen) {
            const cfgMarkup = cfgHtml();
            const cfg = $('bellCfg');
            if (cfg.dataset.sig !== cfgMarkup) { cfg.dataset.sig = cfgMarkup; cfg.innerHTML = cfgMarkup; }
            return;
        }
        if (feedTab) {
            const chipHtml = accChipsHtml();
            if (chips.dataset.sig !== chipHtml) { chips.dataset.sig = chipHtml; chips.innerHTML = chipHtml; }
        }
        const html = feedTab ? feedHtml() : needHtml();
        const sig = `${bellTab}|${html}`;
        if (sig === lastBellSig) return;
        const top = list.scrollTop;
        list.innerHTML = html;
        list.scrollTop = top;
        lastBellSig = sig; // só depois de montar: se der erro, a próxima chamada tenta de novo
    }
    // Aviso juntado dispensa uma chave por conta: se outra conta passar a ter o aviso, ele volta
    const bellKeys = (item) => item?.keys || (item ? [item.key] : []);
    function dismissBell(keys) {
        const now = Date.now();
        for (const k of keys) {
            if (k.startsWith('farm:')) {
                const row = bellFeed.find((r) => r.id === Number(k.slice(5)));
                if (row) { row.read = true; saveBellFeed(); }
            } else dismissed[k] = now;
        }
        LS.set(DISMISS_KEY, dismissed);
        lastBellSig = '';
        renderBell();
    }
    function pickBellTab() {
        return bellItems.length > 0 || unreadOf(0) === 0 ? 'need' : 'feed';
    }
    function onBellClosed() {
        if (bellTab === 'feed' && markBellRead(bellAccFilter)) { lastBellSig = ''; renderBell(); }
    }
    function setBellChannel(event, value) {
        bellChan[event] = value;
        window.pokeHub?.setSoundConfig?.({ event, channel: 'bell', value })?.catch?.(() => {});
    }
    function initBellConfig() {
        const apply = (cfg) => {
            const next = {};
            for (const [ev, e] of Object.entries(cfg?.events || {})) if (typeof e?.bell === 'boolean') next[ev] = e.bell;
            bellChan = next;
            lastBellSig = '';
            renderBell();
        };
        window.pokeHub?.getSoundConfig?.()?.then(apply)?.catch?.(() => {});
        window.pokeHub?.onSoundConfigChanged?.(({ cfg } = {}) => { if (cfg) apply(cfg); });
        window.pokeHub?.onBellEvent?.(bellFromMain);
        // Avisos que chegaram com a janela liberada pelo Modo Eco
        window.pokeHub?.takeMissedBells?.().then((list) => { for (const e of list || []) bellFromMain(e); }).catch(() => {});
    }

    // ===== S17: registro legível (componente usado na aba e na coluna fixa) =====
    const KIND_ICON = {
        shiny: 'sparkles',
        'shiny-miss': 'alert',
        live: 'tv',
        reward: 'gift',
        error: 'x',
        warn: 'alert',
        ok: 'check',
        info: 'info',
        catch: 'pokeball',
        hunt: 'trend',
        shop: 'cart',
        prey: 'crosshair',
    };
    const LOG_FILTERS = [
        ['all', 'Tudo'],
        ['shiny', 'Shiny'],
        ['live', 'Lives'],
        ['reward', 'Drops & Marcos'],
        ['farm', 'Farm & Hunt'],
        ['automation', 'Automação'],
        ['pvp', 'PvP'],
        ['warn', 'Avisos'],
        ['error', 'Erros'],
    ];
    const LIVE_TEXT_RE = /^(?:Lives:|Twitch\b|Kick\b|Cookies Twitch)/i;
    const PVP_TEXT_RE = /^(?:PvP[:\s]|Fila de PvP\b|Monitor de PvP\b|Montar Time PvP\b|Forma(?:ção|cao) PvP\b)/i;
    const HUNT_TEXT_RE = /^\/hunt\b|^Troca (?:de hunt|para )|^(?:Pokédex|Pokedex|Top Catch \()|Centro Médico|Equipe curada/i;
    function classifyLogEntry(entry = {}) {
        const k = String(entry.kind || 'info');
        const txt = String(entry.text || '');
        if (PVP_TEXT_RE.test(txt)) {
            const isWarn = k === 'warn' || k === 'error';
            return {
                vKind: 'pvp',
                cats: isWarn ? ['pvp', k] : ['pvp'],
                tag: isWarn ? 'PvP AVISO' : 'PvP',
                icon: isWarn ? 'alert' : 'swords',
                cleanText: txt.replace(/^PvP:\s*/i, ''),
            };
        }
        if (k === 'shiny') {
            return { vKind: 'shiny', cats: ['shiny'], tag: 'SHINY', icon: 'sparkles', cleanText: txt };
        }
        if (k === 'shiny-miss') {
            return { vKind: 'shiny-miss', cats: ['shiny', 'warn'], tag: 'SHINY PERDIDO', icon: 'alert', cleanText: txt };
        }
        if (k === 'error') {
            const cats = LIVE_TEXT_RE.test(txt) ? ['error', 'live'] : ['error'];
            return { vKind: 'error', cats, tag: 'ERRO', icon: 'x', cleanText: txt };
        }
        if (k === 'warn') {
            const isLive = LIVE_TEXT_RE.test(txt) || /\b429\b/i.test(txt);
            const cleanText = isLive ? txt.replace(/^Lives:\s*/i, '') : txt;
            return { vKind: 'warn', cats: isLive ? ['warn', 'live'] : ['warn'], tag: isLive ? 'LIVE' : 'AVISO', icon: 'alert', cleanText };
        }
        if (k === 'live' || LIVE_TEXT_RE.test(txt)) {
            return {
                vKind: 'live',
                cats: ['live'],
                tag: 'LIVE',
                icon: 'tv',
                cleanText: txt.replace(/^Lives:\s*/i, ''),
            };
        }
        if (k === 'reward') {
            let tag = 'BÔNUS';
            let icon = 'gift';
            if (/^Drop:/i.test(txt)) tag = 'DROP';
            else if (/^Sniper/i.test(txt)) { tag = 'SNIPER'; icon = 'cart'; }
            else if (/top catch/i.test(txt)) tag = 'TOP CATCH';
            else if (/passe/i.test(txt)) tag = 'PASSE';
            else if (/diamante|voto/i.test(txt)) tag = 'VOTO';
            return { vKind: 'reward', cats: ['reward'], tag, icon, cleanText: txt };
        }
        if (/^(?:Treinador|Exp\. Share):/i.test(txt)) {
            return { vKind: 'hunt', cats: ['farm', 'automation'], tag: 'TREINO', icon: 'trend', cleanText: txt };
        }
        if (/^(?:Destino dos drops:|Poções · )/i.test(txt)) {
            return { vKind: k === 'shop' ? 'shop' : 'info', cats: ['farm', 'automation'], tag: 'AUTOMAÇÃO', icon: k === 'shop' ? 'cart' : 'info', cleanText: txt };
        }
        if (k === 'catch') {
            return { vKind: 'catch', cats: ['farm'], tag: 'CAPTURA', icon: 'pokeball', cleanText: txt.replace(/^(?:Capturado|Caught):\s*/i, '') };
        }
        if (k === 'shop') {
            return { vKind: 'shop', cats: ['farm'], tag: 'LOJA', icon: 'cart', cleanText: txt };
        }
        if (k === 'prey') {
            return { vKind: 'prey', cats: ['farm'], tag: 'PREY', icon: 'crosshair', cleanText: txt };
        }
        if (HUNT_TEXT_RE.test(txt)) {
            return { vKind: 'hunt', cats: ['farm'], tag: 'HUNT', icon: 'trend', cleanText: txt };
        }
        return { vKind: k === 'ok' ? 'ok' : 'info', cats: ['farm'], tag: 'SISTEMA', icon: k === 'ok' ? 'check' : 'info', cleanText: txt };
    }
    const logViews = new Map();
    function mountLogView(host, key, defaults = {}) {
        if (!host) return null;
        if (logViews.has(key)) return logViews.get(key);
        const state = { filters: [], query: '', scope: 'acc', ...defaults, ...LS.getObj(`nexo.log.${key}`) };
        // Versões antigas guardavam um filtro só.
        if (state.filter) state.filters = [state.filter];
        delete state.filter;
        state.filters = LOG_FILTERS.map(([f]) => f).filter((f) => f !== 'all' && [].concat(state.filters).includes(f));
        host.innerHTML = `
          <div class="log-tools">
            <div class="log-chips" role="group" aria-label="Filtrar registro" title="Dá para marcar mais de um">${LOG_FILTERS.map(([f, label]) => `<button type="button" class="log-chip" data-f="${f}">${label}</button>`).join('')}</div>
            <label class="log-search">${IC('search')}<input type="search" placeholder="Buscar no registro" aria-label="Buscar no registro" spellcheck="false" /></label>
            <button type="button" class="log-scope" title="Alternar entre a conta escolhida e as 4 contas"></button>
          </div>
          <ol class="log-list" aria-live="off"></ol>`;
        const view = { host, key, state, sig: '' };
        const save = () => LS.set(`nexo.log.${key}`, { filters: state.filters, scope: state.scope });
        host.querySelector('.log-chips').addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-f]');
            if (!b) return;
            // "Tudo" limpa; os outros ligam e desligam, e a lista mostra o que casa com qualquer um dos marcados.
            const f = b.dataset.f;
            if (f === 'all') state.filters = [];
            else state.filters = state.filters.includes(f) ? state.filters.filter((x) => x !== f) : [...state.filters, f];
            save();
            renderLogView(view, true);
        });
        const input = host.querySelector('input[type="search"]');
        input.value = state.query;
        input.addEventListener('input', () => { state.query = input.value; renderLogView(view, true); });
        host.querySelector('.log-scope').addEventListener('click', () => {
            state.scope = state.scope === 'all' ? 'acc' : 'all';
            save();
            renderLogView(view, true);
        });
        logViews.set(key, view);
        return view;
    }
    function gatherLogs(scope) {
        const accs = scope === 'all' ? ACCOUNTS : [activeAccount];
        const out = [];
        for (const acc of accs) {
            for (const l of snapshots[acc]?.logs || []) out.push({ ...l, acc });
        }
        if (accs.length > 1) out.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        return out;
    }
    // Visão "4 contas": o mesmo aviso chegando de várias contas em até 2 min vira uma linha só,
    // com o selo de cada conta. O nick e a hunt saem do texto para a comparação.
    const CROSS_ACC_WINDOW_MS = 120_000;
    const reEsc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    function crossTextOf(r) {
        let t = String(r.meta.cleanText || '');
        const nick = nickOf(r.acc);
        if (nick) {
            const n = reEsc(nick);
            t = t.replace(new RegExp(`\\s+como\\s+${n}(?!\\w)`, 'g'), '').replace(new RegExp(`${n}(?!\\w)`, 'g'), '');
        }
        return t.replace(/\s*·\s*hunt\s+[^.·]+/g, '').replace(/\s{2,}/g, ' ').trim();
    }
    function groupAcrossAccounts(rows) {
        const out = [];
        const open = new Map();
        for (const r of rows) {
            if (r.operationId) {
                out.push(r);
                continue;
            }
            const crossText = crossTextOf(r);
            const key = `${r.meta.vKind}|${crossText}`;
            const g = open.get(key);
            if (g && (r.firstTs || r.ts) - g.ts <= CROSS_ACC_WINDOW_MS) {
                if (!g.accs.includes(r.acc)) g.accs.push(r.acc);
                g.parts.push(r);
                g.count = Math.max(g.count, r.count);
                g.ts = Math.max(g.ts, r.ts);
                continue;
            }
            const ng = { ...r, crossText, accs: [r.acc], parts: [r] };
            open.set(key, ng);
            out.push(ng);
        }
        for (const g of out) g.accs?.sort((a, b) => a - b);
        return out.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    }
    function renderLogView(view, force = false) {
        if (!view) return;
        const { state, host } = view;
        const ni = window.nexoIcons;
        const accSig = ACCOUNTS.map((a) => ni?.accountIdentity?.(a) || 'azul').join(',');
        const all = gatherLogs(state.scope);
        const last = all[all.length - 1];
        const sig = `${activeAccount}|${state.scope}|${state.filters.join('+')}|${state.query}|${accSig}|${all.length}|${last?.id}|${last?.repeat || 1}|${last?.acc}|${Math.floor(Date.now() / 20_000)}`;
        if (!force && sig === view.sig) return;
        view.sig = sig;
        host.querySelectorAll('.log-chip').forEach((b) => {
            const on = b.dataset.f === 'all' ? !state.filters.length : state.filters.includes(b.dataset.f);
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
        });
        const scopeBtn = host.querySelector('.log-scope');
        scopeBtn.innerHTML = state.scope === 'all' ? `${IC('columns')}4 contas` : `${IC('user')}Conta ${activeAccount}`;
        const q = state.query.trim().toLowerCase();
        const rows = [];
        const operations = new Map();
        // agrupa linhas iguais em sequência (×N)
        for (const l of all) {
            const meta = classifyLogEntry(l);
            if (state.filters.length && !meta.cats.some((cat) => state.filters.includes(cat))) continue;
            if (q && !String(meta.cleanText || '').toLowerCase().includes(q) && !meta.tag.toLowerCase().includes(q)) continue;
            const prev = rows[rows.length - 1];
            const reps = Math.max(1, Number(l.repeat) || 1); // o controlador já junta repetições seguidas
            const lastTs = Number(l.lastTs) || l.ts;
            if (l.operationId) {
                const key = `${l.acc}/${l.operationId}`;
                const row = operations.get(key);
                if (row) {
                    row.steps.push({ text: row.meta.cleanText, ts: row.ts });
                    Object.assign(row, { meta, ts: lastTs });
                } else {
                    const first = { ...l, ts: lastTs, meta, count: reps, firstTs: l.ts, steps: [], key };
                    operations.set(key, first);
                    rows.push(first);
                }
                continue;
            }
            if (prev && !prev.operationId && prev.acc === l.acc && prev.meta.vKind === meta.vKind && prev.meta.cleanText === meta.cleanText) {
                prev.count += reps;
                prev.ts = lastTs;
                continue;
            }
            rows.push({ ...l, ts: lastTs, meta, count: reps, firstTs: l.ts });
        }
        const shown = (state.scope === 'all' ? groupAcrossAccounts(rows) : rows.sort((a,b) => a.ts - b.ts))
            .slice(host.id === 'logViewDock' ? -14 : -300).reverse();
        const list = host.querySelector('.log-list');
        const expanded = new Set([...list.querySelectorAll('details[open]')].map(el => el.dataset.operation));
        const english = document.documentElement.lang?.startsWith('en');
        const hl = (t) => {
            const raw = String(t ?? '');
            if (!q) return evTextHtml(raw, true);
            const i = raw.toLowerCase().indexOf(q);
            if (i < 0) return escapeHtml(raw);
            return `${escapeHtml(raw.slice(0, i))}<mark>${escapeHtml(raw.slice(i, i + q.length))}</mark>${escapeHtml(raw.slice(i + q.length))}`;
        };
        list.innerHTML = shown.length
            ? shown.map((r) => {
                const m = r.meta;
                const accColor = ni?.accountIdentity?.(r.acc) || 'azul';
                const accs = r.accs || [r.acc];
                const multi = accs.length > 1;
                const badge = (a) => {
                    const c = ni?.accountIdentity?.(a) || 'azul';
                    return `<span class="log-acc" data-acc="${a}" data-acc-color="${esc(c)}" title="${esc(`Conta ${a} · ${nickOf(a)}`)}">${a}</span>`;
                };
                const partsTip = multi ? r.parts.map((p) => `Conta ${p.acc}: ${p.meta.cleanText}`).join('\n') : '';
                const scope = accs.length === ACCOUNTS.length
                    ? `<span class="log-acc log-all">${english ? 'All accounts' : 'Todas as contas'}</span>`
                    : `<span class="log-accs">${accs.map(badge).join('')}</span>`;
                const details = r.steps?.length ? `<details data-operation="${esc(r.key)}"${expanded.has(r.key) ? ' open' : ''}><summary>${english ? 'View steps' : 'Ver etapas'} (${r.steps.length})</summary>${r.steps.map(s => `<div><time>${clockOf(s.ts)}</time> · ${hl(s.text)}</div>`).join('')}</details>` : '';
                return `<li class="log-row ${esc(m.vKind)}${multi ? ' multi' : ''}" data-acc="${r.acc}"${multi ? '' : ` data-acc-color="${esc(accColor)}"`}>
                <span class="log-ico" role="img" aria-label="${escapeHtml(m.tag)}">${IC(m.icon)}</span>
                ${state.scope === 'all' ? scope : ''}
                <span class="log-text"${multi ? ` title="${esc(partsTip)}"` : ''}>${hl(multi ? r.crossText : m.cleanText)}${r.count > 1 ? `<span class="log-count" title="Repetiu ${r.count} vezes">×${r.count}</span>` : ''}</span>
                <time class="log-time" title="${clockOf(r.ts)}${r.count > 1 ? ` (primeira às ${clockOf(r.firstTs)})` : ''}">${relTime(r.ts)}</time>${details}
              </li>`;
            }).join('')
            : `<li class="log-empty">${q || state.filters.length ? 'Nada com esse filtro.' : 'Sem eventos ainda.'}</li>`;
    }

    // contador de novidades na aba Atividade
    let activitySeenTs = Date.now();
    function renderActivityBadge() {
        const badge = $('activityBadge');
        if (!badge) return;
        const visible = !$('tab-activity')?.classList.contains('hidden') || activityPinned;
        if (visible) activitySeenTs = Date.now();
        let n = 0;
        for (const acc of ACCOUNTS) {
            for (const l of snapshots[acc]?.logs || []) {
                if (l.ts <= activitySeenTs) continue;
                if (l.kind === 'shiny' || l.kind === 'shiny-miss' || l.kind === 'error' || l.kind === 'reward') {
                    n++;
                } else if (l.kind === 'live' && /resgatad|resgatou|ba[uú] \+50/i.test(l.text || '')) {
                    n++;
                }
            }
        }
        badge.textContent = n > 9 ? '9+' : String(n);
        badge.classList.toggle('hidden', n === 0);
    }

    // ===== S11: Atividade fixa numa coluna ao lado =====
    let activityPinned = Boolean(LS.get('nexo.activityPinned', false));
    let dockWidth = Number(LS.get('nexo.activityDockW', 340)) || 340;
    let dockShiniesCollapsed = Boolean(LS.get('nexo.dockShiniesCollapsed', false));
    let dockLogHidden = Boolean(LS.get('nexo.dockLogHidden', false));
    let dockShiniesTop = Boolean(LS.get('nexo.dockShiniesTop', false));
    let dockShiniesH = Number(LS.get('nexo.dockShiniesH', 0)) || 0;
    function applyDockShiniesLayout(dock) {
        if (!dock) return;
        dock.classList.toggle('shiny-top', dockShiniesTop);
        if (dockShiniesH > 0) dock.style.setProperty('--dock-shiny-h', `${dockShiniesH}px`);
        else dock.style.removeProperty('--dock-shiny-h');
        const btn = dock.querySelector('[data-dock-act="move-shinies"]');
        if (btn) {
            btn.title = dockShiniesTop ? 'Mover os shinies para baixo' : 'Mover os shinies para cima';
            btn.setAttribute('aria-label', btn.title);
        }
    }
    function wireDockShinyResize(dock) {
        const grip = dock.querySelector('.dock-shiny-resize');
        const feed = dock.querySelector('#dockShinyFeed');
        if (!grip || !feed) return;
        grip.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            try { grip.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
            const startY = ev.clientY;
            const startH = feed.getBoundingClientRect().height;
            const sign = dockShiniesTop ? 1 : -1;
            const move = (e) => {
                dockShiniesH = Math.round(Math.min(640, Math.max(80, startH + sign * (e.clientY - startY))));
                dock.style.setProperty('--dock-shiny-h', `${dockShiniesH}px`);
            };
            const up = () => {
                grip.removeEventListener('pointermove', move);
                grip.removeEventListener('pointerup', up);
                grip.removeEventListener('pointercancel', up);
                LS.set('nexo.dockShiniesH', dockShiniesH);
            };
            grip.addEventListener('pointermove', move);
            grip.addEventListener('pointerup', up);
            grip.addEventListener('pointercancel', up);
        });
        grip.addEventListener('dblclick', () => {
            dockShiniesH = 0;
            LS.set('nexo.dockShiniesH', 0);
            applyDockShiniesLayout(dock);
        });
    }
    /** Só os shinies na coluna: a lista de atividades some e eles ocupam o espaço todo. */
    function applyDockLogState(dock) {
        dock.classList.toggle('log-hidden', dockLogHidden);
        const btn = dock.querySelector('[data-dock-act="toggle-log"]');
        btn.textContent = dockLogHidden ? 'Ver tudo' : 'Só shinies';
        btn.title = dockLogHidden ? 'Voltar a mostrar a lista de atividades' : 'Ocultar a lista de atividades e ver só os shinies recentes';
        btn.setAttribute('aria-pressed', String(dockLogHidden));
        applyDockShiniesState(dock);
    }
    function applyDockShiniesState(dock) {
        const collapsed = dockShiniesCollapsed && !dockLogHidden;
        const sec = dock?.querySelector('#dockShinySec');
        const btn = dock?.querySelector('[data-dock-act="toggle-shinies"]');
        if (!sec) return;
        sec.classList.toggle('is-collapsed', collapsed);
        if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
    }
    function ensureActivityDock() {
        const ws = $('workspace');
        let dock = $('activityDock');
        if (!activityPinned || POPOUT) {
            dock?.remove();
            ws?.classList.remove('has-activity-dock');
            return null;
        }
        if (!dock) {
            dock = document.createElement('aside');
            dock.className = 'activity-dock';
            dock.id = 'activityDock';
            dock.setAttribute('aria-label', 'Atividade fixa');
            dock.innerHTML = `<div class="dock-gutter" title="Arraste para mudar a largura"></div>
              <header class="dock-head"><span>${IC('activity')}Atividade</span>
                <button type="button" class="btn sm" data-dock-act="toggle-log"></button>
                <button type="button" class="btn sm" data-dock-act="popout" title="Abrir o histórico em outra janela">Histórico ${IC('external')}</button>
                <button type="button" class="icon-btn" data-dock-act="close" title="Desafixar (tecla A)" aria-label="Desafixar a Atividade">${IC('x')}</button></header>
              <div class="log-view" id="logViewDock"></div>
              <section class="dock-shiny-sec" id="dockShinySec" aria-label="Últimos shinies do servidor">
                <div class="dock-shiny-resize" title="Arraste para mudar a altura (duplo clique restaura)"></div>
                <div class="dock-shiny-head">
                  <span>${IC('sparkles')}Últimos shinies do servidor</span>
                  <button type="button" class="icon-btn dock-shiny-move" data-dock-act="move-shinies" title="Mover os shinies para cima" aria-label="Mover os shinies para cima">${IC('chevron')}</button>
                  <button type="button" class="icon-btn dock-shiny-toggle" data-dock-act="toggle-shinies" aria-expanded="true" title="Recolher ou expandir shinies do servidor" aria-label="Recolher ou expandir shinies do servidor">${IC('chevron')}</button>
                </div>
                <ul id="dockShinyFeed" class="shiny-feed"></ul>
              </section>`;
            ws.append(dock);
            dock.querySelector('.dock-head').addEventListener('click', (ev) => {
                const b = ev.target.closest('[data-dock-act]');
                if (!b) return;
                if (b.dataset.dockAct === 'close') setActivityPinned(false);
                if (b.dataset.dockAct === 'toggle-log') {
                    dockLogHidden = !dockLogHidden;
                    LS.set('nexo.dockLogHidden', dockLogHidden);
                    applyDockLogState(dock);
                }
                if (b.dataset.dockAct === 'popout') void window.pokeHub.popout?.('activity', activeAccount);
            });
            dock.querySelector('.dock-shiny-head')?.addEventListener('click', (ev) => {
                if (ev.target.closest('[data-dock-act="move-shinies"]')) {
                    dockShiniesTop = !dockShiniesTop;
                    LS.set('nexo.dockShiniesTop', dockShiniesTop);
                    applyDockShiniesLayout(dock);
                    return;
                }
                if (dockLogHidden) return; // sozinhos na coluna, não há o que recolher
                dockShiniesCollapsed = !dockShiniesCollapsed;
                LS.set('nexo.dockShiniesCollapsed', dockShiniesCollapsed);
                applyDockShiniesState(dock);
            });
            applyDockLogState(dock);
            applyDockShiniesLayout(dock);
            wireDockShinyResize(dock);
            wireDockGutter(dock);
            logViews.delete('dock');
            mountLogView($('logViewDock'), 'dock', { scope: 'all' });
            window.__nexoSyncDockShinyFeed?.();
        }
        ws.classList.add('has-activity-dock');
        dock.style.width = `${dockWidth}px`;
        document.body.style.setProperty('--dock-w', `${dockWidth}px`);
        return dock;
    }
    function wireDockGutter(dock) {
        const g = dock.querySelector('.dock-gutter');
        g.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            try { g.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
            const startX = ev.clientX;
            const startW = dock.getBoundingClientRect().width;
            document.body.classList.add('is-resizing');
            const move = (e) => {
                dockWidth = Math.round(Math.min(640, Math.max(260, startW - (e.clientX - startX))));
                dock.style.width = `${dockWidth}px`;
                document.body.style.setProperty('--dock-w', `${dockWidth}px`);
            };
            const up = () => {
                g.removeEventListener('pointermove', move);
                g.removeEventListener('pointerup', up);
                g.removeEventListener('pointercancel', up);
                document.body.classList.remove('is-resizing');
                LS.set('nexo.activityDockW', dockWidth);
                if (viewMode === 'grid') applyGridLayout();
            };
            g.addEventListener('pointermove', move);
            g.addEventListener('pointerup', up);
            g.addEventListener('pointercancel', up);
        });
    }
    function setActivityPinned(on) {
        activityPinned = Boolean(on);
        LS.set('nexo.activityPinned', activityPinned);
        ensureActivityDock();
        syncMenuState();
        renderLogView(logViews.get('dock'), true);
        if (viewMode === 'grid') applyGridLayout();
    }

    // ===== S12: colunas livres no modo Só Painel e layouts com nome =====
    const PANELS = ['overview', 'automation', 'connections', 'lives', 'activity'];
    const PANEL_LABEL = { overview: 'Visão geral', automation: 'Automação', connections: 'Conexões', lives: 'Lives', activity: 'Atividade' };
    let dockCols = LS.get('nexo.dockCols', ['overview', 'automation', 'activity']);
    let dockWeights = LS.get('nexo.dockWeights', [1, 1, 1]);
    let focusCol = 0;
    const sanitizeCols = () => {
        const seen = new Set();
        dockCols = (Array.isArray(dockCols) ? dockCols : []).filter((p) => PANELS.includes(p) && !seen.has(p) && seen.add(p)).slice(0, 3);
        if (!dockCols.length) dockCols = ['overview'];
        if (!Array.isArray(dockWeights)) dockWeights = [];
        dockWeights = dockCols.map((_, i) => Math.max(0.3, Number(dockWeights[i]) || 1));
    };
    sanitizeCols();
    const dockActive = () => viewMode === 'panel-only' && !POPOUT;
    function saveDock() {
        LS.set('nexo.dockCols', dockCols);
        LS.set('nexo.dockWeights', dockWeights);
    }
    function panelEl(p) { return $(`tab-${p}`); }
    function buildDock() {
        if ($('automationSettings')?.open) return;
        const pane = document.querySelector('.control-pane');
        const scroll = pane?.querySelector('.pane-scroll');
        if (!scroll) return;
        applyPaneWidth();
        let holder = scroll.querySelector('.dock-cols');
        if (!dockActive()) {
            pane.removeAttribute('data-dock-multi');
            if (holder) {
                restoreDockCards();
                for (const p of PANELS) scroll.append(panelEl(p));
                holder.remove();
                pane.classList.remove('docked');
                const active = dockCols[focusCol] || document.querySelector('.subtab.active')?.dataset.subtab || 'overview';
                document.querySelectorAll('.tab-panel').forEach((el) => el.classList.toggle('hidden', el.id !== `tab-${active}`));
                document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === active));
            }
            updateCardMoves();
            renderDockTools();
            return;
        }
        pane.classList.add('docked');
        if (dockCols.length > 1) pane.setAttribute('data-dock-multi', '1');
        else pane.removeAttribute('data-dock-multi');
        if (!holder) {
            holder = document.createElement('div');
            holder.className = 'dock-cols';
            scroll.prepend(holder);
        }
        const sig = dockCols.join(',');
        if (holder.dataset.sig !== sig) {
            restoreDockCards();
            holder.dataset.sig = sig;
            for (const p of PANELS) scroll.append(panelEl(p)); // devolve todos antes de remontar
            holder.replaceChildren();
            dockCols.forEach((p, i) => {
                if (i > 0) {
                    const gut = document.createElement('div');
                    gut.className = 'dock-col-gutter';
                    gut.title = 'Arraste para mudar a largura · duplo clique iguala';
                    wireColGutter(gut, i);
                    holder.append(gut);
                }
                const col = document.createElement('section');
                col.className = 'dock-col';
                col.dataset.col = String(i);
                col.dataset.panel = p;
                col.innerHTML = `<header class="dock-col-head">
                    <select aria-label="Painel da coluna ${i + 1}">${PANELS.map((x) => `<option value="${x}"${x === p ? ' selected' : ''}>${PANEL_LABEL[x]}</option>`).join('')}</select>
                    <button type="button" class="icon-btn" data-col-act="popout" title="Soltar numa janela" aria-label="Soltar este painel numa janela">${IC('external')}</button>
                    ${dockCols.length > 1 ? `<button type="button" class="icon-btn" data-col-act="close" title="Fechar coluna" aria-label="Fechar esta coluna">${IC('x')}</button>` : ''}
                  </header><div class="dock-col-body"></div>`;
                col.querySelector('.dock-col-body').append(panelEl(p));
                col.querySelector('select').addEventListener('change', (ev) => setColPanel(i, ev.target.value));
                col.addEventListener('pointerdown', () => { focusCol = i; markFocusCol(); }, true);
                col.addEventListener('click', (ev) => {
                    const b = ev.target.closest('[data-col-act]');
                    if (!b) return;
                    if (b.dataset.colAct === 'close') removeCol(i);
                    if (b.dataset.colAct === 'popout') void window.pokeHub.popout?.(dockCols[i], activeAccount);
                });
                col.addEventListener('dragover', (ev) => { if (dragPanel) { ev.preventDefault(); col.classList.add('drop-hint'); } });
                col.addEventListener('dragleave', () => col.classList.remove('drop-hint'));
                col.addEventListener('drop', (ev) => {
                    ev.preventDefault();
                    col.classList.remove('drop-hint');
                    if (dragPanel) setColPanel(i, dragPanel);
                });
                holder.append(col);
            });
            requestAnimationFrame(() => renderActiveAccountPanel());
        }
        holder.querySelectorAll('.dock-col').forEach((col, i) => { col.style.flexGrow = String(dockWeights[i] || 1); });
        for (const p of PANELS) panelEl(p).classList.toggle('hidden', !dockCols.includes(p));
        document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', dockCols.includes(b.dataset.subtab)));
        applyDockCards();
        updateCardMoves();
        markFocusCol();
        renderDockTools();
    }
    function markFocusCol() {
        document.querySelectorAll('.dock-col').forEach((c, i) => c.classList.toggle('focused', i === focusCol && dockCols.length > 1));
    }
    function wireColGutter(gut, idx) {
        gut.addEventListener('dblclick', () => { dockWeights = dockCols.map(() => 1); saveDock(); buildDock(); });
        gut.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            try { gut.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
            const cols = [...gut.parentElement.querySelectorAll('.dock-col')];
            const a = cols[idx - 1];
            const b = cols[idx];
            if (!a || !b) return;
            const wa = a.getBoundingClientRect().width;
            const wb = b.getBoundingClientRect().width;
            if (wa <= 0 || wb <= 0) return;
            const ga = dockWeights[idx - 1];
            const gb = dockWeights[idx];
            const startX = ev.clientX;
            document.body.classList.add('is-resizing');
            const move = (e) => {
                const dx = Math.max(-wa + 180, Math.min(wb - 180, e.clientX - startX));
                dockWeights[idx - 1] = Math.max(0.3, ga * ((wa + dx) / wa));
                dockWeights[idx] = Math.max(0.3, gb * ((wb - dx) / wb));
                a.style.flexGrow = String(dockWeights[idx - 1]);
                b.style.flexGrow = String(dockWeights[idx]);
            };
            const up = () => {
                gut.removeEventListener('pointermove', move);
                gut.removeEventListener('pointerup', up);
                gut.removeEventListener('pointercancel', up);
                document.body.classList.remove('is-resizing');
                saveDock();
            };
            gut.addEventListener('pointermove', move);
            gut.addEventListener('pointerup', up);
            gut.addEventListener('pointercancel', up);
        });
    }
    function setColPanel(i, p) {
        if (!PANELS.includes(p)) return;
        const existing = dockCols.indexOf(p);
        if (existing === i) return;
        if (existing >= 0) dockCols[existing] = dockCols[i]; // troca de lugar
        dockCols[i] = p;
        focusCol = i;
        saveDock();
        buildDock();
        if (p === 'lives') setTimeout(requestLivesRefresh, 0);
    }
    function addCol() {
        if (dockCols.length >= 3) return;
        const next = PANELS.find((p) => !dockCols.includes(p));
        if (!next) return;
        dockCols.push(next);
        dockWeights.push(1);
        focusCol = dockCols.length - 1;
        saveDock();
        buildDock();
    }
    function removeCol(i) {
        if (dockCols.length <= 1) return;
        dockCols.splice(i, 1);
        dockWeights.splice(i, 1);
        focusCol = 0;
        saveDock();
        buildDock();
    }
    let dragPanel = '';
    function renderDockTools() {
        const tools = document.querySelector('.subtab-tools');
        if (!tools) return;
        let add = $('btnAddCol');
        if (!add) {
            add = document.createElement('button');
            add.type = 'button';
            add.className = 'icon-btn';
            add.id = 'btnAddCol';
            add.title = 'Adicionar coluna (até 3). Arraste uma aba para uma coluna para trocar o painel.';
            add.setAttribute('aria-label', 'Adicionar coluna');
            add.innerHTML = IC('columns');
            add.addEventListener('click', addCol);
            tools.prepend(add);
        }
        add.hidden = !dockActive();
        add.disabled = dockCols.length >= 3;
    }

    const LAYOUTS_KEY = 'nexo.layouts';
    function currentLayout() {
        return {
            viewMode,
            grid: { layout: gridState.layout, order: [...(gridState.order || [])], hidden: [...(gridState.hidden || [])], max: gridState.max || 0, splitX: gridState.splitX, splitY: gridState.splitY },
            dockCols: [...dockCols], dockWeights: [...dockWeights],
            activityPinned, dockWidth, hudPos,
            cards: { hidden: [...cardState.hidden], collapsed: [...cardState.collapsed], resumo: [...cardState.resumo], order: { ...cardState.order }, columns: { ...cardState.columns } }, paneW,
        };
    }
    function applyLayout(l) {
        if (!l) return;
        if (l.grid) {
            Object.assign(gridState, l.grid);
            try { localStorage.setItem('nexo.gridLayout', JSON.stringify(gridState)); } catch { /* ignore */ }
        }
        if (Array.isArray(l.dockCols)) { dockCols = [...l.dockCols]; dockWeights = [...(l.dockWeights || [])]; sanitizeCols(); saveDock(); }
        if (l.dockWidth != null && Number.isFinite(Number(l.dockWidth))) {
            dockWidth = Math.round(Math.min(640, Math.max(260, Number(l.dockWidth))));
            LS.set('nexo.activityDockW', dockWidth);
        }
        if (l.hudPos) setHudPos(l.hudPos);
        if (l.cards) { cardState = l.cards; sanitizeCards(); saveCards(); }
        if (l.paneW != null) { paneW = Number(l.paneW) || 0; saveAccountLayout(); applyPaneWidth(); }
        setActivityPinned(Boolean(l.activityPinned));
        if (l.viewMode && l.viewMode !== viewMode) setViewMode(l.viewMode);
        else { applyGridLayout(); renderGridToolbar(); buildDock(); }
        if (l.cards) applyCards();
        renderAll();
    }
    function renderLayoutSelect() {
        const sel = $('layoutSelect');
        if (!sel) return;
        const layouts = LS.getObj(LAYOUTS_KEY);
        const cur = sel.value;
        sel.innerHTML = `<option value="">${Object.keys(layouts).length ? 'Escolha um layout' : 'Nenhum layout salvo'}</option>`
            + Object.keys(layouts).sort().map((n) => `<option value="${esc(n)}">${escapeHtml(n)}</option>`).join('');
        if (layouts[cur]) sel.value = cur;
    }

    // Os rascunhos ficam por conta e sobrevivem a falhas ou trocas de contexto.
    const configStates = new Map();
    function accountConfigState(acc) {
        if (!configStates.has(acc)) configStates.set(acc, {});
        return configStates.get(acc);
    }
    const editingAccount = () => settingsAccount ?? activeAccount;
    function configDiff(base, next) {
        const changes = Object.fromEntries(Object.entries(next).filter(
            ([key, value]) => JSON.stringify(base?.[key]) !== JSON.stringify(value)
        ));
        for (const [target, min] of [['targetBalls', 'minBalls'], ['targetPotions', 'minPotions'], ['targetRevives', 'minRevives']]) {
            if (Object.hasOwn(changes, target)) changes[min] = next[min];
        }
        return changes;
    }
    function setSaveState(html, cls = '', acc = editingAccount()) {
        const state = accountConfigState(acc);
        state.feedback = { html, cls };
        renderSaveState();
    }
    function renderSaveState() {
        const hint = $('cfgHint');
        if (!hint) return;
        const state = accountConfigState(editingAccount());
        const { html = '', cls = '' } = state.feedback || {};
        const markup = html + (state.undo && state.undo.until >= Date.now() && !state.draft && !state.inFlight
            ? ' · <button type="button" class="link-btn" id="btnCfgUndo">Desfazer</button>' : '');
        hint.className = 'hint-text save-state ' + cls;
        if (hint.innerHTML !== markup) hint.innerHTML = markup;
    }
    function onConfigFormRendered(acc, values) {
        const state = accountConfigState(acc);
        if (!state.draft && !state.inFlight) state.base = values;
        renderSaveState();
    }
    function getConfigDraft(acc) {
        const state = accountConfigState(acc);
        return state.draft ? configDiff(state.base, state.draft) : null;
    }
    function onConfigDirty(dirty, acc = editingAccount(), immediate = false) {
        if (!dirty) return true;
        const state = accountConfigState(acc);
        if (!state.base) return true;
        state.draft = readConfigForm();
        state.undo = null;
        state.error = false;
        clearTimeout(state.timer);
        if (immediate) {
            void flushSave(acc);
            return true;
        }
        setSaveState(IC('clock') + ' Alterações pendentes', 'busy', acc);
        const typing = document.activeElement?.matches?.('input[type="text"], input[type="number"]');
        state.timer = setTimeout(() => void flushSave(acc), typing ? 950 : 400);
        return true;
    }
    async function tryApplyConfig(acc, config) {
        try {
            const res = await applyConfigTo(acc, config);
            return res?.ok === true ? res : { ok: false, error: res?.error || 'Nenhuma confirmação do aplicativo.' };
        } catch (err) {
            return { ok: false, error: err?.message || String(err) };
        }
    }
    async function flushSave(acc = editingAccount(), { retry = false } = {}) {
        const state = accountConfigState(acc);
        clearTimeout(state.timer);
        while (state.inFlight) await state.inFlight;
        if (!state.draft) return true;
        if (state.error && !retry) return false;
        const draft = state.draft;
        const changes = configDiff(state.base, draft);
        if (!Object.keys(changes).length) {
            state.draft = null;
            state.error = false;
            dirtyByAcc[acc] = false;
            setSaveState('', '', acc);
            return true;
        }
        const previous = Object.fromEntries(Object.keys(changes).map((key) => [key, state.base?.[key]]));
        setSaveState(IC('clock') + ' Salvando…', 'busy', acc);
        const save = async () => {
            const res = await tryApplyConfig(acc, changes);
            if (!res.ok) {
                state.error = state.draft === draft;
                setSaveState(IC('alert') + ' Falha ao salvar: ' + escapeHtml(res.error)
                    + ' · <button type="button" class="link-btn" id="btnCfgRetry">Tentar novamente</button>', 'err', acc);
                return false;
            }
            state.base = { ...state.base, ...changes };
            state.error = false;
            if (state.draft === draft) {
                state.draft = null;
                dirtyByAcc[acc] = false;
                state.undo = { config: previous, until: Date.now() + 20_000 };
                const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                setSaveState(IC('check') + ' Salvo às ' + time, 'ok', acc);
            }
            return true;
        };
        state.inFlight = save().finally(() => {
            state.inFlight = null;
            if (state.draft && state.draft !== draft && !state.error) void flushSave(acc);
            renderSaveState();
        });
        return state.inFlight;
    }
    async function undoSave() {
        const acc = editingAccount();
        const state = accountConfigState(acc);
        if (!state.undo || Date.now() > state.undo.until || state.draft || state.inFlight) return;
        const undo = state.undo;
        setSaveState(IC('clock') + ' Desfazendo…', 'busy', acc);
        state.inFlight = tryApplyConfig(acc, undo.config);
        renderSaveState();
        const res = await state.inFlight;
        state.inFlight = null;
        if (!res.ok) {
            setSaveState(IC('alert') + ' Falha ao desfazer: ' + escapeHtml(res.error), 'err', acc);
            return;
        }
        state.undo = null;
        state.base = { ...state.base, ...undo.config };
        setSaveState(IC('undo') + ' Alteração desfeita', 'ok', acc);
        if (state.draft) void flushSave(acc);
    }

    let copySource = null;
    let copyBusy = false;
    const PORTABLE_EXTRA_GENERAL_KEYS = [
        'shinyBall',
        'highLevelUltraThreshold',
        'prioritizeExpiring',
        'standbySec',
        'liveWatchTwitch',
        'liveWatchKick',
        'liveAutoClaimChest',
        'liveAutoRedeem',
        'liveGuardThresholdMin',
        'liveMaxSlots',
        'liveChannelRewards',
    ];
    const PORTABLE_TRAINER_KEYS = [
        'trainerEnabled',
        'trainerUseExpShare',
        'trainerUseHouses',
        'trainerUseTeamSlots',
        'trainerTeamPullCollection',
        'trainerTeamTargetLevel',
        'trainerAutoEvolve',
        'trainerAutoCollection',
        'trainerAutoTarget',
        'trainerAutoMinNota',
        'trainerMode',
        'trainerStepLevels',
    ];
    const PORTABLE_DROPS_KEYS = [
        'advisorEnabled',
        'dropRouteEnabled',
        'dropRouteMode',
        'dropKeepNota',
        'dropKeepFinalMult',
        'dropSellMarket',
        'dropPricePct',
        'dropListDays',
        'dropMinProfitPct',
        'dropMinConfidence',
        'dropRest',
        'dropMaxListingsHour',
        'dropNotifyCategories',
        'dropNotifyAllowItems',
        'dropNotifyCommon',
        'notifyCatchNewSpecies',
        'notifyCatchToast',
        'notifyDropToast',
        'dropHideCategories',
        'dropHideItems',
    ];
    const COPY_DROP_FIELDS = [
        ['cDropKeepNota', 'dropKeepNota'],
        ['cDropKeepMult', 'dropKeepFinalMult'],
        ['cDropPricePct', 'dropPricePct'],
        ['cDropListDays', 'dropListDays'],
        ['cDropMinProfit', 'dropMinProfitPct'],
        ['cDropMaxHour', 'dropMaxListingsHour'],
    ];
    const COPY_DROP_SELECTS = [
        ['cDropMode', 'dropRouteMode'],
        ['cDropRest', 'dropRest'],
        ['cDropConfidence', 'dropMinConfidence'],
    ];
    const isCardVisible = (el) => Boolean(el && !el.hidden && !el.closest('.hidden, [hidden]'));
    function cloneConfigValue(val) {
        if (val == null || typeof val !== 'object') return val;
        try {
            return JSON.parse(JSON.stringify(val));
        } catch {
            return Array.isArray(val) ? [...val] : { ...val };
        }
    }
    function pickPortableKeys(src, keys) {
        const out = {};
        if (!src || typeof src !== 'object') return out;
        for (const k of keys) {
            if (src[k] !== undefined) out[k] = cloneConfigValue(src[k]);
        }
        return out;
    }
    function readGeneralConfigFor(acc) {
        const snapCfg = snapshots[acc]?.config || null;
        const sourceState = accountConfigState(acc);
        const extra = pickPortableKeys(snapCfg, PORTABLE_EXTRA_GENERAL_KEYS);
        if (acc === editingAccount()) {
            if (!sourceState.draft && snapCfg) renderAccountSettings();
            const formCfg = sourceState.draft || readConfigForm();
            return { ...extra, ...cloneConfigValue(formCfg) };
        }
        const base = sourceState.draft || sourceState.base || snapCfg;
        return base ? { ...extra, ...cloneConfigValue(base) } : null;
    }
    function readTrainerConfigFor(acc) {
        const snapCfg = snapshots[acc]?.config || {};
        const out = pickPortableKeys(snapCfg, PORTABLE_TRAINER_KEYS);
        const fromDom = acc === editingAccount() && isCardVisible($('trainerCard')) && Boolean(snapshots[acc]?.xpTrainer);
        if (fromDom) {
            if ($('cTrainerEnabled')) out.trainerEnabled = Boolean($('cTrainerEnabled').checked);
            if ($('cTrainerUseExpShare')) out.trainerUseExpShare = Boolean($('cTrainerUseExpShare').checked);
            if ($('cTrainerUseHouses')) out.trainerUseHouses = Boolean($('cTrainerUseHouses').checked);
            if ($('cTrainerUseTeamSlots')) out.trainerUseTeamSlots = Boolean($('cTrainerUseTeamSlots').checked);
            if ($('cTrainerTeamPullCollection')) out.trainerTeamPullCollection = Boolean($('cTrainerTeamPullCollection').checked);
            if ($('cTrainerAutoEvolve')) out.trainerAutoEvolve = Boolean($('cTrainerAutoEvolve').checked);
            if ($('cTrainerAutoCollection')) out.trainerAutoCollection = Boolean($('cTrainerAutoCollection').checked);
            if ($('cTrainerAutoTarget')) out.trainerAutoTarget = Math.max(2, Math.min(10000, Math.round(Number($('cTrainerAutoTarget').value) || 200)));
            if ($('cTrainerAutoMinNota')) out.trainerAutoMinNota = Math.max(0, Math.min(10, Number($('cTrainerAutoMinNota').value) || 0));
            if ($('cTrainerMode')) out.trainerMode = $('cTrainerMode').value === 'sequential' ? 'sequential' : 'step';
            if ($('cTrainerStep')) out.trainerStepLevels = Math.max(5, Math.min(1000, Math.round(Number($('cTrainerStep').value) || 50)));
            if ($('cTrainerTeamTarget')) out.trainerTeamTargetLevel = Math.max(2, Math.min(10000, Math.round(Number($('cTrainerTeamTarget').value) || 200)));
        }
        return out;
    }
    function readDropsConfigFor(acc) {
        const snapCfg = snapshots[acc]?.config || {};
        const out = pickPortableKeys(snapCfg, PORTABLE_DROPS_KEYS);
        const fromDom = acc === editingAccount() && (isCardVisible($('advisorCard')) || isCardVisible($('cDropRoute')));
        if (fromDom) {
            if ($('cAdvisorEnabled')) out.advisorEnabled = Boolean($('cAdvisorEnabled').checked);
            if ($('cDropRoute')) out.dropRouteEnabled = Boolean($('cDropRoute').checked);
            if ($('cDropSellMarket')) out.dropSellMarket = Boolean($('cDropSellMarket').checked);
            for (const [id, key] of COPY_DROP_FIELDS) {
                const el = $(id);
                if (el && el.value !== '' && Number.isFinite(Number(el.value))) out[key] = Number(el.value);
            }
            for (const [id, key] of COPY_DROP_SELECTS) {
                const el = $(id);
                if (el && el.value) out[key] = el.value;
            }
        }
        return out;
    }
    function readSniperConfigFor(acc) {
        const cfg = snapshots[acc]?.config || {};
        const fromDom = acc === editingAccount() && isCardVisible($('sniperCard')) && Boolean(snapshots[acc]?.sniper);
        const rawRules = Array.isArray(cfg.sniperRules) ? cfg.sniperRules : [];
        const sniperRules = rawRules
            .filter((r) => r && typeof r === 'object')
            .map((r) => {
                const clone = { ...r, boughtQty: 0 };
                delete clone.currentMinPrice;
                delete clone.stats;
                return clone;
            });
        const enabledEl = fromDom ? $('cSniperEnabled') : null;
        const hideEl = fromDom ? $('cSniperHideLotteryPopup') : null;
        const intEl = fromDom ? $('cSniperInterval') : null;
        const goldEl = fromDom ? $('cSniperMinGold') : null;
        const orbsEl = fromDom ? $('cSniperMinOrbs') : null;
        const dailyGoldRaw = Number((fromDom ? $('cSniperDailyGold')?.value : undefined) ?? cfg.sniperDailyMaxGold ?? 0);
        const dailyOrbsRaw = Number((fromDom ? $('cSniperDailyOrbs')?.value : undefined) ?? cfg.sniperDailyMaxOrbs ?? 0);
        const intervalRaw = intEl ? Number(intEl.value) : Number(cfg.sniperIntervalSec ?? 30);
        const minGoldRaw = goldEl ? Number(goldEl.value) : Number(cfg.sniperMinGoldReserve ?? 0);
        const minOrbsRaw = orbsEl ? Number(orbsEl.value) : Number(cfg.sniperMinOrbsReserve ?? 0);
        return {
            sniperEnabled: enabledEl ? Boolean(enabledEl.checked) : Boolean(cfg.sniperEnabled),
            sniperHideLotteryPopup: hideEl ? Boolean(hideEl.checked) : cfg.sniperHideLotteryPopup !== false,
            ...Object.fromEntries([['sniperNotifyFound', 'cSniperNotifyFound'], ['sniperNotifyProgress', 'cSniperNotifyProgress'], ['sniperNotifyLost', 'cSniperNotifyLost']]
                .map(([key, id]) => [key, fromDom && $(id) ? Boolean($(id).checked) : cfg[key] !== false])),
            sniperIntervalSec: Math.max(10, Math.min(300, Math.round(Number.isFinite(intervalRaw) ? intervalRaw : 30))),
            sniperMinGoldReserve: Math.max(0, Math.round(Number.isFinite(minGoldRaw) ? minGoldRaw : 0)),
            sniperMinOrbsReserve: Math.max(0, Math.round(Number.isFinite(minOrbsRaw) ? minOrbsRaw : 0)),
            sniperDailyMaxGold: Math.max(0, Math.round(dailyGoldRaw || 0)),
            sniperDailyMaxOrbs: Math.max(0, Math.round(dailyOrbsRaw || 0)),
            sniperRules,
        };
    }
    function syncCopySelectAllLabel() {
        const btn = $('btnCopySelectAll');
        if (!btn) return;
        const available = Array.from($('copyConfigTargets')?.querySelectorAll('input:not(:disabled)') || []);
        const allChecked = available.length > 0 && available.every((box) => box.checked);
        btn.disabled = copyBusy || available.length === 0;
        btn.textContent = allChecked ? 'Desmarcar todas' : 'Marcar todas';
    }
    function syncCopySubmitState() {
        const submit = $('btnConfirmCfgCopy');
        if (!submit) return;
        const hasTarget = Boolean($('copyConfigTargets')?.querySelector('input:checked:not(:disabled)'));
        const sectionBoxes = ['copyIncludeGeneral', 'copyIncludeTrainer', 'copyIncludeDrops', 'copyIncludeSniper']
            .map((id) => $(id))
            .filter(Boolean);
        const hasSection = sectionBoxes.length === 0 || sectionBoxes.some((box) => box.checked && !box.disabled);
        submit.disabled = copyBusy || !hasTarget || !hasSection;
        syncCopySelectAllLabel();
    }
    function openConfigCopy(modeOrEvent = 'general', sourceAcc = editingAccount()) {
        const dialog = $('copyConfigDialog');
        if (!dialog || dialog.open) return;
        const mode = modeOrEvent === 'sniper' ? 'sniper' : 'general';
        const generalConfig = readGeneralConfigFor(sourceAcc);
        // Quem age em cada conta (Nexo ou jogo) se decide conta a conta, nunca por cópia
        delete generalConfig?.useGameAutomations;
        const trainerConfig = readTrainerConfigFor(sourceAcc);
        const dropsConfig = readDropsConfigFor(sourceAcc);
        const sniperConfig = readSniperConfigFor(sourceAcc);
        copySource = { acc: sourceAcc, config: generalConfig, trainerConfig, dropsConfig, sniperConfig };
        $('copyConfigSource').textContent = 'Origem: ' + accountLabel(copySource.acc);
        $('copyConfigStatus').textContent = '';
        const genChk = $('copyIncludeGeneral');
        const trChk = $('copyIncludeTrainer');
        const drChk = $('copyIncludeDrops');
        const snChk = $('copyIncludeSniper');
        if (genChk) {
            genChk.disabled = !generalConfig;
            genChk.checked = Boolean(generalConfig) && mode !== 'sniper';
        }
        if (trChk) {
            trChk.disabled = false;
            trChk.checked = mode !== 'sniper';
        }
        if (drChk) {
            drChk.disabled = false;
            drChk.checked = mode !== 'sniper';
        }
        if (snChk) {
            snChk.disabled = false;
            snChk.checked = mode === 'sniper';
        }
        const trLabel = $('copyTrainerLabel');
        if (trLabel) {
            const trState = trainerConfig.trainerEnabled ? 'ativo' : 'desligado';
            trLabel.textContent = `Treinador automático (${trState} · Exp. Share, Casas, Equipe e Coleção, sem fila)`;
        }
        const snLabel = $('copySniperLabel');
        if (snLabel) {
            const count = sniperConfig.sniperRules.length;
            const ruleTxt = count === 1 ? '1 regra' : `${count} regras`;
            const stateTxt = sniperConfig.sniperEnabled ? 'ativo' : 'desligado';
            snLabel.textContent = `Sniper do Mercado (${stateTxt} · ${ruleTxt}, compras zeradas no destino)`;
        }
        $('copyConfigTargets').replaceChildren(...ACCOUNTS.filter((acc) => acc !== copySource.acc).map((acc) => {
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.dataset.copyAccount = String(acc);
            label.append(checkbox, document.createTextNode(' ' + accountLabel(acc)));
            return label;
        }));
        syncCopySubmitState();
        dialog.showModal();
    }
    async function copySelectedConfig(event) {
        event.preventDefault();
        if (!copySource || copyBusy) return;
        const boxes = Array.from($('copyConfigTargets').querySelectorAll('input:checked:not(:disabled)'));
        const genChk = $('copyIncludeGeneral');
        const trChk = $('copyIncludeTrainer');
        const drChk = $('copyIncludeDrops');
        const snChk = $('copyIncludeSniper');
        const hasAnyBox = Boolean(genChk || trChk || drChk || snChk);
        const includeGeneral = !hasAnyBox ? true : Boolean(genChk?.checked && copySource.config);
        const includeTrainer = Boolean(trChk?.checked);
        const includeDrops = Boolean(drChk?.checked);
        const includeSniper = Boolean(snChk?.checked);
        if (!boxes.length || (!includeGeneral && !includeTrainer && !includeDrops && !includeSniper)) return;
        copyBusy = true;
        const status = $('copyConfigStatus');
        const available = Array.from($('copyConfigTargets').querySelectorAll('input:not(:disabled)'));
        syncCopySubmitState();
        $('btnCancelCfgCopy').disabled = true;
        available.forEach((box) => { box.disabled = true; });
        for (const chk of [genChk, trChk, drChk, snChk]) if (chk) chk.disabled = true;
        status.textContent = 'Copiando…';
        const { acc, config, trainerConfig, dropsConfig, sniperConfig } = copySource;
        const saved = includeGeneral ? await flushSave(acc, { retry: true }) : true;
        if (!saved) {
            status.textContent = 'A configuração da conta de origem ainda precisa ser salva. Revise a origem e tente novamente.';
            available.forEach((box) => { box.disabled = false; });
        } else {
            const payload = {
                ...(includeGeneral ? config : {}),
                ...(includeTrainer ? trainerConfig : {}),
                ...(includeDrops ? dropsConfig : {}),
                ...(includeSniper ? sniperConfig : {}),
            };
            const feedback = document.createElement('ul');
            for (const box of boxes) {
                const targetAcc = Number(box.dataset.copyAccount);
                const result = await tryApplyConfig(targetAcc, payload);
                const row = document.createElement('li');
                row.textContent = accountLabel(targetAcc) + ' · ' + (result.ok ? 'Copiado' : 'Falha: ' + result.error);
                feedback.append(row);
                if (!result.ok) {
                    box.disabled = false;
                } else {
                    box.checked = false;
                    const tState = accountConfigState(targetAcc);
                    clearTimeout(tState.timer);
                    tState.draft = null;
                    tState.error = false;
                    tState.undo = null;
                    dirtyByAcc[targetAcc] = false;
                    if (tState.base) tState.base = { ...tState.base, ...cloneConfigValue(payload) };
                }
            }
            for (const box of available) if (!boxes.includes(box)) box.disabled = false;
            status.replaceChildren(feedback);
            renderAccountSettings();
            renderConfigCards();
            renderScope();
        }
        copyBusy = false;
        if (genChk) genChk.disabled = !copySource.config;
        if (trChk) trChk.disabled = false;
        if (drChk) drChk.disabled = false;
        if (snChk) snChk.disabled = false;
        $('btnCancelCfgCopy').disabled = false;
        syncCopySubmitState();
    }
    function accountLabel(acc) {
        const name = nickOf(acc);
        return name === 'Conta ' + acc ? name : 'Conta ' + acc + ' · ' + name;
    }
    function renderScope() {
        const badge = $('cfgScopeBadge');
        if (!badge) return;
        const text = accountLabel(editingAccount());
        if (badge.lastChild?.textContent !== text) badge.lastChild.textContent = text;
        renderSaveState();
    }

    // ===== S21: dicas ⓘ no lugar do guia longo =====
    const TIPS = {
        cCaidos: 'Joga a Pokébola em Pokémon caídos. O jogo só sorteia o shiny na hora do arremesso, então não dá para saber antes: toda bola jogada é uma chance, e um shiny que escapa vai embora com o corpo. Desligue o Eco do jogo e ligue só o Eco do Nexo para não perder caídos.',
        cNativeHeal: 'Liga a cura automática e o Revive do próprio jogo, com as poções marcadas mais abaixo. O que você desligar no jogo, o Nexo não religa.',
        cPvpQueue: 'Entra na fila do PvP ranqueado e volta para ela depois de cada partida. Funciona sem VIP. O placar da sessão aparece no registro.',
        cPvpMonitor: 'Vitória rende mais PR do que a derrota tira, então perder de vez em quando não dá prejuízo: o equilíbrio fica perto de 41% de vitórias. O monitor estima a taxa de vitória da sessão e para a fila quando as derrotas seguidas passam do que a sorte explica, quando as últimas 10 partidas dão saldo negativo ou quando o PR cai muito do melhor ponto da sessão. A conta continua jogando normalmente fora da fila.',
        cPvpKeepAlive: 'Usa o prazo exato que o jogo informa. Só entra na fila se você ainda não jogou no dia, e vale mesmo com a fila parada pelo monitor: uma derrota custa bem menos que a queda por inatividade.',
        cAutoGymChallenge: 'Desafia um ginásio por vez, no máximo uma vez por prazo de 24 horas em cada um, e espera se a conta estiver na Torre, em Boss, no Safari, no Místico, na Casa, na fila de PvP ou perto da Raid. Não muda sua equipe nem o time salvo no ginásio.',
        cPvpAutoTeam: 'Salva na escalação do PvP os 5 Pokémon mais fortes sempre que a conta tiver um time melhor.',
        cRestock: 'Compra bolas, poções e revives no mercado quando ficam abaixo dos alvos, sem passar da reserva mínima de gold.',
        cPass: 'Pega a recompensa do passe assim que ela libera, uma vez por dia.',
        cPrey: 'Usa a rolagem diária do Prey e aplica a escolha definida logo abaixo.',
        cIncubatorDropLowNota: 'Quem nasceu do ovo e não chega a 3,5 na última evolução (sem contar mega) vai para o Depósito, e o Treinador não perde tempo com ele. Shiny e lendário ficam.',
        cIncubator: 'Enche as vagas livres da chocadeira com ovos da mochila. Começa pelo tipo escolhido abaixo.',
        cAutoSeasonalSwap: 'Nas hunts do Mapa, coloca em batalha o Pokémon da equipe com o tipo do Dia Sazonal, que causa 2x de dano e recebe 1/4. Não vale na Outland e respeita o teto de nível (Nv+5).',
        cAutoTeamManage: 'Troca o Pokémon ativo quando ele passa do teto de nível (Nv+5, exceto o Starter), fica com 25% de HP ou menos sem poção ou enfrenta um tipo muito forte contra ele.',
        cRevivePotionCombo: 'Usa uma poção logo depois do Revive comum, que devolve só 10% do HP. Vale quando o HP está abaixo de 40%.',
        cAutoPokedexEvolve: 'Evolui Pokémon prontos da equipe ou da Coleção quando a evolução ainda falta na Pokédex.',
        cTopCatchPreferEasyStage: 'No foco Mais rápido, usa o estágio mais fácil para desempatar hunts do mesmo nível. Nos outros focos, prioriza o estágio mais fácil na rota.',
        cLives: 'Acompanha lives da Twitch e da Kick sem baixar o vídeo (cerca de 40 lives para 4 contas) e resgata as recompensas.',
        cLiveStreak: 'Assiste os primeiros 15 min de cada live no player real da Twitch, invisível, em 160p e sem som, para contar a sequência.',
        cLiveFollow: 'Segue os canais na Twitch por você e mostra os da Kick que faltam, para seguir com 1 clique.',
        cLiveSmart: 'Compra os buffs que faltam até a meta de horas, um de cada vez, na ordem que você escolher. Twitch e Kick seguem cada uma no seu ritmo.',
        cLiveSyncPlatforms: 'Uma plataforma só passa para o próximo buff quando a outra também bater a meta do atual.',
        cEconomy: 'Recebe menos dados do jogo no Modo Eco para gastar menos internet, mas pode perder alguns Pokémon caídos. Para capturar mais, deixe desligado e use só o Modo Eco do Nexo.',
        cEconomyPingOnly: 'Mantém só a conta conectada e as lives: pausa captura, reposição, passe, Prey e /hunt.',
        cStandby: 'Se você entrar no jogo por outro lugar, o bot espera em vez de disputar a sessão.',
        cBall: 'Bola de todo arremesso. Como o shiny é sorteado no próprio arremesso, é esta bola que tenta segurar o shiny: bola melhor segura mais shinies e custa mais. "Automática" escolhe pelo gold que você tem.',
        cTargetBalls: 'Quantas bolas manter na mochila. A reposição completa até esse número.',
        cTargetPotions: 'Quantas poções manter. 0 desliga a compra de poções.',
        cMinBalls: 'Quando as bolas caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.',
        cMinPotions: 'Quando as poções caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.',
        cMinRevives: 'Quando os revives caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.',
        cRestockPotion: 'Qual poção comprar na reposição. "Mais econômica (calcula gold/HP no Pokémon ativo; usa Golden acima de 3 mil HP)" calcula o gold por HP que cada poção cura de verdade no Pokémon ativo e compra e usa a que rende mais: em Pokémon de muito HP a Small vira uma por segundo e sai mais cara que uma Hyper ou Ultimate. Automático usa a primeira marcada na cura automática.',
        cReserve: 'A reposição nunca deixa o gold abaixo deste valor.',
        cTargetRevives: 'Quantos revives manter. 0 desliga a compra.',
        cBallEconomy: 'Escolhe Poké/Great/Super Ball para poupar gold em Pokémon comuns; desligue para arremessar sempre Ultra Ball e maximizar shinies.',
        cGuideMetric: 'O que o /hunt deve priorizar ao recomendar hunt. "Otimizado" junta o melhor XP/h com a maior captura/h (média das duas, de 0 a 100).',
        colFocusSelect: 'Define qual trajeto do /hunt priorizar ao escolher o próximo mapa da Pokédex ou Top Catch (XP/h, Gold/h, Shiny/h, Otimizado: XP + captura, ou menor nível).',
        cAutoCraftShinyEgg: 'Gasta 10 fragmentos para fabricar um Ovo Shiny sempre que houver o bastante.',
        cAutoSacrificeRedeem: 'Resgata a barra de Sacrifício quando ela chega ao mínimo escolhido abaixo e não há bônus ativo.',
        cAutoOptimizeGear: 'Troca para a melhor Bicicleta da conta e distribui melhor as vagas das Casas.',
        cSniperDailyGold: 'Quando as compras do dia chegam a este valor, o Sniper para até o dia seguinte (horário de Brasília). 0 deixa sem teto. O Leilão não entra nesta conta.',
        cSniperDailyOrbs: 'Quando as compras do dia chegam a este valor, o Sniper para até o dia seguinte (horário de Brasília). 0 deixa sem teto. O Leilão não entra nesta conta.',
        cAutoExtendListings: 'Pede um dia extra quando faltam menos de seis horas e o saldo cobre a diária acima da reserva.',
        cAutoExtendMaxFee: 'Soma as diárias pagas por anúncio e para de renovar antes de passar desta parte do preço. Anúncio em gemas para depois de 7 renovações.',
        cAutoRaidEnroll: 'Inscreve a conta quando o jogo abre as inscrições, se houver Boss Token. Com esta opção ligada, a Torre automática sempre deixa 1 guardado, e o Nexo avisa se faltar na hora da inscrição.',
        cAutoRaidTeam: 'Monta e envia uma equipe durante a Raid se você ainda não salvou uma.',
        cAutoShowdownEnroll: 'Inscreve a conta no Showdown toda semana, na quarta às 20h.',
        cAutoMisticoEnter: 'Entra no Místico assim que o jogo libera a entrada.',
        cAutoBossEnabled: 'Vai ao Centro, cura a equipe e desafia o boss da maior região que a equipe aguenta. Repete até chegar na reserva abaixo. Se perder, só volta depois das 18h (horário de Brasília).',
        cAutoBossPrize: 'Qual prêmio buscar. O boss que dá cada prêmio muda todo dia às 18h.',
        cAutoBossReserveTokens: 'Ao chegar neste número, o Auto-Boss para. Vale a maior entre esta reserva, a da Torre e a da Raid.',
        cAutoSafariSmart: 'Ajusta o lote de Safari à duração dos bônus Shiny e respeita a reserva de tickets.',
        cAutoSafariRequireAllBuffs: 'Só entra no Safari quando os três buffs estiverem ativos ao mesmo tempo.',
        cAutoSafariReserveTickets: 'Quantidade mínima de Safari Tickets mantida na conta (0 = sem reserva).',
        cAutoTowerEnabled: 'Gasta Boss Tokens para subir a Torre depois das 18h (horário de Brasília), sem passar da reserva definida abaixo.',
        cAutoTowerTarget: 'Andar alvo da Torre Eterna. Cada 10 andares custa 1 Boss Token (até 10 tokens na Torre inteira).',
        cAutoTowerTeamSwap: 'Reordena a equipe automaticamente na Torre considerando HP restante e vantagem de tipo.',
        cAutoTowerAvoidNearReset: 'Espera a virada das 18h (horário de Brasília) quando faltam menos de 30 minutos.',
        cAutoTowerReserveTokens: 'Boss Tokens mínimos preservados para Raid antes de entrar na Torre (0 = sem reserva). Com a inscrição automática na Raid ligada, sempre sobra pelo menos 1.',
        cAutoTowerChoice: 'Escolhe as recompensas e melhorias por você durante a subida da Torre Eterna.',
        cLiveHoursShiny: 'Quanto tempo guardar do buff de shiny.',
        cLiveHoursCaptura: 'Quanto tempo guardar do buff de captura.',
        cLiveHoursXp: 'Quanto tempo guardar do buff de XP.',
        cLiveTier: 'Qual pacote de recompensa comprar com os pontos das lives.',
        cTrainerEnabled: 'Distribui Exp. Share, ocupa as Casas livres e reveza as reservas da equipe para dividir a XP. As regras ficam logo abaixo.',
        cTrainerUseTeamSlots: 'Usa as 4 vagas reservas da equipe (5 no total, sem mexer no ativo) para dividir XP em 5% por abate. Não remove quem bateu a meta se não houver substituto melhor; mantém os mais fortes upando.',
        cTrainerTeamPullCollection: 'Prioriza Pokémon com nota 3,5 ou maior e travados na Coleção (nunca puxa do Depósito) para upar na equipe.',
        cTrainerTeamTarget: 'Nível alvo usado ao puxar Pokémon da Coleção para as vagas reservas da equipe.',
        cTrainerAutoTarget: 'Nível alvo aplicado à fila automática quando "Treinar tudo da Coleção" está ligado.',
        cTrainerAutoEvolve: 'Evolui automaticamente Pokémon em treino na fila ou Coleção apenas em evoluções lineares seguras (nunca evolui shinies).',
        cAdvisorEnabled: 'Junta as vendas do histórico global do mercado numa base local (compartilhada entre as contas) e compara com depot, sacrifício e evolução. Só sugere: nada é vendido sozinho.',
        cDropRoute: 'Escolhe o que fazer com cada Pokémon que cair daqui em diante: guardar, vender, anunciar ou sacrificar. Considera a evolução final sem mega até o nível 2.500. Nunca mexe em equipe, coleção, casa, Exp. Share, fila do Treinador ou inicial.',
        cDropKeepNota: 'Guarda o Pokémon quando a nota da evolução normal atingir este valor.',
        cDropKeepMult: 'Quantas vezes o valor atual a forma final precisa vender (descontando pedras) para guardar o drop. 0 desliga.',
        cDropPricePct: 'Percentual sobre a média de venda do mercado usado para calcular o preço do anúncio.',
        cDropListDays: 'Duração em dias de cada anúncio criado no mercado.',
        cDropMinProfit: 'Lucro mínimo percentual acima do valor de venda no depot para valer anunciar no mercado.',
        cDropConfidence: 'Confiança mínima exigida na amostra de vendas do mercado para anunciar automaticamente.',
        cDropMaxHour: 'Limite de anúncios criados por hora (0 desliga o limite).',
        acAutoVendaDepot: 'Com Auto-Venda ligada, capturas que não atendem às regras da Auto-Coleção podem ser vendidas automaticamente ao entrar no Depot.',
    };
    const GROUP_TIPS = [
        ['#colModeRow', 'Alterna entre farm normal, Completar Pokédex, Modo Top Catch, Bestiário e Time PvP.'],
        ['#huntGuideRow', 'Acompanha a recomendação do /hunt: só avisa ou troca de hunt sozinho fora de combate.'],
        ['#preyCollectCard .auto-col-intro', 'A Auto-Coleção guarda Pokémon que atendem a pelo menos um critério e pode mover do Depot.'],
    ];
    function addTipBtn(tip) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tip tip-after';
        b.dataset.tip = tip;
        b.setAttribute('aria-label', `Sobre esta opção: ${tip}`);
        b.innerHTML = IC('info');
        return b;
    }
    const tipNotes = [];
    function renderTipNotes() {
        for (const [note, button, tip] of tipNotes) {
            const full = window.nexoI18n?.t(tip) || tip;
            const first = full.split(/(?<=[.!?])(?<!Exp\.) +(?=["A-ZÀ-Ý])/)[0];
            note.textContent = first;
            button.classList.toggle('tip-same', first === full);
        }
    }
    function installTips() {
        for (const [id, tip] of Object.entries(TIPS)) {
            const input = $(id);
            if (!input) continue;
            const host = input.closest('.toggle-item') || input.closest('.pill-chk')
                || input.closest('.col-focus-row')?.querySelector('label')
                || input.closest('.field')?.querySelector('label');
            if (!host || host.nextElementSibling?.classList.contains('tip') || host.parentElement?.classList.contains('tip-row')) continue;
            const b = addTipBtn(tip);
            // Label e dica ficam num par (.tip-row): a dica é irmã do label, não filha (botão dentro de label vira nome
            // acessível do campo e alvo de clique duplo), e o par continua sendo um item só da grade e do .dep-block.
            const row = document.createElement('div');
            row.className = 'tip-row';
            host.before(row);
            row.append(host, b);
            const label = input.closest('.toggle-item');
            if (label) label.removeAttribute('title');
            // Em Configurações há espaço: a primeira frase da dica fica escrita junto da opção, sem depender do ⓘ.
            if (host.matches('.pill-chk')) continue;
            const note = document.createElement('span');
            note.className = 'tip-note';
            note.setAttribute('data-no-i18n', '');
            if (!label && !input.closest('.col-focus-row')) continue;
            (label ? row : input.closest('.col-focus-row')).append(note);
            tipNotes.push([note, b, tip]);
        }
        renderTipNotes();
        window.addEventListener('nexo:lang-change', renderTipNotes);
        for (const [selector, tip] of GROUP_TIPS) {
            const target = document.querySelector(selector);
            if (!target) continue;
            const title = target.classList.contains('auto-col-intro')
                ? target.previousElementSibling?.querySelector('b')
                : target.previousElementSibling;
            if (!title || title.querySelector('.tip') || title.nextElementSibling?.classList.contains('tip')) continue;
            title.append(addTipBtn(tip));
        }
        // texto auxiliar que não é aviso vira só dica; aviso aparece quando a opção está ligada
        document.querySelectorAll('.cfg-zone .toggle-sub:not(.warn), #trainerCard .toggle-sub:not(.warn), #advisorCard .adv-intro, #preyCollectCard .auto-col-intro').forEach((el) => el.classList.add('moved-to-tip'));
    }
    let tipPop = null;
    let tipTarget = null;
    function showTip(btn) {
        if (!tipPop) {
            tipPop = document.createElement('div');
            tipPop.id = 'nexoTipPop';
            tipPop.className = 'tip-pop';
            tipPop.setAttribute('role', 'tooltip');
            tipPop.setAttribute('popover', 'manual');
            document.body.append(tipPop);
        }
        if (tipPop.parentElement !== document.body) document.body.append(tipPop);
        const richTip = document.getElementById('nexoRichTipPop');
        if (richTip && !richTip.hidden) {
            richTip.hidden = true;
            try { richTip.hidePopover?.(); } catch { /* popover unsupported */ }
        }
        if (tipTarget && tipTarget !== btn) tipTarget.removeAttribute('aria-describedby');
        tipTarget = btn;
        btn.setAttribute('aria-describedby', tipPop.id);
        tipPop.textContent = btn.dataset.tip;
        tipPop.hidden = false;
        try { tipPop.showPopover?.(); } catch { /* popover unsupported */ }
        const r = btn.getBoundingClientRect();
        const maxW = Math.min(320, window.innerWidth - 24);
        tipPop.style.maxWidth = `${maxW}px`;
        const pr = tipPop.getBoundingClientRect();
        const pw = pr.width || maxW;
        const left = Math.min(window.innerWidth - pw - 12, Math.max(12, r.left - 12));
        tipPop.style.left = `${left}px`;
        const below = r.bottom + 8;
        tipPop.style.top = `${below}px`;
        const h = tipPop.getBoundingClientRect().height;
        if (below + h > window.innerHeight - 8) tipPop.style.top = `${Math.max(8, r.top - h - 8)}px`;
    }
    const hideTip = () => {
        if (tipTarget) {
            tipTarget.removeAttribute('aria-describedby');
            tipTarget = null;
        }
        if (!tipPop) return;
        try { tipPop.hidePopover?.(); } catch { /* popover unsupported */ }
        tipPop.hidden = true;
    };

    // ===== S4: "Enquanto você estava fora" =====
    const AWAY_MIN_MS = 30 * 60_000;
    let awayStart = 0;
    let awayBase = null;
    function markAway() {
        if (awayStart) return;
        awayStart = Date.now();
        awayBase = {};
        for (const acc of ACCOUNTS) {
            const st = snapshots[acc]?.stats;
            if (!st) continue;
            awayBase[acc] = {
                farming: RUNNING.has(statusOf(acc)) || statusOf(acc) === 'connecting',
                kills: Number(st.kills || 0), xp: Number(st.xpGained || 0), gold: Number(st.goldGained || 0) - Number(st.spentGold || 0),
                caps: Number(st.captures || 0), shinies: Number(st.shiniesCaptured || 0), missed: Number(st.shiniesMissed || 0),
            };
        }
    }
    function markBack(fromHidden) {
        if (!awayStart) return;
        const since = awayStart;
        const base = awayBase;
        awayStart = 0;
        awayBase = null;
        if (Date.now() - since < AWAY_MIN_MS || POPOUT) return;
        if (fromHidden) suppressToastsUntil = Date.now() + 4000; // o resumo já mostra o que aconteceu
        setTimeout(() => showAwaySummary(since, base), 1600);
    }
    // O que o resumo destaca: cada pessoa escolhe (lives vêm desligadas, são muitas e repetitivas).
    const AWAY_CATS = [
        ['farm', 'Farm por conta'],
        ['shiny', 'Shinies'],
        ['market', 'Compras e vendas'],
        ['drops', 'Drops e marcos'],
        ['live', 'Lives (Twitch e Kick)'],
        ['error', 'Erros'],
    ];
    const AWAY_DEFAULT = { farm: true, shiny: true, market: true, drops: true, live: false, error: true };
    const awayCats = () => ({ ...AWAY_DEFAULT, ...LS.getObj('nexo.awayCats') });
    const AWAY_MARKET_RE = /^(?:Sniper|Mercado|Consultor|Destino dos drops)\b/i;
    const AWAY_LIVE_RE = /^(?:Lives:|Twitch\b|Kick\b)|caixinha|ba[úu] \+\d+/i;
    function awayCatOf(e) {
        const txt = String(e.text || e.title || '');
        if (AWAY_MARKET_RE.test(txt)) return 'market';
        if (e.event === 'chest' || e.kind === 'live' || AWAY_LIVE_RE.test(txt)) return 'live';
        if (e.kind === 'error') return 'error';
        if (e.kind === 'reward') return 'drops';
        return e.event ? 'drops' : '';
    }
    const AWAY_IDLE_TEXT = { center: 'Parada no Centro', noHunt: 'Conectada, mas fora de hunt', fainted: 'Sem Pokémon vivo na equipe', noKills: 'Na hunt, mas sem abates' };
    // Por que a conta que farmava não está farmando agora. A hora só vem do registro ou do último abate, nunca é estimada.
    function awayTrouble(acc, since) {
        const s = snapshots[acc];
        const status = statusOf(acc);
        const loggedAt = (text) => {
            const hit = text && (s.logs || []).findLast((l) => l.kind === 'error' && l.text === text);
            return Number(hit?.ts) > since ? Number(hit.ts) : 0;
        };
        const lastError = String(s?.lastError || '');
        if (accountConnectionAction(s)?.reconnect) return { why: 'Sessão precisa de reconexão', ts: loggedAt(lastError), reconnect: true };
        if (status === 'error') return { why: lastError || 'Conta com erro', ts: loggedAt(lastError) };
        if (status === 'paused') return { why: 'Conta pausada', ts: 0 };
        if (status === 'standby') return { why: 'Em espera', ts: 0 };
        if (status === 'connecting') return lastError ? { why: lastError, ts: loggedAt(lastError) } : null;
        if (!RUNNING.has(status)) return { why: 'Conta desconectada', ts: 0 };
        const killAt = Number(s?.stats?.lastKillAt || 0);
        const idleMs = Number(s?.config?.farmAlerts?.idleMinutes || 8) * 60_000;
        if (AWAY_IDLE_TEXT[s?.farmIdle] && killAt && Date.now() - killAt > idleMs) return { why: AWAY_IDLE_TEXT[s.farmIdle], ts: killAt, sinceKill: true };
        return null;
    }
    function showAwaySummary(since, base) {
        const cats = awayCats();
        const rows = [];
        const stoppedRows = [];
        const stopped = [];
        const resetAccs = [];
        const highlights = [];
        for (const acc of ACCOUNTS) {
            const s = snapshots[acc];
            const st = s?.stats;
            const b = base?.[acc];
            if (!st || !b) continue;
            let d = {
                kills: Number(st.kills || 0) - b.kills, xp: Number(st.xpGained || 0) - b.xp,
                gold: Number(st.goldGained || 0) - Number(st.spentGold || 0) - b.gold, caps: Number(st.captures || 0) - b.caps,
            };
            // Sessão zerada no meio: os contadores de agora já são só o que veio depois
            const reset = d.kills < 0 || d.xp < 0 || d.caps < 0 || Number(st.startedAt || 0) > since;
            if (reset) d = { kills: Number(st.kills || 0), xp: Number(st.xpGained || 0), gold: Number(st.goldGained || 0) - Number(st.spentGold || 0), caps: Number(st.captures || 0) };
            const trouble = b.farming ? awayTrouble(acc, since) : null;
            if (trouble) stopped.push({ acc, ...trouble });
            const showRow = cats.farm && (b.farming || d.kills || d.xp || d.caps);
            if (showRow && reset) resetAccs.push(acc);
            const nick = nickOf(acc);
            if (showRow) (trouble ? stoppedRows : rows).push(`<tr${trouble ? ' class="stopped"' : ''}><th title="${esc(nick)}"><span>${acc} · ${escapeHtml(nick)}</span></th><td class="away-st">${escapeHtml(trouble?.sinceKill ? 'Farm parado' : STATUS_LABELS[statusOf(acc)] || statusOf(acc))}</td><td>${fmtCompact(d.xp)}</td><td class="${d.gold < 0 ? 'neg' : 'pos'}">${signed(d.gold)}</td><td>${fmtCompact(d.kills)}</td><td>${fmtCompact(d.caps)}</td></tr>`);
            if (cats.shiny) for (const o of s.ownShinies || []) if (Number(o.ts) > since) {
                const dex = resolvePokemonSpriteDex(o.speciesId, o.name, o.spriteDex);
                const url = pokemonSpriteUrl(o.speciesId, true, dex, o.name);
                highlights.push({ ts: o.ts, cls: 'shiny', icon: 'star', html: `${url ? `<img src="${url}" data-sprite-dex="${dex}" data-sprite-shiny="1" alt="" />` : ''}<span><b>${escapeHtml(o.name)}</b> capturado · Conta ${acc}</span>` });
            }
            if (cats.shiny) for (const m of s.missedShinies || []) if (Number(m.ts) > since) highlights.push({ ts: m.ts, cls: 'miss', icon: 'alert', html: `<span><b>${escapeHtml(m.name || 'Shiny')}</b> escapou · Conta ${acc}</span>` });
        }
        for (const e of eventLog) {
            if (e.ts <= since || e.event === 'shinyCaught' || e.event === 'shinyMiss') continue;
            const cat = awayCatOf(e);
            if (!cat || !cats[cat]) continue;
            const detail = e.text || e.card?.name || e.title;
            if (cat === 'error') {
                if (stopped.some((t) => t.acc === Number(e.account) && t.why === detail)) continue; // já está no topo, com o motivo
                const same = highlights.find((h) => h.err === `${e.account}|${detail}`);
                if (same) { same.ts = e.ts; same.n += 1; continue; }
            }
            highlights.push({ ts: e.ts, cls: e.kind, n: 1, err: cat === 'error' ? `${e.account}|${detail}` : '', icon: KIND_ICON[e.kind] || 'info', html: `<span>${escapeHtml(detail)}${e.account ? ` · Conta ${e.account}` : ''}</span>` });
        }
        rows.unshift(...stoppedRows);
        if (!rows.length && !stopped.length && !highlights.length && !$('hubOverlay')?.classList.contains('ov-away')) return;
        // O limite de destaques corta só o que não é erro
        const errors = highlights.filter((h) => h.err).sort((a, b) => b.ts - a.ts);
        const others = highlights.filter((h) => !h.err).sort((a, b) => b.ts - a.ts).slice(0, Math.max(0, 12 - errors.length));
        const shown = [...errors, ...others];
        const mins = Math.round((Date.now() - since) / 60_000);
        const dur = mins >= 120 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
        openOverlay('away', `
          <header class="ov-head"><h2>${IC('moon')}Enquanto você estava fora</h2><span class="ov-sub">${dur}</span>
            <button type="button" class="icon-btn" data-ov-close aria-label="Fechar">${IC('x')}</button></header>
          ${stopped.length ? `<ul class="away-list away-stopped">${stopped.map((t) => `<li class="error">${IC('alert')}<span><b>Conta ${t.acc}</b> <i>${escapeHtml(t.why)}</i></span>${t.ts ? `<time>${t.sinceKill ? `último abate ${relTime(t.ts)}` : relTime(t.ts)}</time>` : ''}${t.reconnect ? `<button type="button" class="btn sm" data-away-reconnect="${t.acc}">Reconectar</button>` : ''}</li>`).join('')}</ul>` : ''}
          ${rows.length ? `<table class="away-table"><thead><tr><th>Conta</th><th class="away-st">Situação</th><th>XP</th><th>Lucro</th><th>Abates</th><th>Capturas</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : ''}
          ${resetAccs.length ? `<p class="hint-text">${escapeHtml(accountListLabel(resetAccs))}: sessão zerada no período, os números contam desde então.</p>` : ''}
          ${highlights.length ? `<ul class="away-list">${shown.map((h) => `<li class="${esc(h.cls)}">${IC(h.icon)}${h.html}${h.n > 1 ? `<b>×${h.n}</b>` : ''}<time>${relTime(h.ts)}</time></li>`).join('')}</ul>` : stopped.length ? '' : '<p class="hint-text">Nenhum evento especial no período.</p>'}
          <div class="away-cats" role="group" aria-label="O que destacar no resumo"><span>Destacar:</span>${AWAY_CATS.map(([k, label]) => `<label class="pill-chk"><input type="checkbox" data-away-cat="${k}"${cats[k] ? ' checked' : ''} /> ${label}</label>`).join('')}</div>
          <footer class="ov-foot"><button type="button" class="btn primary" data-ov-close>Beleza</button></footer>`);
        $('hubOverlay')?.querySelectorAll('[data-away-reconnect]').forEach((btn) => btn.addEventListener('click', () => {
            closeOverlay(false);
            void runAccountAction(Number(btn.dataset.awayReconnect), 'login-pokeidle');
        }));
        $('hubOverlay')?.querySelectorAll('[data-away-cat]').forEach((chk) => chk.addEventListener('change', () => {
            LS.set('nexo.awayCats', { ...awayCats(), [chk.dataset.awayCat]: chk.checked });
            showAwaySummary(since, base);
        }));
    }

    // ===== sobreposições (atalhos e resumo) =====
    let overlayReturnFocus = null;
    function openOverlay(name, html) {
        const prev = overlayReturnFocus || document.activeElement;
        closeOverlay(false);
        overlayReturnFocus = prev && prev !== document.body ? prev : null;
        const ov = document.createElement('div');
        ov.className = `overlay ov-${name}`;
        ov.id = 'hubOverlay';
        ov.innerHTML = `<div class="ov-card" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
        ov.addEventListener('click', (ev) => {
            if (ev.target === ov || ev.target.closest('[data-ov-close]')) closeOverlay();
        });
        document.body.append(ov);
        ov.querySelector('.ov-card').focus();
    }
    function closeOverlay(restoreFocus = true) {
        const ov = $('hubOverlay');
        if (!ov) return;
        ov.remove();
        if (restoreFocus && overlayReturnFocus?.isConnected) {
            try { overlayReturnFocus.focus(); } catch { /* ignore */ }
        }
        overlayReturnFocus = null;
    }
    const SHORTCUTS = [
        ['1 a 4', 'Escolher a conta'],
        ['S', 'Painel + Jogo'], ['G', 'Grade com as telas dos jogos'], ['P', 'Painel da conta'], ['C', 'Resumo das contas'],
        ['[  ]', 'Aba anterior / próxima'],
        ['A', 'Fixar ou soltar a Atividade ao lado'], ['B', 'Abrir as notificações'], ['H', 'Mini-HUD sempre visível'],
        ['M', 'Mutar ou ligar o som do jogo da conta'], ['?', 'Esta lista'], ['Esc', 'Fechar menus e janelas'],
    ];
    async function copyDiagnostics() {
        setPopover('more', false);
        let text = '';
        try { text = await window.pokeHub.getDiagnostics(); } catch { /* avisa abaixo */ }
        if (!text) {
            showToast({ kind: 'error', title: 'Diagnóstico', text: 'Não foi possível montar o diagnóstico. Tente de novo.' });
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            showToast({ kind: 'ok', title: 'Diagnóstico', text: 'Diagnóstico copiado. Cole na conversa em que pediu ajuda.' });
        } catch {
            showToast({ kind: 'error', title: 'Diagnóstico', text: 'Não foi possível copiar para a área de transferência.' });
        }
    }
    function showShortcuts() {
        setPopover('more', false);
        openOverlay('kbd', `
          <header class="ov-head"><h2>${IC('keyboard')}Atalhos do teclado</h2>
            <button type="button" class="icon-btn" data-ov-close aria-label="Fechar">${IC('x')}</button></header>
          <dl class="kbd-list">${SHORTCUTS.map(([k, d]) => `<div><dt>${k.split(/\s+a\s+|\s{2}/).map((x) => `<kbd>${escapeHtml(x.trim())}</kbd>`).join(k.includes(' a ') ? ' a ' : ' ')}</dt><dd>${escapeHtml(d)}</dd></div>`).join('')}</dl>
          <p class="hint-text">Os atalhos não funcionam enquanto você digita num campo.</p>`);
    }

    // ===== S2: menus do topo =====
    const POPOVERS = { bell: ['btnBell', 'bellPopover'], more: ['btnMore', 'moreMenu'] };
    function setPopover(name, open) {
        const [btnId, popId] = POPOVERS[name];
        const btn = $(btnId);
        const pop = $(popId);
        if (!btn || !pop) return;
        const wasOpen = !pop.classList.contains('hidden');
        pop.classList.toggle('hidden', !open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (name === 'bell' && wasOpen && !open) onBellClosed();
        if (open) {
            for (const other of Object.keys(POPOVERS)) if (other !== name) setPopover(other, false);
            $('updatePopover')?.classList.add('hidden');
            $('pixPopover')?.classList.add('hidden');
            if (name === 'bell' && !wasOpen) {
                bellItems = collectAlerts();
                bellTab = pickBellTab();
                bellCfgOpen = false;
                lastBellSig = '';
                renderBell();
            }
            if (name === 'more') { syncMenuState(); renderLayoutSelect(); }
        }
    }
    // Cards de configuração da conta, na ordem em que aparecem. O grupo de cada um vem do
    // data-config-group no HTML (fonte única), então renomear um título não quebra o filtro.
    const CONFIG_CARDS = ['presets', 'gameAutos', 'huntControl', 'hunt', 'capture', 'prey', 'buy', 'daily', 'autoEvents', 'team', 'trainer', 'econ', 'utilities', 'auction', 'sniper', 'prices', 'advisor', 'lives', 'link'];
    const SETTINGS_SECTIONS = {
        appearance: { label: 'Aparência', account: 'Cor e brasão da conta', selectors: ['#settingsTheme', '#settingsAccent', '#settingsBackdrop'] },
        display: { label: 'Exibição', selectors: ['#settingsDisplay', '#settingsLayouts'] },
        notifications: { label: 'Notificações', selectors: ['#settingsToast', '#soundCard', '#settingsBellOptions'] },
        performance: { label: 'Desempenho e início', selectors: ['#settingsPerformance'] },
        'farm-alerts': { label: 'Alertas do farm', parent: 'notifications', account: true, selectors: ['#settingsFarmAlerts'] },
        automation: { label: 'Automação', account: true, selectors: ['#cfgScopeBar', ...CONFIG_CARDS.map((key) => `.card[data-card="${key}"]`)] },
        drops: { label: 'Drops e capturas', parent: 'notifications', account: true, selectors: ['#notifyPrefsBox'] },
        connections: { label: 'Contas e conexões', account: true, selectors: ['#settingsConnections', '#settingsMobile'] },
    };
    let settingsAccount = null;
    let settingsSection = 'automation';
    let settingsGroup = 'farm';
    let settingsMounted = [];
    let settingsReturnFocus = null;

    function restoreSettingsContent() {
        for (const [node, anchor, wasHidden, wasHiddenAttr, collapsed, condensed, wasCardOff, wasAutoCatHidden] of settingsMounted) {
            anchor.replaceWith(node);
            node.classList.toggle('hidden', wasHidden);
            node.classList.remove('settings-mounted');
            node.classList.toggle('is-collapsed', Boolean(collapsed));
            node.classList.toggle('is-resumo', Boolean(condensed));
            node.classList.toggle('card-off', Boolean(wasCardOff));
            node.classList.toggle('auto-cat-hidden', Boolean(wasAutoCatHidden));
            node.hidden = wasHiddenAttr;
        }
        settingsMounted = [];
    }

    function refreshSettingsAccount() {
        const selector = $('automationSettingsAccount');
        const options = ACCOUNTS.map((acc) => [accountLabel(acc), String(acc)]);
        const sig = JSON.stringify(options);
        if (selector.dataset.options !== sig) {
            selector.replaceChildren(...options.map(([label, value]) => new Option(label, value)));
            selector.dataset.options = sig;
        }
        selector.value = String(editingAccount());
    }

    function showSettingsSection(section, group = settingsGroup) {
        if (!Object.hasOwn(SETTINGS_SECTIONS, section)) return;
        const body = $('automationSettingsBody');
        restoreSettingsContent();
        const info = SETTINGS_SECTIONS[section];
        const nodes = info.selectors.map((selector) => document.querySelector(selector)).filter(Boolean);
        if (section === 'notifications') {
            const prefs = $('notifyPrefsBox');
            const anchor = document.createComment('Preferências da conta');
            prefs.before(anchor);
            settingsMounted.push([prefs, anchor, prefs.classList.contains('hidden'), prefs.hidden]);
            $('settingsParking').append(prefs);
        }
        for (const node of nodes) {
            const anchor = document.createComment('Configurações');
            node.before(anchor);
            settingsMounted.push([node, anchor, node.classList.contains('hidden'), node.hidden,
                node.classList.contains('is-collapsed'), node.classList.contains('is-resumo'),
                node.classList.contains('card-off'), node.classList.contains('auto-cat-hidden')]);
            node.classList.remove('hidden', 'is-collapsed', 'is-resumo', 'card-off', 'auto-cat-hidden');
            node.hidden = false;
            node.classList.add('settings-mounted');
            body.append(node);
        }
        settingsSection = section;
        settingsGroup = group;
        const navSection = info.parent || section;
        $('settingsSectionTitle').textContent = SETTINGS_SECTIONS[navSection].label;
        $('settingsAccountLabel').textContent = typeof info.account === 'string' ? info.account : 'Editar conta';
        $('automationSettingsAccount').parentElement.hidden = !info.account;
        $('settingsAppScope').hidden = Boolean(info.account);
        $('settingsGroups').hidden = section !== 'automation';
        $('settingsAlertGroups').hidden = navSection !== 'notifications';
        for (const button of document.querySelectorAll('[data-settings-tab]')) {
            const current = button.closest('.settings-nav') ? navSection : section;
            if (button.dataset.settingsTab === current) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        }
        if (section === 'automation') {
            for (const card of body.querySelectorAll('.card[data-config-group]')) card.hidden = card.dataset.configGroup !== group;
        }
        for (const button of document.querySelectorAll('[data-settings-group]')) {
            button.setAttribute('aria-pressed', String(button.dataset.settingsGroup === group));
        }
        body.dataset.configGroup = section === 'automation' ? group : '';
        $('settingsResults').hidden = true;
        body.hidden = false;
        body.scrollTop = 0;
        if (section === 'notifications') renderSettingsBellOptions();
        if (section === 'display') renderLayoutSelect();
        if (section === 'performance') void window.nexoSyncPerformance?.();
        if (section === 'connections') void refreshMobileSyncState();
        syncMenuState();
        renderAccountSettings();
        renderConfigCards();
        refreshSettingsAccount();
        renderScope();
    }

    const normalizeSettingsSearch = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
    // O texto do label sem as opções do select que vive dentro dele ("Priorizar ovo", não "Priorizar ovo ShinyP4P3").
    function settingLabelText(label) {
        const copy = (label.querySelector('.toggle-copy span') || label).cloneNode(true);
        for (const control of copy.querySelectorAll('select, input, button')) control.remove();
        return copy.textContent.replace(/\s+/g, ' ').trim();
    }
    function settingsSearchEntries() {
        const entries = [];
        for (const [section, { label, selectors }] of Object.entries(SETTINGS_SECTIONS)) {
            for (const selector of selectors) {
                const node = document.querySelector(selector);
                if (!node) continue;
                const heading = node.querySelector('h3, .menu-label, .alert-ev-name');
                if (heading) entries.push({ section, label: heading.textContent.trim(), context: label, target: heading });
                for (const field of node.querySelectorAll('input:not([type="hidden"]):not([type="password"]), select, button:not(.card-tool):not(.tip), label[for]')) {
                    if (field.matches('label') || field.closest('.field.hidden, .inline-dialog')) continue;
                    const parentToggle = hiddenSettingToggle(field);
                    if (section === 'notifications' && field.closest('#notifyPrefsBox')) continue;
                    const fieldLabel = Array.from(field.labels || []).map(settingLabelText).join(' ');
                    const ownLabel = fieldLabel || field.getAttribute('aria-label') || field.textContent.trim() || field.getAttribute('title');
                    if (!ownLabel) continue;
                    // "Shiny" sozinho não diz do que se trata: o nome do grupo entra na busca e no resultado.
                    const group = field.closest('[role="group"][aria-label]');
                    const labelText = group && node.contains(group) ? `${group.getAttribute('aria-label')}: ${ownLabel}` : ownLabel;
                    const context = [label, field.closest('[data-sound-event]')?.querySelector('.alert-ev-name, b')?.textContent?.trim(), field.getAttribute('title'), field.closest('.toggle-item, .field, .col-focus-row')?.textContent, field.closest('.tip-row')?.querySelector('.tip')?.dataset.tip].filter(Boolean).join(' ');
                    entries.push({ section, label: labelText, context, target: parentToggle || field, needs: parentToggle && settingLabelText(parentToggle.labels[0]) });
                }
            }
        }
        return entries;
    }
    function settingsResultPath({ section, target, needs }) {
        const tr = (text) => window.nexoI18n?.t(text) || text;
        const { label, parent } = SETTINGS_SECTIONS[section];
        const group = section === 'automation' ? target.closest('[data-config-group]')?.dataset.configGroup : '';
        const child = group ? document.querySelector(`[data-settings-group="${group}"]`)?.textContent.trim() : '';
        const card = section === 'automation' ? target.closest('.card')?.querySelector('h3')?.textContent.trim() : '';
        const path = [parent && SETTINGS_SECTIONS[parent].label, label, child, card !== child && card].filter(Boolean).map(tr).join(' › ');
        return needs ? `${path} · ${tr('Ligue antes:')} ${tr(needs)}` : path;
    }
    let shownSettingResults = [];
    function searchSettings() {
        const query = normalizeSettingsSearch($('settingsSearch').value);
        const host = $('settingsResults');
        if (!query) {
            showSettingsSection(settingsSection);
            return;
        }
        const words = query.split(' ').filter((word) => !['de', 'da', 'do', 'e'].includes(word));
        // Nome da opção pesa mais que a explicação: frase inteira primeiro, depois quantas palavras aparecem no nome
        const score = (item) => {
            const text = normalizeSettingsSearch(item.label);
            return (text.includes(query) ? words.length : 0) + words.filter((word) => text.includes(word)).length;
        };
        shownSettingResults = settingsSearchEntries().filter((item) => {
            const text = normalizeSettingsSearch(item.label + ' ' + item.context);
            return words.every((word) => text.includes(word));
        }).sort((a, b) => score(b) - score(a)).slice(0, 24);
        const buttons = shownSettingResults.map((item, index) => {
            const button = document.createElement('button');
            const title = document.createElement('strong');
            const section = document.createElement('span');
            button.type = 'button';
            button.className = 'settings-result';
            button.dataset.settingsResult = String(index);
            title.textContent = item.label;
            section.textContent = settingsResultPath(item);
            button.append(title, section);
            return button;
        });
        host.replaceChildren(...buttons);
        if (!buttons.length) host.textContent = 'Nenhuma configuração encontrada. Tente uma palavra só, como "poção" ou "som".';
        $('settingsSectionTitle').textContent = 'Resultados da busca';
        $('automationSettingsBody').hidden = true;
        $('settingsGroups').hidden = true;
        $('settingsAlertGroups').hidden = true;
        $('automationSettingsAccount').parentElement.hidden = true;
        $('settingsAppScope').hidden = true;
        for (const button of document.querySelectorAll('.settings-nav [aria-current]')) button.removeAttribute('aria-current');
        host.hidden = false;
    }

    function focusSetting(item, block = 'nearest') {
        const group = item.target.closest('[data-config-group]')?.dataset.configGroup || (item.section === 'automation' ? 'farm' : settingsGroup);
        $('settingsSearch').value = '';
        showSettingsSection(item.section, group);
        const detail = item.target.closest('details');
        if (detail) detail.open = true;
        if (!item.target.matches('button, input, select')) item.target.tabIndex = -1;
        item.target.focus({ focusVisible: true });
        item.target.scrollIntoView?.({ block });
    }
    function selectSettingsResult(index) {
        const item = shownSettingResults[index];
        if (item) focusSetting(item);
    }

    // Opção escondida por um interruptor desligado: quem recebe o foco é o interruptor que a mostra.
    function hiddenSettingToggle(field) {
        const needed = $(field.closest('[data-needs]')?.dataset.needs || '');
        return field.closest('.dep-block')?.previousElementSibling?.querySelector('input:not(:checked)')
            || (needed && !needed.checked ? needed : null);
    }
    // Abre Configurações já na opção de id `target`, na aba e no grupo onde ela está.
    function openSettingAt(target, account = activeAccount, trigger = document.activeElement) {
        const field = $(target);
        const holds = ([, { selectors }]) => selectors.some((selector) => document.querySelector(selector)?.contains(field));
        const section = field && (field.closest('#notifyPrefsBox') ? 'drops' : Object.entries(SETTINGS_SECTIONS).find(holds)?.[0]);
        openSettings(section || 'automation', account, trigger);
        if (!section || !$('automationSettings')?.open) return;
        const control = hiddenSettingToggle(field) || field;
        focusSetting({ section, target: control }, 'center');
        // O foco dado por clique não mostra o anel do teclado: a moldura fica até a pessoa sair da opção
        const row = control.closest('.toggle-item, .field') || control;
        row.classList.add('setting-found');
        control.addEventListener('blur', () => row.classList.remove('setting-found'), { once: true });
    }

    // ===== Dicas: um recurso desligado por vez, só na Visão geral =====
    // A dica é escolhida quando a conta é aberta e não é trocada na frente da pessoa: dispensada ou resolvida,
    // a linha some e a próxima só aparece na próxima abertura da conta.
    const TIPS_OFF_KEY = 'nexo.featureTipsOff';
    const TIPS_DISMISSED_KEY = 'nexo.featureTipsDismissed';
    const TIP_COST = { gold: 'Usa gold', gemas: 'Usa gemas', orbs: 'Usa orbs' };
    let tipPick = { acc: 0, tip: null, done: false };
    const dismissedTips = () => LS.getObj(TIPS_DISMISSED_KEY);
    const dismissedTipsOf = (map, acc) => (Array.isArray(map[acc]) ? map[acc].map(String) : []);
    function renderFeatureTip() {
        const host = $('featureTip');
        if (!host || POPOUT) return;
        if (tipPick.acc !== activeAccount) tipPick = { acc: activeAccount, tip: null, done: false };
        const list = snapshots[activeAccount]?.featureTips;
        // Sem a lista (conta fora do ar, por exemplo) fica como está, para a linha não ir e voltar.
        if (!tipPick.done && Array.isArray(list)) {
            if (tipPick.tip) {
                tipPick.tip = list.find((tip) => tip?.id === tipPick.tip.id) || null;
                tipPick.done = !tipPick.tip;
            } else if (list.length && !LS.get(TIPS_OFF_KEY, false)) {
                const gone = dismissedTipsOf(dismissedTips(), activeAccount);
                tipPick.tip = list.find((tip) => tip?.id && (tip.text || tip.title) && !gone.includes(String(tip.id))) || null;
            }
        }
        const { tip } = tipPick;
        if (tip) {
            // O texto continua o título ("As poções estão acabando. Elas não duram mais uma hora."); o ponto vem do CSS
            const title = tip.text && tip.title ? String(tip.title) : '';
            setText($('featureTipTitle'), title);
            if ($('featureTipTitle').hidden !== !title) $('featureTipTitle').hidden = !title;
            setText($('featureTipText'), String(tip.text || tip.title));
            const cost = Object.hasOwn(TIP_COST, tip.cost) ? TIP_COST[tip.cost] : '';
            setText($('featureTipCost'), cost);
            if ($('featureTipCost').hidden !== !cost) $('featureTipCost').hidden = !cost;
        }
        if (host.hidden !== !tip) host.hidden = !tip;
    }
    function syncTipSettings() {
        const toggle = $('cFeatureTips');
        if (!toggle) return;
        toggle.checked = !LS.get(TIPS_OFF_KEY, false);
        $('btnRestoreTips').disabled = !Object.values(dismissedTips()).some((ids) => Array.isArray(ids) && ids.length);
    }
    function setupFeatureTips() {
        const reopenTip = () => {
            tipPick = { acc: 0, tip: null, done: false };
            syncTipSettings();
            renderFeatureTip();
        };
        $('btnFeatureTipSee')?.addEventListener('click', (ev) => {
            if (tipPick.tip) openSettingAt(String(tipPick.tip.target || ''), tipPick.acc, ev.currentTarget);
        });
        $('btnFeatureTipDismiss')?.addEventListener('click', () => {
            if (!tipPick.tip) return;
            const map = dismissedTips();
            LS.set(TIPS_DISMISSED_KEY, { ...map, [tipPick.acc]: [...new Set([...dismissedTipsOf(map, tipPick.acc), String(tipPick.tip.id)])] });
            tipPick = { acc: tipPick.acc, tip: null, done: true };
            renderFeatureTip();
            syncTipSettings();
        });
        $('cFeatureTips')?.addEventListener('change', (ev) => {
            LS.set(TIPS_OFF_KEY, !ev.target.checked);
            reopenTip();
        });
        $('btnRestoreTips')?.addEventListener('click', () => {
            LS.set(TIPS_DISMISSED_KEY, {});
            reopenTip();
        });
        syncTipSettings();
    }

    function resetConnectionImports() {
        for (const id of ['importLiveBox', 'importSessBox']) $(id).classList.add('hidden');
        for (const id of ['importLiveUniversal', 'importTwTok', 'importKkTok', 'importSessInput']) {
            if ($(id)) $(id).value = '';
        }
    }

    function openSettings(section = 'automation', account = activeAccount, trigger = document.activeElement) {
        const dialog = $('automationSettings');
        if (!dialog || dialog.open || POPOUT) return;
        void flushSave(activeAccount);
        setPopover('more', false);
        setPopover('bell', false);
        settingsReturnFocus = trigger;
        settingsAccount = ACCOUNTS.includes(Number(account)) ? Number(account) : activeAccount;
        if (settingsAccount !== activeAccount) resetConnectionImports();
        $('settingsSearch').value = '';
        restoreDockCards();
        dialog.showModal();
        const targetSection = section === 'accent' ? 'appearance' : section;
        showSettingsSection(Object.hasOwn(SETTINGS_SECTIONS, targetSection) ? targetSection : 'automation', 'farm');
        $('settingsSearch').focus();
    }

    function renderSettingsBellOptions() {
        const host = $('settingsBellOptions');
        const markup = cfgHtml(true);
        if (host.dataset.sig === markup) return;
        host.dataset.sig = markup;
        host.innerHTML = markup;
    }

    function setupAutomationSettings() {
        const dialog = $('automationSettings');
        if (!dialog || POPOUT) return;
        renderSettingsBellOptions();
        setupFeatureTips();
        document.addEventListener('click', (ev) => {
            const trigger = ev.target.closest('[data-open-settings]');
            if (trigger) openSettings(trigger.dataset.openSettings, trigger.dataset.settingsAccount || activeAccount, trigger);
        });
        dialog.addEventListener('click', (ev) => {
            const sectionButton = ev.target.closest('[data-settings-tab]');
            if (sectionButton) {
                $('settingsSearch').value = '';
                showSettingsSection(sectionButton.dataset.settingsTab);
            }
            const groupButton = ev.target.closest('[data-settings-group]');
            if (groupButton) showSettingsSection('automation', groupButton.dataset.settingsGroup);
            const result = ev.target.closest('[data-settings-result]');
            if (result) selectSettingsResult(Number(result.dataset.settingsResult));
            if (ev.target.closest('#btnSettingsMobile')) {
                dialog.close();
                $('btnMobileSync')?.click();
            }
        });
        $('automationSettingsAccount').addEventListener('change', (ev) => {
            void flushSave();
            settingsAccount = Number(ev.target.value);
            resetConnectionImports();
            renderAccountSettings();
            renderConfigCards();
            renderScope();
            syncMenuState();
        });
        $('settingsSearch').addEventListener('input', searchSettings);
        $('settingsSearch').addEventListener('keydown', (ev) => {
            if (ev.key !== 'Enter' || $('settingsResults').hidden) return;
            ev.preventDefault();
            selectSettingsResult(0);
        });
        dialog.addEventListener('close', () => {
            void flushSave();
            restoreSettingsContent();
            applyCards();
            if (settingsAccount !== activeAccount) resetConnectionImports();
            settingsAccount = null;
            buildDock();
            renderAccountSettings();
            renderConfigCards();
            renderScope();
            syncMenuState();
            if (!settingsReturnFocus?.getClientRects().length) $('btnSettings')?.focus();
            else settingsReturnFocus.focus();
            settingsReturnFocus = null;
        });
    }
    let miniHudOpen = false;
    function syncAppearancePicker(group, key, selected) {
        const buttons = [...(group?.querySelectorAll('[role="radio"]') || [])];
        const tabStop = buttons.find((button) => button.dataset[key] === selected) || buttons[0];
        for (const button of buttons) {
            const active = button.dataset[key] === selected;
            button.setAttribute('aria-checked', String(active));
            button.tabIndex = button === tabStop ? 0 : -1;
        }
    }
    function wireAppearancePickerKeys(group, selector) {
        group?.addEventListener('keydown', (event) => {
            const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
            if (!direction && event.key !== 'Home' && event.key !== 'End') return;
            const buttons = [...group.querySelectorAll(selector)];
            const current = buttons.indexOf(event.target);
            if (current < 0) return;
            const next = event.key === 'Home' ? buttons[0] : event.key === 'End' ? buttons.at(-1)
                : buttons[(current + direction + buttons.length) % buttons.length];
            event.preventDefault();
            next.click();
            next.focus();
        });
    }
    function syncMenuState() {
        const lang = window.nexoI18n?.getLang?.() || 'pt-BR';
        document.querySelectorAll('[data-lang-pick]').forEach((b) => b.setAttribute('aria-checked', b.dataset.langPick === lang ? 'true' : 'false'));
        const theme = window.nexoIcons?.getTheme() || 'marinho';
        const accent = window.nexoIcons?.accountAccent?.(editingAccount()) || window.nexoIcons?.getAccent() || 'azul';
        syncAppearancePicker($('themeSwatches'), 'themePick', theme);
        const fx = window.nexoIcons?.getFx?.() || 'on';
        if ($('fxMode') && $('fxMode').value !== fx) $('fxMode').value = fx;
        const font = window.nexoIcons?.getFont?.() || 'pixel';
        if ($('fontMode') && $('fontMode').value !== font) $('fontMode').value = font;
        const fontScale = window.nexoIcons?.getFontScale?.() || 'padrao';
        if ($('fontScale') && $('fontScale').value !== fontScale) $('fontScale').value = fontScale;
        const fontWeight = window.nexoIcons?.getFontWeight?.() || 'regular';
        if ($('fontWeight') && $('fontWeight').value !== fontWeight) $('fontWeight').value = fontWeight;
        const uiDensity = window.nexoIcons?.getUiDensity?.() || 'padrao';
        if ($('uiDensity') && $('uiDensity').value !== uiDensity) $('uiDensity').value = uiDensity;
        const bg = window.nexoIcons?.getBackdrop?.() || 'liso';
        const bgPick = window.nexoIcons?.getBackdropPick?.() || bg;
        for (const group of document.querySelectorAll('#settingsBackdrop .bg-grid')) {
            syncAppearancePicker(group, 'bgPick', bgPick);
        }
        $('bgCustom')?.classList.toggle('hidden', bg !== 'custom');
        $('bgIntSeg')?.classList.toggle('hidden', bg === 'liso');
        const bgi = window.nexoIcons?.getBackdropIntensity?.() || 'medio';
        document.querySelectorAll('[data-bgint-pick]').forEach((b) => b.setAttribute('aria-checked', b.dataset.bgintPick === bgi ? 'true' : 'false'));
        const cus = window.nexoIcons?.getBackdropCustom?.();
        if (cus) {
            if ($('bgC1') && document.activeElement !== $('bgC1')) $('bgC1').value = cus.c1;
            if ($('bgC2') && document.activeElement !== $('bgC2')) $('bgC2').value = cus.c2;
            if ($('bgElem')) $('bgElem').value = cus.elem;
        }
        const accountAccentField = $('accentSwatches');
        if (accountAccentField) {
            accountAccentField.value = accent;
            accountAccentField.parentElement.dataset.accColor = accent;
        }
        const accentChipPreview = $('accentChipPreview');
        if (accentChipPreview) accentChipPreview.dataset.accColor = accent;
        syncAppearancePicker($('accentQuickSwatches'), 'accentQuick', accent);
        const crests = $('accountCrests');
        if (crests) {
            crests.dataset.accColor = accent;
            syncAppearancePicker(crests, 'crestPick', window.nexoIcons?.getAccountCrest?.(editingAccount()));
        }
        const notifOnly = Boolean(window.nexoIcons?.getAccentNotifOnly?.());
        const uiAccent = window.nexoIcons?.getUiAccent?.() || 'azul';
        const customField = $('uiAccentCustomField');
        if (customField) customField.hidden = !notifOnly || uiAccent !== 'custom';
        const customColor = window.nexoIcons?.getUiAccentCustom?.();
        if (customColor && $('uiAccentCustom')) {
            if (document.activeElement !== $('uiAccentCustom')) $('uiAccentCustom').value = customColor;
            $('uiAccentHex').textContent = customColor.toUpperCase();
        }
        const preview = $('appearancePreview');
        if (preview) {
            const account = editingAccount();
            preview.dataset.accColor = notifOnly ? uiAccent : accent;
            preview.dataset.theme = theme;
            preview.dataset.backdrop = bg;
            preview.dataset.bgPick = bgPick;
            preview.dataset.backdropIntensity = bgi;
            preview.dataset.fx = fx;
            $('appearancePreviewIdentity').dataset.acc = account;
            $('appearancePreviewIdentity').dataset.accColor = accent;
            $('appearancePreviewNick').textContent = accountNick(account);
        }
        if ($('chkAccentNotifOnly')) $('chkAccentNotifOnly').checked = notifOnly;
        $('btnAccentAll')?.classList.toggle('hidden', notifOnly);
        const interfaceAccentField = $('uiAccentSwatches');
        if (interfaceAccentField) {
            interfaceAccentField.value = notifOnly ? uiAccent : 'account';
            interfaceAccentField.parentElement.dataset.accColor = notifOnly ? uiAccent : accent;
        }
        const uiAccentChipPreview = $('uiAccentChipPreview');
        if (uiAccentChipPreview) uiAccentChipPreview.dataset.accColor = notifOnly ? uiAccent : accent;
        document.querySelectorAll('[data-hud-pos]').forEach((b) => b.setAttribute('aria-checked', b.dataset.hudPos === hudPos ? 'true' : 'false'));
        window.applyToastPosition?.();
        $('btnPinActivityMenu')?.setAttribute('aria-checked', activityPinned ? 'true' : 'false');
        $('btnPinActivity')?.setAttribute('aria-pressed', activityPinned ? 'true' : 'false');
        $('btnPinActivity')?.classList.toggle('active-toggle', activityPinned);
        $('btnMiniHud')?.setAttribute('aria-checked', miniHudOpen ? 'true' : 'false');
        const wvScale = window.nexoWvZoom?.getScale?.();
        document.querySelectorAll('[data-wv-scale]').forEach((b) => b.setAttribute('aria-checked', Number(b.dataset.wvScale) === wvScale ? 'true' : 'false'));
        const wvLayout = window.nexoWvZoom?.getLayout?.();
        document.querySelectorAll('[data-wv-layout]').forEach((b) => b.setAttribute('aria-checked', b.dataset.wvLayout === wvLayout ? 'true' : 'false'));
        $('btnAwake')?.setAttribute('aria-checked', $('btnAwake')?.classList.contains('active-toggle') ? 'true' : 'false');
    }
    async function toggleMiniHud() {
        if (!window.pokeHub.toggleMiniHud) return;
        miniHudOpen = await window.pokeHub.toggleMiniHud();
        syncMenuState();
    }

    // ===== S27: acessibilidade e atalhos =====
    let lastAriaPass = 0;
    function ensureAria(force = false) {
        const now = Date.now();
        if (!force && now - lastAriaPass < 10_000) return;
        lastAriaPass = now;
        document.querySelectorAll('button:not([aria-label])').forEach((b) => {
            if (b.textContent.trim()) return;
            const label = b.title || b.dataset.tip || '';
            if (label) b.setAttribute('aria-label', label);
        });
    }
    function isTyping(ev) {
        const t = ev.target;
        return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    }
    function onKey(ev) {
        if (ev.key === 'Escape' && tipPop && !tipPop.hidden && document.querySelector('dialog[open]')) {
            ev.preventDefault();
            hideTip();
            return;
        }
        if (document.querySelector('dialog[open]')) return;
        if (ev.key === 'Escape') {
            if ($('hubOverlay')) { closeOverlay(); return; }
            for (const name of Object.keys(POPOVERS)) setPopover(name, false);
            document.querySelectorAll('.top-popover:not(.hidden)').forEach((pop) => pop.classList.add('hidden'));
            const monMenu = $('monitorDisplay');
            if (monMenu?.open) monMenu.open = false;
            document.querySelectorAll('.card-move[open]').forEach((d) => { d.open = false; });
            hideTip();
            return;
        }
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) {
            const tab = ev.target?.closest?.('[role="tab"]');
            const list = tab?.closest?.('[role="tablist"]');
            if (tab && list) {
                const tabs = Array.from(list.querySelectorAll('[role="tab"]'))
                    .filter((t) => !t.disabled && !t.hidden && !t.classList.contains('hidden'));
                const idx = tabs.indexOf(tab);
                if (idx >= 0 && tabs.length > 1) {
                    ev.preventDefault();
                    let nextIdx = idx;
                    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                    else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                    else if (ev.key === 'Home') nextIdx = 0;
                    else if (ev.key === 'End') nextIdx = tabs.length - 1;
                    const next = tabs[nextIdx];
                    tabs.forEach((t) => { t.tabIndex = t === next ? 0 : -1; });
                    next.focus();
                    next.click();
                    return;
                }
            }
        }
        if (ev.ctrlKey || ev.altKey || ev.metaKey || isTyping(ev)) return;
        const k = ev.key;
        if (k === '?') { ev.preventDefault(); showShortcuts(); return; }
        if (POPOUT) return;
        if (/^[1-4]$/.test(k)) { flushSave(); selectAccount(Number(k)); return; }
        const lower = k.toLowerCase();
        const modes = { s: 'split', g: 'grid', p: 'panel-only', c: 'panels-grid' };
        if (modes[lower]) { setViewMode(modes[lower]); return; }
        if (lower === 'a') { setActivityPinned(!activityPinned); return; }
        if (lower === 'b') { setPopover('bell', $('bellPopover')?.classList.contains('hidden')); return; }
        if (lower === 'h') { void toggleMiniHud(); return; }
        if (lower === 'm' && webviews.has(activeAccount)) { setAccountMuted(activeAccount, !isAccountMuted(activeAccount)); return; }
        if (k === '[' || k === ']') {
            const cur = document.querySelector('.subtab.active')?.dataset.subtab || 'overview';
            const i = PANELS.indexOf(cur);
            setSubtab(PANELS[(i + (k === ']' ? 1 : PANELS.length - 1)) % PANELS.length]);
        }
    }

    // ===== S13: modo janela solta =====
    function setupPopout() {
        document.body.classList.add('is-popout');
        document.body.dataset.popout = POPOUT;
        const acc = Number(params.get('acc')) || 1;
        const bar = document.createElement('header');
        bar.className = 'popout-bar';
        bar.innerHTML = `<span class="popout-title">${IC(POPOUT === 'activity' ? 'activity' : 'panel')}${PANEL_LABEL[POPOUT] || 'Painel'}</span>
          <nav class="popout-accs" aria-label="Contas">${ACCOUNTS.map((a) => `<button type="button" class="popout-acc" data-pop-acc="${a}" aria-label="Conta ${a}">${a}</button>`).join('')}</nav>
          <button type="button" class="icon-btn" id="btnPopoutHome" title="Mostrar o Hub" aria-label="Mostrar o Hub">${IC('external')}</button>`;
        document.querySelector('.control-pane')?.prepend(bar);
        bar.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-pop-acc]');
            if (b) selectAccount(Number(b.dataset.popAcc));
            if (ev.target.closest('#btnPopoutHome')) void window.pokeHub.showMain?.(activeAccount);
        });
        const rawPopoutTitle = `${PANEL_LABEL[POPOUT] || 'Painel'} · Nexo PokeBot`;
        document.title = window.nexoI18n ? window.nexoI18n.t(rawPopoutTitle) : rawPopoutTitle;
        // mostra só o painel pedido
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${POPOUT}`));
        document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === POPOUT));
        if (acc !== activeAccount) selectAccount(acc);
    }
    function renderPopoutBar() {
        document.querySelectorAll('[data-pop-acc]').forEach((b) => {
            const a = Number(b.dataset.popAcc);
            b.classList.toggle('active', a === activeAccount);
            b.className = `popout-acc ${stateClass(a)}${a === activeAccount ? ' active' : ''}`;
            b.title = `Conta ${a} · ${nickOf(a)}`;
        });
    }

    // ===== S14: cartões das 4 contas mais completos =====
    function renderPcardsExtra() {
        if (viewMode !== 'panels-grid') return;
        for (const card of document.querySelectorAll('#panelsGrid .pcard')) {
            const acc = Number(card.dataset.acc);
            const hiddenSections = monitorHiddenFor(acc);
            const mh = hiddenSections.join(' ');
            if (card.dataset.monitorHidden !== mh) card.dataset.monitorHidden = mh;
            let extra = card.querySelector('.pcard-extra');
            if (!extra) {
                extra = document.createElement('div');
                extra.className = 'pcard-extra';
                extra.innerHTML = '<div class="pcard-sec-title">Eventos recentes</div><ul class="pcard-events" aria-label="Eventos recentes"></ul>';
                card.querySelector('.pcard-actions')?.after(extra);
                const panelBtn = card.querySelector('[data-pc-act="panel"]');
                if (panelBtn && !panelBtn.dataset.icon) { panelBtn.dataset.icon = 'panel'; window.nexoIcons?.hydrate(card); }
                const gameBtn = card.querySelector('[data-pc-act="game"]');
                if (gameBtn && !gameBtn.dataset.icon) { gameBtn.dataset.icon = 'gamepad'; window.nexoIcons?.hydrate(card); }
            }
            const list = hist[acc];
            const s = snapshots[acc] || {};
            const pGoldRate = Number(list[list.length - 1]?.goldRate ?? s.stats?.netGoldPerHour ?? 0);
            const pGoldTone = pGoldRate < 0 ? 'neg' : 'gold';
            const sparkSig = `${list.length}|${list[list.length - 1]?.t || 0}|${pGoldTone}|${document.documentElement.lang}`;
            const accColor = window.nexoIcons?.accountUiAccent?.(acc) || window.nexoIcons?.accountAccent?.(acc) || 'azul';
            const pLogs = s.logs || [];
            const pLivesSig = !hiddenSections.includes('buffs') && s.lives
                ? `${s.lives.hasTwitchToken ? 1 : 0}:${s.lives.hasKickToken ? 1 : 0}:${liveHoursSig(s.lives)}:${BUFF_KINDS.map(([k]) => `${Math.round(Number(s.lives.activeBonuses?.twitch?.[k] || 0))},${Math.round(Number(s.lives.activeBonuses?.kick?.[k] || 0))}`).join(';')}`
                : '';
            const extraSig = `${mh}|${sparkSig}|${pLivesSig}|${accColor}|${eventFilters[acc].join(',')}|${pLogs.length}|${pLogs[pLogs.length - 1]?.ts || 0}|${Math.floor(Date.now() / 30_000)}`;
            if (card.dataset.extraSig === extraSig) continue;
            card.dataset.extraSig = extraSig;
            if (!hiddenSections.includes('graphs')) {
                for (const [key, tone] of [['xpRate', 'xp'], ['goldRate', pGoldTone], ['capPerKill', 'catch']]) {
                    const spark = card.querySelector(`[data-pcard-spark="${key}"]`);
                    if (!spark || spark.dataset.sig === sparkSig) continue;
                    spark.dataset.sig = sparkSig;
                    spark.innerHTML = historySpark(list, key, tone);
                }
            }
            const buffRows = hiddenSections.includes('buffs') ? '' : flatBuffsHtml(acc, { mini: true });
            const anyBuff = BUFF_KINDS.some(([k]) => Number(s.lives?.activeBonuses?.twitch?.[k] || 0) > 0 || Number(s.lives?.activeBonuses?.kick?.[k] || 0) > 0);
            const buffs = buffRows && `<span class="pcard-buffs-lbl">${anyBuff ? 'Buffs das lives' : 'Sem buff das lives'}</span>${anyBuff ? buffRows : ''}`;
            const bbox = card.querySelector('.pcard-buffs');
            if (bbox) {
                if (bbox.hidden === Boolean(buffs)) bbox.hidden = !buffs;
                if (bbox.dataset.sig !== buffs) {
                    bbox.dataset.sig = buffs;
                    bbox.innerHTML = buffs;
                }
            }
            const evs = recentEvents(acc, 6);
            const ul = extra.querySelector('.pcard-events');
            const sig = `${accColor}|${eventFilters[acc].join(',')}|${evs.map((e) => e.id).join(',')}|${Math.floor(Date.now() / 30_000)}`;
            if (ul.dataset.sig !== sig) {
                ul.dataset.sig = sig;
                ul.tabIndex = evs.length ? 0 : -1;
                ul.innerHTML = evs.map((e) => {
                    const meta = classifyLogEntry(e);
                    return `<li class="ev ${esc(meta.vKind)}" data-acc="${acc}" data-acc-color="${esc(accColor)}">${IC(meta.icon)}<span class="ev-text">${evTextHtml(meta.cleanText)}</span><time>${relTime(e.ts)}</time></li>`;
                }).join('') || '<li class="ev empty">Sem eventos recentes</li>';
            }
        }
    }

    function fmtSumUptime(sec) {
        const sNum = Math.max(0, Math.floor(Number(sec) || 0));
        const h = Math.floor(sNum / 3600);
        const m = Math.floor((sNum % 3600) / 60);
        const sc = sNum % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}`;
    }

    let newestMonitorEvent = null;
    function highlightNewestMonitorEvent() {
        let newest = null;
        if (viewMode === 'grid' || viewMode === 'split') {
            for (const acc of viewMode === 'grid' ? ACCOUNTS : [activeAccount]) {
                if (monitorHiddenFor(acc).includes('events')) continue;
                const slot = $(`wv-slot-${acc}`);
                if (!slot || slot.classList.contains('grid-hidden')) continue;
                const box = $(`wv-summary-${acc}`);
                const hasSummary = box && !box.hidden;
                const row = hasSummary
                    ? box.querySelector('.wv-sum-events [data-event-time]')
                    : slot.querySelector('.wv-placeholder.has-live .sl-events [data-event-time]');
                if (row && Number(row.dataset.eventTime) > Number(newest?.dataset.eventTime || 0)) newest = row;
            }
        }
        if (newest === newestMonitorEvent) return;
        newestMonitorEvent?.classList.remove('ev-most-recent');
        newestMonitorEvent?.removeAttribute('aria-current');
        newestMonitorEvent = newest;
        newest?.classList.add('ev-most-recent');
        newest?.setAttribute('aria-current', 'true');
    }

    const MONITOR_EVENTS_H_KEY = 'nexo.monitorEventsH';
    const MONITOR_EVENTS_H_SIDE_KEY = 'nexo.monitorEventsH.side';
    const MONITOR_EVENTS_H_BOTTOM_KEY = 'nexo.monitorEventsH.bottom';
    function getMonitorEventsOrient(el = null) {
        const slot = el?.closest?.('.wv-slot')
            || $(`wv-slot-${activeAccount}`)
            || document.querySelector('.wv-slot[data-summary-effective-dock]')
            || document.querySelector('.wv-slot[data-summary-dock]');
        const dock = slot?.dataset?.summaryEffectiveDock || slot?.dataset?.summaryDock || document.documentElement.dataset.summaryDock || 'right';
        return dock === 'bottom' || dock === 'top' ? 'bottom' : 'side';
    }
    function monitorEventsKeyFor(orient) {
        return orient === 'bottom' ? MONITOR_EVENTS_H_BOTTOM_KEY : MONITOR_EVENTS_H_SIDE_KEY;
    }
    function readMonitorEventsHeight(orient = getMonitorEventsOrient()) {
        const scoped = LS.get(monitorEventsKeyFor(orient), null);
        if (scoped !== null && scoped !== undefined) return Number(scoped) || 0;
        return Number(LS.get(MONITOR_EVENTS_H_KEY, 0)) || 0;
    }
    let monitorEventsOrient = getMonitorEventsOrient();
    let monitorEventsH = readMonitorEventsHeight(monitorEventsOrient);
    function applyMonitorEventsHeight(px = null, orient = getMonitorEventsOrient()) {
        monitorEventsOrient = orient;
        const raw = px === null ? readMonitorEventsHeight(orient) : px;
        const v = Math.round(Number(raw) || 0);
        const root = document.documentElement;
        if (v >= 42) {
            monitorEventsH = v;
            root.dataset.eventsH = '1';
            root.style.setProperty('--monitor-events-h', `${v}px`);
        } else {
            monitorEventsH = 0;
            delete root.dataset.eventsH;
            root.style.removeProperty('--monitor-events-h');
        }
    }

    // ===== Quadros do resumo da conta: fecham com X, reorganizam arrastando e voltam pelo "Fechados" =====
    const SUM_TILE_DEFS = [
        ['xp', 'XP/h'], ['gold', 'Lucro/h'], ['catch', 'Capturas e Shinies'],
        ['kills', 'Abates'], ['drops', 'Drops raros'],
    ];
    const SUM_TILE_IDS = SUM_TILE_DEFS.map(([id]) => id);
    const sumTileLabel = (id) => SUM_TILE_DEFS.find(([k]) => k === id)?.[1] || id;
    function loadSumPrefs(raw) {
        const order = Array.isArray(raw?.order) ? raw.order.filter((id, i, a) => SUM_TILE_IDS.includes(id) && a.indexOf(id) === i) : [];
        for (const id of SUM_TILE_IDS) if (!order.includes(id)) order.push(id);
        const hidden = Array.isArray(raw?.hidden) ? raw.hidden.filter((id) => SUM_TILE_IDS.includes(id)) : [];
        return { order, hidden };
    }
    const previousTiles = LS.get('nexo.sumTiles', null);
    const savedTiles = LS.getObj('nexo.sumTilesByAccount');
    const tilesByAccount = Object.fromEntries(ACCOUNTS.map((acc) => [acc, loadSumPrefs(savedTiles?.[acc] ?? previousTiles)]));
    const sumPrefsFor = (acc) => tilesByAccount[acc];
    let sumEditAccount = null;
    let sumDrag = null;
    const saveSumPrefs = () => LS.set('nexo.sumTilesByAccount', tilesByAccount);

    function renderMonitorTilesMenu() {
        const box = $('monitorTilesOptions');
        if (!box) return;
        const sumPrefs = sumPrefsFor(activeAccount);
        const sumEdit = sumEditAccount === activeAccount;
        const hasDiff = sumPrefs.hidden.length > 0 || sumPrefs.order.some((id, i) => SUM_TILE_IDS[i] !== id);
        box.innerHTML = `<legend>Quadros do resumo</legend>
          <div class="monitor-tiles-actions">
            <button type="button" class="sum-tool${sumEdit ? ' on' : ''}" data-sum-act="edit" aria-pressed="${sumEdit}" title="Arraste os quadros para mudar a ordem">${sumEdit ? 'Concluir reorganização' : 'Reorganizar quadros'}</button>
            ${hasDiff ? '<button type="button" class="sum-tool" data-sum-act="reset" title="Voltar à ordem e aos quadros padrão">Padrão</button>' : ''}
          </div>
          <div class="monitor-tiles-grid">${sumPrefs.order.map((id) => {
              const checked = !sumPrefs.hidden.includes(id);
              return `<label><input type="checkbox" data-sum-tile-toggle="${id}"${checked ? ' checked' : ''} /> ${esc(sumTileLabel(id))}</label>`;
          }).join('')}</div>`;
    }

    function sumDropsInfo(dr, st) {
        const featured = Array.isArray(dr?.featured) ? dr.featured : [];
        const rareHits = featured
            .filter((d) => Number(d.qty || 0) > 0 && d.rare !== false)
            .sort((a, b) => Number(b.qty || 0) - Number(a.qty || 0));
        const fallbackHits = rareHits.length
            ? rareHits
            : featured.filter((d) => Number(d.qty || 0) > 0).sort((a, b) => Number(b.qty || 0) - Number(a.qty || 0));
        const rareTotal = Number(dr?.rareCount || 0) || rareHits.reduce((sum, d) => sum + Number(d.qty || 0), 0);
        const uptimeH = Number(st?.uptimeSec || 0) > 0 ? (Number(st.uptimeSec) / 3600) : 0;
        const rarePerHour = uptimeH >= 0.05 && rareTotal > 0 ? (rareTotal / uptimeH) : 0;
        const rateTxt = rarePerHour > 0
            ? `${(rarePerHour >= 10 ? Math.round(rarePerHour) : rarePerHour.toFixed(1)).toString().replace('.', ',')}/h`
            : '';
        const focusShort = dr?.focus === 'outland' ? 'Outland' : (dr?.focus === 'boss' ? 'Boss' : (dr?.focus === 'unova' ? 'Unova' : ''));
        const tipLines = [
            `Drops raros na sessão: ${fmtNum(rareTotal)}${rateTxt ? ` (${rateTxt})` : ''}.`,
            dr?.focusLabel ? `Foco do mapa: ${dr.focusLabel}.` : '',
            ...fallbackHits.slice(0, 6).map((d) => {
                const extra = [
                    d.perHour > 0 ? `${String(Number(d.perHour).toFixed(1)).replace('.', ',')}/h` : '',
                    typeof d.bagQty === 'number' ? `bolsa: ${fmtNum(d.bagQty)}` : '',
                    d.lastTime ? `último ${d.lastTime}` : '',
                ].filter(Boolean).join(' · ');
                return `${d.name} x${fmtNum(d.qty)}${extra ? ` (${extra})` : ''}`;
            }),
        ].filter(Boolean);
        return { rareHits, fallbackHits, rareTotal, rateTxt, focusShort, tipLines };
    }

    function dropChipTip(d) {
        return [
            `${d.name}: x${fmtNum(d.qty)} na sessão`,
            d.perHour > 0 ? `${String(Number(d.perHour).toFixed(1)).replace('.', ',')}/h` : '',
            typeof d.bagQty === 'number' ? `bolsa: ${fmtNum(d.bagQty)}` : '',
            d.lastTime ? `último ${d.lastTime}` : '',
        ].filter(Boolean).join(' · ');
    }

    function sumTileHtml(id, c) {
        const { acc, st, hd, graphs, killsPerMin } = c;
        const sumEdit = sumEditAccount === acc;
        const m = c.m || hd?.m || normalizeMetrics(st);
        const top = (icon, text, extra = '') => `<div class="hero-top"><span class="hero-lbl">${IC(icon)}${text}</span>${extra}</div>`;
        const graph = (key, tone) => (graphs ? historySpark(hd.list, key, tone) : '');
        const avgKill = Number(st.avgKillSec || 0) > 0 ? `${String(st.avgKillSec).replace('.', ',')}s` : '-';
        let tone = id;
        let title = '';
        let body = '';
        if (id === 'xp') {
            const xpVal = rateText(st, m.xpPerHour, fmtCompact);
            const xpTrVal = fmtCompact(st.xpTrainerPerHour);
            const showTrXp = Number(st.xpTrainerPerHour || 0) > 0;
            title = `XP do Pokémon por hora desde o início da sessão. Treinador: +${fmtCompact(st.xpTrainerGained || 0)} (${xpTrVal}/h).`;
            body = top('zap', 'XP/h', `${trendHtml(trendOf(acc, 'xpRate'))}<span class="hero-meta" title="XP total ganho na sessão">Total <b data-sum-sub="total">${fmtCompact(st.xpGained)}</b></span>`)
                + `<div class="hero-main"><span class="hero-val" data-sum-val>${xpVal}</span>${showTrXp ? `<span class="hero-sub" title="XP do treinador por hora">${IC('user', 'sub-ico')}<span data-sum-sub="trainer">${xpTrVal}/h</span></span>` : ''}</div>`
                + graph('xpRate', 'xp');
        } else if (id === 'gold') {
            tone = `gold ${m.netGoldPerHour < 0 ? 'neg' : 'pos'}`;
            title = `Gold ganho menos o gasto em itens, por hora. Bruto: +${fmtCompact(st.goldGained || 0)} · Gasto: ${fmtCompact(st.spentGold || 0)}.`;
            body = top('coins', 'Lucro/h', `${trendHtml(trendOf(acc, 'goldRate'))}<span class="hero-meta">${goldSessHtml(st)}</span>`)
                + `<div class="hero-main"><span class="hero-val" data-sum-val>${rateText(st, m.netGoldPerHour, signed)}</span>${Number(st.spentGold || 0) > 0 ? `<span class="hero-sub" title="Gasto em itens na sessão">-${IC('coins', 'sub-ico')}<span data-sum-sub="spent">${fmtCompact(st.spentGold)}</span></span>` : ''}</div>`
                + graph('goldRate', m.netGoldPerHour < 0 ? 'neg' : 'gold');
        } else if (id === 'catch') {
            title = `Capturas na sessão e taxa por abate (${hd.capPctTxt}).${hd.timePerCapTxt ? ` Tempo por captura: ${hd.timePerCapTxt}.` : ''}`;
            const sprites = hd.own.map((o) => {
                const dex = resolvePokemonSpriteDex(o.speciesId, o.name, o.spriteDex);
                const url = pokemonSpriteUrl(o.speciesId, true, dex, o.name);
                return url ? `<img src="${url}" data-sprite-dex="${dex}" data-sprite-shiny="1" alt="${esc(o.name)}" title="${esc(o.name)} · ${relTime(o.ts)}" loading="lazy" />` : '';
            }).join('');
            if (hd.missed) tone = 'catch has-miss';
            title += ` Shinies: ${m.shiniesCaptured} capturados de ${m.shiniesSeen} vistos.`;
            const shSeen = m.shiniesSeen;
            const shCap = m.shiniesCaptured;
            const shPct = shSeen > 0 ? Math.round((shCap / shSeen) * 100) : 0;
            const missBadge = hd.missed ? `<span class="sum-shiny-miss" title="${hd.missed} escap${hd.missed > 1 ? 'aram' : 'ou'}">!</span>` : '';
            const shinyProgress = `<span class="sum-bar shiny${shSeen === 0 ? ' is-zero' : ''}" aria-hidden="true"><i data-sum-sub="sh-bar" style="width:${Math.max(0, Math.min(100, shPct)).toFixed(1)}%"></i></span>`;
            const shinyStatus = `<span class="sum-shiny-inline${shCap > 0 || shSeen > 0 ? ' has-shiny' : ''}" title="Shinies: ${shCap} capturados · ${shSeen} vistos">${sprites ? `<span class="sum-shiny-sprites">${sprites}</span>` : ''}${IC('sparkles')}<b data-sum-sub="sh-cap">${shCap}</b><span data-sum-sub="sh-seen">/${shSeen}</span>${missBadge}${shinyProgress}</span>`;
            const captureStatus = hd.caps > 0 ? hd.timePerCapTxt : (m.kills > 0 ? 'sem capturas ainda' : '');
            const throwStatus = hd.selectiveThrow ? (hd.balls === 0 ? 'sem arremessar' : `${fmtCompact(hd.balls)} bolas`) : '';
            const capSub = [captureStatus, throwStatus].filter(Boolean).join(' · ');
            body = `<div class="sum-split sum-split-compact">`
                + top('pokeball', 'Capturas', `<span class="hero-meta"><b data-sum-sub="cap-pct">${hd.capPctTxt}</b>${hd.capPerHour > 0 ? `<span data-sum-sub="cap-rate"> · ${fmtCompact(hd.capPerHour)}/h</span>` : ''}</span>`)
                + `<div class="hero-main"><span class="hero-val" data-sum-val>${fmtCompact(hd.caps)}</span>${capSub ? `<span class="hero-sub" data-sum-sub="cap-sub">${capSub}</span>` : ''}${shinyStatus}</div>`
                + graph('capPerKill', 'catch')
                + `</div>`;
        } else if (id === 'kills') {
            const killsPerHour = killsPerMin > 0 ? Math.round(killsPerMin * 60) : 0;
            title = `Abates na sessão${avgKill !== '-' ? ` · média de ${avgKill} por abate` : ''}${killsPerHour > 0 ? ` · média de ${fmtCompact(killsPerHour)} abates/h` : ''}.`;
            const pace = [
                killsPerMin > 0 ? `${killsPerMin.toFixed(1).replace('.', ',')}/min` : '',
                avgKill !== '-' ? avgKill : '',
            ].filter(Boolean).join(' · ');
            body = top('swords', 'Abates', `<span class="hero-meta">${killsPerHour > 0 ? `<b data-sum-sub="kills-rate">${fmtCompact(killsPerHour)}/h</b>` : ''}</span>`)
                + `<div class="hero-main"><span class="hero-val" data-sum-val>${fmtNum(m.kills)}</span><span class="hero-sub" data-sum-sub="kills-pace">${pace || 'aguardando'}</span></div>`
                + graph('killRate', 'kills');
        } else if (id === 'drops') {
            const dr = c.drops || {};
            const { fallbackHits, rareTotal, rateTxt, focusShort, tipLines } = c.dropsInfo || sumDropsInfo(dr, st);
            tone = `drops${rareTotal > 0 ? ' has-drops' : ''}${dr.focus === 'outland' ? ' is-outland' : ''}`;
            title = tipLines.join('\n');
            const focusTag = focusShort ? `<span class="sum-drop-focus ${esc(dr.focus)}">${esc(focusShort)}</span>` : '';
            const metaParts = [focusTag, rateTxt ? `<b data-sum-sub="drops-rate">${rateTxt}</b>` : ''].filter(Boolean).join('');
            const chipsHtml = fallbackHits.length
                ? `<div class="sum-drop-chips">${fallbackHits.slice(0, 4).map((d) => `<span class="sum-drop-chip" data-drop-key="${esc(d.key)}" title="${esc(dropChipTip(d))}">${esc(d.name)} <b data-sum-sub="drop-qty">x${fmtNum(d.qty)}</b></span>`).join('')}</div>`
                : `<span class="hero-sub">${focusShort === 'Outland' ? 'aguardando drops raros' : 'sem drops raros ainda'}</span>`;
            body = top('gift', 'Drops raros', metaParts ? `<span class="hero-meta">${metaParts}</span>` : '')
                + `<div class="hero-main sum-drops-main"><span class="hero-val" data-sum-val>${fmtNum(rareTotal)}</span>${chipsHtml}</div>`;
        }
        return `<div class="hero sum-tile ${tone}" data-sum-tile="${id}"${sumEdit ? ' draggable="true"' : ''}${title ? ` title="${esc(title)}"` : ''}>`
            + `${body}<button type="button" class="sum-x" data-sum-act="hide" data-sum-id="${id}" title="Fechar este quadro" aria-label="Fechar o quadro ${esc(sumTileLabel(id))}">×</button></div>`;
    }

    function sumPanelHtml(c) {
        const sumPrefs = sumPrefsFor(c.acc);
        const sumEdit = sumEditAccount === c.acc;
        const visible = sumPrefs.order.filter((id) => !sumPrefs.hidden.includes(id));
        const closed = sumPrefs.order.filter((id) => sumPrefs.hidden.includes(id));
        const editBar = sumEdit
            ? `<div class="sum-edit-bar">
                <span class="sum-edit-hint">Arraste os quadros</span>
                <button type="button" class="sum-tool on" data-sum-act="edit" aria-pressed="true">Concluir</button>
                <button type="button" class="sum-tool" data-sum-act="reset" title="Voltar à ordem e aos quadros padrão">Padrão</button>
              </div>
              ${closed.length ? `<div class="sum-closed"><span>Fechados:</span>${closed.map((id) => `<button type="button" data-sum-act="show" data-sum-id="${id}" title="Trazer o quadro de volta">+ ${esc(sumTileLabel(id))}</button>`).join('')}</div>` : ''}`
            : '';
        return `<div class="sum-tilebox${sumEdit ? ' editing' : ''}" data-monitor-block="kpis">
          ${editBar}
          <div class="sum-tiles" data-sum-count="${visible.length}">${visible.map((id) => sumTileHtml(id, c)).join('') || '<div class="sum-empty">Todos os quadros estão ocultos. Reative em Exibir.</div>'}</div>
        </div>`;
    }

    document.addEventListener('click', (ev) => {
        const a = ev.target.closest?.('[data-sum-act]');
        if (!a) return;
        ev.preventDefault();
        const act = a.dataset.sumAct;
        const id = a.dataset.sumId;
        const acc = Number(a.closest('.wv-slot')?.dataset.slot) || activeAccount;
        const sumPrefs = sumPrefsFor(acc);
        if (act === 'hide' && id) { if (!sumPrefs.hidden.includes(id)) sumPrefs.hidden = [...sumPrefs.hidden, id]; }
        else if (act === 'show' && id) sumPrefs.hidden = sumPrefs.hidden.filter((x) => x !== id);
        else if (act === 'reset') {
            const targets = !a.closest('.wv-slot') ? targetAccountsForDisplay() : [acc];
            for (const t of targets) tilesByAccount[t] = loadSumPrefs(null);
        }
        else if (act === 'edit') {
            sumEditAccount = sumEditAccount === acc ? null : acc;
            if (sumEditAccount === acc && a.closest('#monitorDisplay')) {
                const menu = $('monitorDisplay');
                if (menu) menu.open = false;
            }
        } else if (act === 'graphs') {
            setMonitorSection(acc, 'graphs', monitorHiddenFor(acc).includes('graphs'));
            return;
        } else return;
        saveSumPrefs();
        renderMonitorTilesMenu();
        renderWvSummaries();
    });
    document.addEventListener('dragstart', (ev) => {
        const t = ev.target.closest?.('.sum-tile');
        const acc = Number(t?.closest('.wv-slot')?.dataset.slot);
        if (!t || acc !== sumEditAccount) return;
        sumDrag = { acc, id: t.dataset.sumTile };
        ev.dataTransfer.effectAllowed = 'move';
        try { ev.dataTransfer.setData('text/plain', sumDrag.id); } catch { /* ignore */ }
        t.classList.add('dragging');
    });
    document.addEventListener('dragover', (ev) => {
        if (!sumDrag) return;
        const t = ev.target.closest?.('.sum-tile');
        if (!t || Number(t.closest('.wv-slot')?.dataset.slot) !== sumDrag.acc) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('.sum-tile.drop-target').forEach((el) => { if (el !== t) el.classList.remove('drop-target'); });
        if (t.dataset.sumTile !== sumDrag.id) t.classList.add('drop-target');
    });
    document.addEventListener('drop', (ev) => {
        if (!sumDrag) return;
        const t = ev.target.closest?.('.sum-tile');
        if (!t || Number(t.closest('.wv-slot')?.dataset.slot) !== sumDrag.acc) return;
        ev.preventDefault();
        const to = t.dataset.sumTile;
        if (!to || to === sumDrag.id) return;
        const sumPrefs = sumPrefsFor(sumDrag.acc);
        const toIdx = sumPrefs.order.indexOf(to);
        const order = sumPrefs.order.filter((x) => x !== sumDrag.id);
        order.splice(toIdx, 0, sumDrag.id); // arrastar para frente cai depois do alvo, para trás cai antes
        sumPrefs.order = order;
        saveSumPrefs();
    });
    document.addEventListener('dragend', () => {
        if (!sumDrag) return;
        sumDrag = null;
        document.querySelectorAll('.sum-tile.dragging, .sum-tile.drop-target').forEach((el) => el.classList.remove('dragging', 'drop-target'));
        for (const acc of ACCOUNTS) { const b = $(`wv-summary-${acc}`); if (b) { delete b.dataset.sig; delete b.dataset.fastSig; } }
        renderMonitorTilesMenu();
        renderWvSummaries();
    });

    function wvSummaryVisible(acc, box) {
        if (!box || box.hidden) return false;
        if (viewMode === 'grid') return slotVisibleInGrid(acc);
        if (viewMode === 'split') return acc === activeAccount && !$(`wv-slot-${acc}`)?.hidden;
        return false;
    }

    function setElText(el, txt) {
        if (!el || el.textContent === txt) return;
        if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) {
            el.firstChild.nodeValue = txt;
        } else {
            el.textContent = txt;
        }
    }

    function setElTitle(el, txt) {
        if (el && el.title !== txt) el.title = txt;
    }

    function updateSparkSlot(host, list, key, tone, sparkSig) {
        if (!host) return;
        const slotKey = `${key}|${tone}|${sparkSig}`;
        if (host.dataset.sparkSig === slotKey) return;
        host.dataset.sparkSig = slotKey;
        const nextHtml = historySpark(list, key, tone);
        if (host.__lastSparkHtml === nextHtml) return;
        host.__lastSparkHtml = nextHtml;
        const curSvg = host.querySelector('.spark');
        if (curSvg) {
            curSvg.outerHTML = nextHtml;
        } else {
            host.insertAdjacentHTML('beforeend', nextHtml);
        }
    }

    function updateSummaryInPlace(box, content, d) {
        const {
            st, pk, pct, hpColor, xpPct, uptimeTxt, hpTip, xpTip,
            m, hd, dropsInfo, profitH, killsPerMin, capPctStr, cPace,
            topDropTxt, compactRareTotal, hitDrops, dropsTileVisible,
            showPvp, pvpPr, pvpMon, pvpTip, density, showKpis,
            list, listSig, showGraphs, graphs, buffs,
        } = d;
        for (const up of box.querySelectorAll('[data-sum-uptime]')) {
            setElText(up, uptimeTxt);
        }
        const fastDataSig = [
            pct, hpColor, xpPct === null ? '' : xpPct.toFixed(1),
            st.xpGained, m.xpPerHour, st.xpTrainerPerHour,
            st.netGold, st.goldGained, st.spentGold, profitH,
            m.captures, m.kills, m.shiniesCaptured, m.shiniesSeen,
            st.avgKillSec, killsPerMin, cPace, capPctStr,
            compactRareTotal, topDropTxt,
            dropsInfo.rareTotal, dropsInfo.rateTxt,
            pvpPr, pvpMon?.games || 0, pvpMon?.wins || 0, pvpMon?.losses || 0, pvpMon?.netPr || 0,
            density === 'full' ? buffs : '',
            listSig,
        ].join('|');
        if (box.dataset.lastDataSig === fastDataSig) return;
        box.dataset.lastDataSig = fastDataSig;
        if (density === 'full' && buffs) {
            const buffsEl = content.querySelector('.wv-sum-buffs');
            if (buffsEl && buffsEl.__lastHtml !== buffs) {
                buffsEl.__lastHtml = buffs;
                buffsEl.innerHTML = buffs;
            }
        }
        if (graphs && listSig && box.dataset.sparkSig !== listSig) {
            box.dataset.sparkSig = listSig;
            const goldTone = profitH < 0 ? 'neg' : 'gold';
            if (density === 'full' && showKpis) {
                updateSparkSlot(content.querySelector('[data-sum-tile="xp"]'), list, 'xpRate', 'xp', listSig);
                updateSparkSlot(content.querySelector('[data-sum-tile="gold"]'), list, 'goldRate', goldTone, listSig);
                updateSparkSlot(content.querySelector('[data-sum-tile="catch"] .sum-split'), list, 'capPerKill', 'catch', listSig);
                updateSparkSlot(content.querySelector('[data-sum-tile="kills"]'), list, 'killRate', 'kills', listSig);
            } else if (density === 'compact' && showKpis) {
                updateSparkSlot(content.querySelector('[data-sum-compact-tile="xp"] dd'), list, 'xpRate', 'xp', listSig);
                updateSparkSlot(content.querySelector('[data-sum-compact-tile="gold"] dd'), list, 'goldRate', goldTone, listSig);
                updateSparkSlot(content.querySelector('[data-sum-compact-tile="catch"] dd'), list, 'capPerKill', 'catch', listSig);
            }
        } else if (showGraphs && !showKpis && listSig && box.dataset.sparkSig !== listSig) {
            box.dataset.sparkSig = listSig;
            const chartsEl = content.querySelector('.monitor-charts');
            if (chartsEl) {
                const nextCharts = accountChartsHtml(list, profitH);
                if (chartsEl.__lastHtml !== nextCharts) {
                    chartsEl.__lastHtml = nextCharts;
                    chartsEl.innerHTML = nextCharts;
                }
            }
        }
        const hpRow = content.querySelector('[data-sum-hp-row]');
        setElTitle(hpRow, hpTip);
        const hpBar = content.querySelector('[data-sum-hp-bar]');
        if (hpBar) {
            const hpW = `${pct}%`;
            if (hpBar.style.width !== hpW) hpBar.style.width = hpW;
            if (hpBar.style.background !== hpColor) hpBar.style.background = hpColor;
        }
        setElText(content.querySelector('[data-sum-hp-pct]'), pk ? `${pct}%` : '-');
        if (xpPct !== null) {
            setElTitle(content.querySelector('[data-sum-xp-row]'), xpTip);
            const xpBar = content.querySelector('[data-sum-xp-bar]');
            const xpW = `${xpPct.toFixed(1)}%`;
            if (xpBar && xpBar.style.width !== xpW) xpBar.style.width = xpW;
            setElText(content.querySelector('[data-sum-xp-pct]'), `${Math.round(xpPct)}%`);
        }

        if (showPvp) {
            const pvpEl = content.querySelector('.wv-sum-pvp');
            if (pvpEl) {
                setElTitle(pvpEl, pvpTip);
                if (pvpPr > 0) setElText(pvpEl.querySelector('.pvp-pr'), `${fmtNum(pvpPr)} PR`);
                if (pvpMon?.games > 0) {
                    const recent = (pvpMon.recent || []).map((win) => win ? 'Vitória' : 'Derrota').join(', ');
                    const net = Number(pvpMon.netPr || 0);
                    setElTitle(pvpEl.querySelector('.pvp-score'), `${recent ? `Últimas partidas: ${recent}. ` : ''}Saldo: ${net >= 0 ? '+' : ''}${Math.round(net)} PR`);
                    setElText(pvpEl.querySelector('.pvp-w'), fmtNum(pvpMon.wins));
                    setElText(pvpEl.querySelector('.pvp-l'), fmtNum(pvpMon.losses));
                }
            }
        }

        if (density === 'full' && !dropsTileVisible && hitDrops.length) {
            setElText(content.querySelector('.wv-sum-drops'), `Drops: ${hitDrops.map((item) => `${item.name} x${item.qty}`).join(' · ')}`);
        }

        const cXp = content.querySelector('[data-sum-compact-tile="xp"]');
        if (cXp) setElText(cXp.querySelector('[data-sum-val]'), rateText(st, m.xpPerHour, fmtCompact));
        const cGold = content.querySelector('[data-sum-compact-tile="gold"]');
        if (cGold) setElText(cGold.querySelector('[data-sum-val]'), rateText(st, profitH, signed));
        const cCatch = content.querySelector('[data-sum-compact-tile="catch"]');
        if (cCatch) {
            setElText(cCatch.querySelector('[data-sum-val]'), `${fmtNum(m.captures)}${capPctStr !== '-' ? ` (${capPctStr})` : ''}`);
            setElText(cCatch.querySelector('[data-sum-sub="sh-cap"]'), fmtNum(m.shiniesCaptured));
        }
        const cKills = content.querySelector('[data-sum-compact-tile="kills"]');
        if (cKills) {
            setElText(cKills.querySelector('[data-sum-val]'), fmtNum(m.kills));
            setElText(cKills.querySelector('[data-sum-sub="kills-pace"]'), cPace);
        }
        const cDrops = content.querySelector('[data-sum-compact-tile="drops"]');
        if (cDrops) {
            setElText(cDrops.querySelector('[data-sum-val]'), fmtNum(compactRareTotal));
            setElText(cDrops.querySelector('[data-sum-sub="drops-top"]'), topDropTxt);
        }

        if (density !== 'full' || !showKpis) return;

        const xpTile = content.querySelector('[data-sum-tile="xp"]');
        if (xpTile) {
            const xpTrVal = fmtCompact(st.xpTrainerPerHour);
            setElTitle(xpTile, `XP do Pokémon por hora desde o início da sessão. Treinador: +${fmtCompact(st.xpTrainerGained || 0)} (${xpTrVal}/h).`);
            setElText(xpTile.querySelector('[data-sum-sub="total"]'), fmtCompact(st.xpGained));
            setElText(xpTile.querySelector('[data-sum-val]'), rateText(st, m.xpPerHour, fmtCompact));
            setElText(xpTile.querySelector('[data-sum-sub="trainer"]'), `${xpTrVal}/h`);
        }

        const goldTile = content.querySelector('[data-sum-tile="gold"]');
        if (goldTile) {
            const net = Number(st?.netGold ?? st?.goldGained ?? 0);
            setElTitle(goldTile, `Gold ganho menos o gasto em itens, por hora. Bruto: +${fmtCompact(st.goldGained || 0)} · Gasto: ${fmtCompact(st.spentGold || 0)}.`);
            setElText(goldTile.querySelector('[data-sum-sub="gold-sign"]'), net < 0 ? '-' : '+');
            setElText(goldTile.querySelector('[data-sum-sub="gold-net"]'), fmtCompact(Math.abs(net)));
            setElText(goldTile.querySelector('[data-sum-val]'), rateText(st, profitH, signed));
            setElText(goldTile.querySelector('[data-sum-sub="spent"]'), fmtCompact(st.spentGold));
        }

        const catchTile = content.querySelector('[data-sum-tile="catch"]');
        if (catchTile && hd) {
            const shSeen = m.shiniesSeen;
            const shCap = m.shiniesCaptured;
            const shPct = shSeen > 0 ? Math.round((shCap / shSeen) * 100) : 0;
            const captureStatus = hd.caps > 0 ? hd.timePerCapTxt : (m.kills > 0 ? 'sem capturas ainda' : '');
            const throwStatus = hd.selectiveThrow ? (hd.balls === 0 ? 'sem arremessar' : `${fmtCompact(hd.balls)} bolas`) : '';
            const capSub = [captureStatus, throwStatus].filter(Boolean).join(' · ');
            setElTitle(catchTile, `Capturas na sessão e taxa por abate (${hd.capPctTxt}).${hd.timePerCapTxt ? ` Tempo por captura: ${hd.timePerCapTxt}.` : ''} Shinies: ${shCap} capturados de ${shSeen} vistos.`);
            setElText(catchTile.querySelector('[data-sum-sub="cap-pct"]'), hd.capPctTxt);
            setElText(catchTile.querySelector('[data-sum-sub="cap-rate"]'), hd.capPerHour > 0 ? ` · ${fmtCompact(hd.capPerHour)}/h` : '');
            setElText(catchTile.querySelector('[data-sum-val]'), fmtCompact(hd.caps));
            setElText(catchTile.querySelector('[data-sum-sub="cap-sub"]'), capSub);
            setElTitle(catchTile.querySelector('.sum-shiny-inline'), `Shinies: ${shCap} capturados · ${shSeen} vistos`);
            setElText(catchTile.querySelector('[data-sum-sub="sh-cap"]'), String(shCap));
            setElText(catchTile.querySelector('[data-sum-sub="sh-seen"]'), `/${shSeen}`);
            if (hd.missed) setElTitle(catchTile.querySelector('.sum-shiny-miss'), `${hd.missed} escap${hd.missed > 1 ? 'aram' : 'ou'}`);
            const shBar = catchTile.querySelector('[data-sum-sub="sh-bar"]');
            const shPctW = `${Math.max(0, Math.min(100, shPct)).toFixed(1)}%`;
            if (shBar && shBar.style.width !== shPctW) shBar.style.width = shPctW;
        }

        const killsTile = content.querySelector('[data-sum-tile="kills"]');
        if (killsTile) {
            const avgKill = Number(st.avgKillSec || 0) > 0 ? `${String(st.avgKillSec).replace('.', ',')}s` : '-';
            const killsPerHour = killsPerMin > 0 ? Math.round(killsPerMin * 60) : 0;
            const pace = [
                killsPerMin > 0 ? `${killsPerMin.toFixed(1).replace('.', ',')}/min` : '',
                avgKill !== '-' ? avgKill : '',
            ].filter(Boolean).join(' · ');
            setElTitle(killsTile, `Abates na sessão${avgKill !== '-' ? ` · média de ${avgKill} por abate` : ''}${killsPerHour > 0 ? ` · média de ${fmtCompact(killsPerHour)} abates/h` : ''}.`);
            setElText(killsTile.querySelector('[data-sum-sub="kills-rate"]'), killsPerHour > 0 ? `${fmtCompact(killsPerHour)}/h` : '');
            setElText(killsTile.querySelector('[data-sum-val]'), fmtNum(m.kills));
            setElText(killsTile.querySelector('[data-sum-sub="kills-pace"]'), pace || 'aguardando');
        }

        const dropsTile = content.querySelector('[data-sum-tile="drops"]');
        if (dropsTile) {
            setElTitle(dropsTile, dropsInfo.tipLines.join('\n'));
            setElText(dropsTile.querySelector('[data-sum-sub="drops-rate"]'), dropsInfo.rateTxt);
            setElText(dropsTile.querySelector('[data-sum-val]'), fmtNum(dropsInfo.rareTotal));
            const byKey = new Map(dropsInfo.fallbackHits.slice(0, 4).map((item) => [String(item.key), item]));
            for (const chip of dropsTile.querySelectorAll('.sum-drop-chip')) {
                const item = byKey.get(chip.dataset.dropKey);
                if (!item) continue;
                setElTitle(chip, dropChipTip(item));
                setElText(chip.querySelector('[data-sum-sub="drop-qty"]'), `x${fmtNum(item.qty)}`);
            }
        }
    }

    function renderWvSummaries() {
        if (sumDrag) return; // redesenhar no meio do arraste cancela o arraste
        if (viewMode !== 'grid' && viewMode !== 'split') return;
        const nextOrient = getMonitorEventsOrient();
        if (nextOrient !== monitorEventsOrient) applyMonitorEventsHeight(null, nextOrient);
        for (const acc of ACCOUNTS) {
            const box = $(`wv-summary-${acc}`);
            if (!wvSummaryVisible(acc, box)) continue;
            const hiddenSections = monitorHiddenFor(acc);
            if (hiddenSections.length === MONITOR_SECTIONS.length) continue;
            const sumPrefs = sumPrefsFor(acc);
            const sumEdit = sumEditAccount === acc;
            const s = snapshots[acc] || {};
            const st = s.stats || {};
            const pk = s.activePokemon;
            const list = hist[acc] || [];
            const curDock = box.closest('.wv-slot')?.dataset?.summaryEffectiveDock || box.closest('.wv-slot')?.dataset?.summaryDock || 'right';
            const density = box.dataset.sumDensity === 'full' ? 'full' : 'compact';
            const pvpm = s.gameIntel?.pvpMeta;
            const pvpMon = pvpm?.monitor;
            const pvpPr = Number(pvpm?.rankIntel?.pr || 0);
            const pvpQueued = Boolean(pvpMon?.queued || pvpm?.rankIntel?.inQueue);
            const pvpQueueCfg = Boolean(s.config?.pvpQueueEnabled);
            const autoTeam = pvpm?.autoTeamStatus;
            const logs = s.logs || [];
            const accColor = window.nexoIcons?.accountUiAccent?.(acc) || window.nexoIcons?.accountAccent?.(acc) || 'azul';

            let content = box.querySelector('.monitor-summary');
            if (!content) {
                box.innerHTML = `<div class="monitor-summary-frame"><div class="monitor-summary"></div>
                  <div class="monitor-events-resizer" data-events-resize="${acc}" data-monitor-block="events" role="separator" aria-orientation="horizontal" title="Arraste para regular a altura dos eventos (duplo clique restaura)"></div>
                  <div class="monitor-events" data-monitor-block="events"><div class="monitor-events-space"><ul class="wv-sum-events" tabindex="0" aria-label="Eventos recentes"></ul></div></div></div>`;
                content = box.querySelector('.monitor-summary');
                delete box.dataset.sig;
                delete box.dataset.fastSig;
            }

            const fastLivesSig = density === 'full' && s.lives
                ? `${s.lives.hasTwitchToken ? 1 : 0}:${s.lives.hasKickToken ? 1 : 0}:${liveHoursSig(s.lives)}:${BUFF_KINDS.map(([k]) => `${Math.round(Number(s.lives.activeBonuses?.twitch?.[k] || 0))},${Math.round(Number(s.lives.activeBonuses?.kick?.[k] || 0))}`).join(';')}`
                : '';
            const fastDropsSig = density === 'full'
                ? (s.drops?.featured || []).map((d) => `${d.key}:${d.qty}`).join(',')
                : '';
            const fastInv = density === 'full' ? inventoryTotals(s) : null;
            const fastSig = [
                curDock, density, hiddenSections.join(','), sumPrefs.order.join(','), sumPrefs.hidden.join(','), sumEdit ? 1 : 0,
                document.documentElement.lang, accColor,
                s.status || '', s.trainer?.huntName || '',
                st.uptimeSec, st.xpPerHour, st.netGoldPerHour, st.goldGained, st.netGold, st.spentGold, st.xpGained, st.xpTrainerPerHour,
                st.kills, st.captures, st.shiniesCaptured, st.shiniesSeen, st.avgKillSec, st.killsPerMin, st.ballsThrown, st.ballsPerCapture,
                pk?.speciesId, pk?.shiny ? 1 : 0, pk?.name, pk?.level, pk?.hpPercent, pk?.hp, pk?.maxHp, pk?.xp, pk?.maxXp, pk?.spriteDex,
                list.length, list[list.length - 1]?.t || 0,
                logs.length, logs[logs.length - 1]?.ts || 0, eventFilters[acc].join(','),
                autoTeam ? `${autoTeam.phase || ''}:${(autoTeam.members || []).map((x) => `${x.name}:${x.power}`).join(',')}` : '',
                fastLivesSig, fastDropsSig,
                density === 'full' ? `${s.collection?.mode || ''}:${s.collection?.topCatch?.loaded || ''}:${s.collection?.topCatch?.count || ''}:${s.collection?.targetName || ''}:${s.config?.farmObjective || ''}:${s.config?.huntGuideMetric || ''}:${fastInv.balls}:${fastInv.potions}:${fastInv.revives}:${pvpQueued ? 1 : 0}:${pvpQueueCfg ? 1 : 0}:${pvpPr}:${pvpMon?.rankLabel || ''}:${pvpMon?.games || 0}:${pvpMon?.wins || 0}:${pvpMon?.losses || 0}:${pvpMon?.netPr || 0}:${(pvpMon?.recent || []).join('')}` : '',
            ].join('|');
            if (box.dataset.fastSig === fastSig) continue;
            box.dataset.fastSig = fastSig;

            const m = normalizeMetrics(st);
            const dr = s.drops || {};
            const hitDrops = (dr.featured || []).filter((d) => d.qty > 0).slice(0, 3);
            const evs = hiddenSections.includes('events') ? [] : recentEvents(acc, 12);
            // No resumo cada fonte vai numa linha ("Kick 3h 56m" / "Twitch 4h 49m"): cabe em coluna estreita sem cortar.
            const buffs = flatBuffsHtml(acc, { mini: true });
            const profitH = m.netGoldPerHour;
            const pct = pk ? Math.max(0, Math.min(100, Number(pk.hpPercent) || 0)) : 0;
            // XP do Pokémon ativo: lida da tela do jogo embutido (renderer.js); sem a barra, some.
            const xpd = activePokemonXp(acc, pk);
            const xpPct = xpd && Number.isFinite(xpd.pct) ? Math.max(0, Math.min(100, xpd.pct)) : null;
            const hpColor = pct > 55 ? 'var(--green)' : pct > 25 ? 'var(--amber)' : 'var(--red)';
            const pkDex = pk ? resolvePokemonSpriteDex(pk.speciesId, pk.name, pk.spriteDex) : 0;
            const url = pkDex > 0 ? pokemonSpriteUrl(pk.speciesId, Boolean(pk.shiny), pkDex, pk.name) : '';
            const showGraphs = !hiddenSections.includes('graphs');
            const showKpis = !hiddenSections.includes('kpis');
            const graphs = showGraphs && showKpis;
            const hd = density === 'full' ? heroData(acc) : null;
            const hasPvpData = Boolean(pvpQueued || pvpPr > 0 || pvpMon?.rankLabel || pvpMon?.games > 0 || pvpQueueCfg);
            const showPvp = density === 'full' && hasPvpData;
            const killsPerMin = Number(st.uptimeSec || 0) > 0 ? (m.kills / (Number(st.uptimeSec) / 60)) : m.killsPerMin;
            const dropsInfo = sumDropsInfo(dr, st);
            const dropsTileVisible = showKpis && !sumPrefs.hidden.includes('drops');
            const capPctStr = m.kills > 0 ? `${String(Number(m.capturePerKillPct.toFixed(1))).replace('.', ',')}%` : '-';
            const cPace = [
                killsPerMin > 0 ? `${killsPerMin.toFixed(1).replace('.', ',')}/min` : '',
                Number(st.avgKillSec || 0) > 0 ? `${String(st.avgKillSec).replace('.', ',')}s` : '',
            ].filter(Boolean).join(' · ');
            const compactRareTotal = Number(dr.rareCount || 0) || hitDrops.filter((d) => d.rare !== false).reduce((sum, d) => sum + Number(d.qty || 0), 0);
            const topDropTxt = hitDrops.slice(0, 2).map((d) => `${d.name} x${fmtNum(d.qty)}`).join(' · ');
            const pvpTip = showPvp ? pvpStripTooltip({
                rankLabel: pvpMon?.rankLabel,
                pr: pvpPr,
                mon: pvpMon,
                queued: pvpQueued,
                queueCfg: pvpQueueCfg,
            }) : '';

            const eventsList = box.querySelector('.wv-sum-events');
            const eventsSig = `${accColor}|${eventFilters[acc].join(',')}|${evs.map((e) => `${e.id}:${e.ts}`).join(',')}`;
            if (eventsList.dataset.sig !== eventsSig) {
                eventsList.dataset.sig = eventsSig;
                eventsList.innerHTML = evs.map((e) => monitorEventHtml(acc, accColor, e, true)).join('') || '<li class="ev empty">Nenhum evento dos tipos selecionados.</li>';
            }

            const listSig = `${list.length}:${list[list.length - 1]?.t || 0}`;
            const sig = [
                acc, curDock, density, showGraphs, showKpis,
                Boolean(pk), pk?.speciesId, pk?.shiny ? 1 : 0, pk?.name, pk?.level, pk?.spriteDex, xpPct !== null,
                rateAvailable(st),
                Number(st.xpTrainerPerHour || 0) > 0,
                profitH < 0,
                Number(st.spentGold || 0) > 0,
                killsPerMin > 0,
                Boolean(cPace),
                compactRareTotal > 0,
                Boolean(topDropTxt),
                dr.focus || '',
                dropsInfo.rareTotal > 0,
                Boolean(dropsInfo.rateTxt),
                dropsInfo.fallbackHits.slice(0, 4).map((d) => d.key).join(','),
                dropsTileVisible ? '' : hitDrops.map((d) => d.key).join(','),
                density === 'full' ? Boolean(buffs) : false,
                hiddenSections.includes('poke'),
                hd ? [
                    hd.own.map((o) => `${o.speciesId}:${o.name}:${o.spriteDex}:${o.ts}`).join(','),
                    hd.missed > 0 ? 1 : 0,
                    m.shiniesSeen === 0 ? 1 : 0,
                    (m.shiniesCaptured > 0 || m.shiniesSeen > 0) ? 1 : 0,
                    hd.capPerHour > 0 ? 1 : 0,
                    Boolean(hd.caps > 0 ? hd.timePerCapTxt : (m.kills > 0 ? 'sem capturas ainda' : '')) || Boolean(hd.selectiveThrow) ? 1 : 0,
                ].join(':') : '',
                showPvp,
                sumPrefs.order.join(','), sumPrefs.hidden.join(','),
                density === 'full' ? (sumEdit ? 1 : 0) : 0,
                showPvp ? [pvpQueued ? 1 : 0, pvpQueueCfg ? 1 : 0, pvpPr > 0 ? 1 : 0, pvpMon?.rankLabel || '', pvpMon?.games > 0 ? 1 : 0, (pvpMon?.recent || []).join('')].join(':') : '',
            ].join('|');
            const uptimeTxt = fmtSumUptime(st.uptimeSec);
            const hpTip = pk ? `${fmtNum(pk.hp)} / ${fmtNum(pk.maxHp)} HP (${pct}%)` : '';
            const xpTip = xpPct === null ? '' : (xpd.max > 0 ? `${fmtNum(xpd.cur)} / ${fmtNum(xpd.max)} XP (${Math.round(xpPct)}%)` : `XP ${Math.round(xpPct)}%`);
            // Tempo ativo, HP, XP, buffs, graficos e contadores de sessao mudam em alta frequencia: atualizados in-place quando a estrutura nao muda.
            if (box.dataset.sig === sig) {
                updateSummaryInPlace(box, content, {
                    st, pk, pct, hpColor, xpPct, uptimeTxt, hpTip, xpTip,
                    m, hd, dropsInfo, profitH, killsPerMin, capPctStr, cPace,
                    topDropTxt, compactRareTotal, hitDrops, dropsTileVisible,
                    showPvp, pvpPr, pvpMon, pvpTip, density, showKpis,
                    list, listSig, showGraphs, graphs, buffs,
                });
                continue;
            }
            box.dataset.sig = sig;
            box.dataset.sparkSig = listSig;
            delete box.dataset.lastDataSig;


            const buffsSection = buffs
                ? `<div class="pcard-buffs wv-sum-buffs" data-monitor-block="buffs">${buffs}</div>`
                : '';
            const buffsInPoke = density === 'full' && !hiddenSections.includes('poke');

            let pvpHtml = '';
            if (showPvp) {
                const recent = (pvpMon?.recent || []).map((win) => win ? 'Vitória' : 'Derrota').join(', ');
                const net = Number(pvpMon?.netPr || 0);
                const score = pvpMon?.games > 0
                    ? `<span class="pvp-score" title="${recent ? `Últimas partidas: ${recent}. ` : ''}Saldo: ${net >= 0 ? '+' : ''}${Math.round(net)} PR"><span class="pvp-w" aria-label="vitórias">${fmtNum(pvpMon.wins)}</span><span class="pvp-l" aria-label="derrotas">${fmtNum(pvpMon.losses)}</span></span>`
                    : '';
                const pill = pvpQueued
                    ? '<span class="pvp-pill on" title="Na fila"><span class="sr-only">Na fila</span></span>'
                    : (pvpQueueCfg
                        ? '<span class="pvp-pill wait" title="Aguardando fila"><span class="sr-only">Aguardando</span></span>'
                        : '<span class="pvp-pill off" title="Fora da fila"><span class="sr-only">Fora da fila</span></span>');
                const rankBadge = window.nexoIcons?.rankBadge?.(pvpMon?.rankLabel) || (pvpMon?.rankLabel ? `<b class="pvp-rank" data-liga="${String(pvpMon.rankLabel).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')}">${escapeHtml(pvpMon.rankLabel)}</b>` : '');
                const leadIco = rankBadge || `<span class="pvp-ttl" title="PvP">${IC('swords')}</span>`;
                pvpHtml = `<div class="wv-sum-pvp" data-monitor-block="pvp" title="${esc(pvpTip)}">
                  ${leadIco}${pvpPr > 0 ? `<b class="pvp-pr">${fmtNum(pvpPr)} PR</b>` : ''}${score}${pill}<button type="button" class="wv-pvp-hide" data-monitor-hide="pvp" title="Ocultar barra de PvP (reative em Exibir)" aria-label="Ocultar barra de PvP">×</button>
                </div>`;
            }

            const pokeHeadPvp = buffsInPoke && pvpHtml ? pvpHtml : '';
            const pokeFootHtml = buffsInPoke && buffsSection
                ? `<div class="wv-sum-poke-foot">${buffsSection}</div>`
                : '';

            const pokeBarsHtml = `<div class="wv-sum-bar-row" data-sum-hp-row title="${esc(hpTip)}"><span class="wv-sum-bar-lbl">HP</span><div class="wv-sum-hp"><i data-sum-hp-bar style="width:${pct}%;background:${hpColor}"></i></div><span class="wv-sum-bar-pct" data-sum-hp-pct>${pk ? `${pct}%` : '-'}</span></div>`
                + (xpPct === null ? '' : `<div class="wv-sum-bar-row" data-sum-xp-row title="${esc(xpTip)}"><span class="wv-sum-bar-lbl">XP</span><div class="wv-sum-xp"><i data-sum-xp-bar style="width:${xpPct.toFixed(1)}%"></i></div><span class="wv-sum-bar-pct" data-sum-xp-pct>${Math.round(xpPct)}%</span></div>`);
            const pokeHtml = `
              <div class="wv-sum-poke" data-monitor-block="poke">
                <div class="wv-sum-sprite${pk?.shiny ? ' shiny' : ''}">${url ? `<img src="${esc(url)}" alt="" data-sprite-dex="${pkDex}" data-sprite-shiny="${pk?.shiny ? '1' : '0'}" data-sprite-step="0" data-sprite-fallback-text="?" />` : '?'}</div>
                <div class="wv-sum-poke-info">
                  <div class="wv-sum-poke-head">
                    <div class="wv-sum-poke-name">${pk ? `<span>${pk.shiny ? '★ ' : ''}${escapeHtml(pk.name)}</span> <span class="wv-sum-lv">Nv ${pk.level}</span>` : '<span>Aguardando Pokémon</span>'}</div>
                    ${pokeHeadPvp}
                    ${density === 'full' ? `<span class="wv-sum-uptime" title="Tempo da sessão">${IC('clock')}<b data-sum-uptime>${uptimeTxt}</b></span>` : ''}
                  </div>
                  ${pokeBarsHtml}
                </div>
                ${pokeFootHtml}
              </div>`;

            const separateCharts = showGraphs && !showKpis
                ? `<div class="monitor-charts" data-monitor-block="graphs">${accountChartsHtml(list, profitH)}</div>`
                : '';
            const compactKpis = () => {
                const shinyChip = `<span class="compact-shiny" title="Shinies capturados">${IC('sparkles')}<span data-sum-sub="sh-cap">${fmtNum(m.shiniesCaptured)}</span></span>`;
                const dropFocus = dr.focus === 'outland' ? 'Outland' : (dr.focus === 'boss' ? 'Boss' : (dr.focus === 'unova' ? 'Unova' : ''));
                const compactTiles = [
                    ['XP/h', escapeHtml(rateText(st, m.xpPerHour, fmtCompact)), '', ''],
                    ['Lucro/h', escapeHtml(rateText(st, profitH, signed)), profitH < 0 ? 'neg' : '', ''],
                    ['Capturas', `${escapeHtml(fmtNum(m.captures))}${capPctStr !== '-' ? ` (${escapeHtml(capPctStr)})` : ''}`, '', shinyChip],
                    ['Abates', escapeHtml(fmtNum(m.kills)), '', `<span class="compact-up" data-sum-uptime title="Tempo ativo">${uptimeTxt}</span>`],
                    ['Drops raros', escapeHtml(fmtNum(compactRareTotal)), compactRareTotal > 0 ? 'has-drops' : '', dropFocus ? `<span class="compact-drop-focus">${escapeHtml(dropFocus)}</span>` : ''],
                ];
                const curves = graphs ? [
                    historySpark(list, 'xpRate', 'xp'),
                    historySpark(list, 'goldRate', profitH < 0 ? 'neg' : 'gold'),
                    historySpark(list, 'capPerKill', 'catch'),
                    cPace ? `<span class="compact-sub" data-sum-sub="kills-pace">${escapeHtml(cPace)}</span>` : '',
                    topDropTxt ? `<span class="compact-sub" data-sum-sub="drops-top">${escapeHtml(topDropTxt)}</span>` : '',
                ] : [
                    '', '', '',
                    cPace ? `<span class="compact-sub" data-sum-sub="kills-pace">${escapeHtml(cPace)}</span>` : '',
                    topDropTxt ? `<span class="compact-sub" data-sum-sub="drops-top">${escapeHtml(topDropTxt)}</span>` : '',
                ];
                const visible = sumPrefs.order.filter((id) => !sumPrefs.hidden.includes(id));
                if (!visible.length) return '';
                const entries = visible.map((id) => {
                    const index = SUM_TILE_IDS.indexOf(id);
                    const [k, v, cls, dtExtra] = compactTiles[index];
                    return `<div data-sum-compact-tile="${id}"${cls ? ` class="${cls}"` : ''}><dt>${escapeHtml(k)}${dtExtra}</dt><dd><span data-sum-val>${v}</span>${curves[index] || ''}</dd></div>`;
                });
                return `<dl class="wv-sum-kpis compact-metrics" data-monitor-block="kpis" style="--sum-compact-count:${visible.length}">${entries.join('')}</dl>`;
            };
            if (density === 'compact') {
                const nextCompactHtml = `${pokeHtml}${compactKpis()}${separateCharts}`;
                if (content.__lastHtml !== nextCompactHtml) {
                    content.__lastHtml = nextCompactHtml;
                    content.innerHTML = nextCompactHtml;
                }
                continue;
            }

            const dropsHtml = (!dropsTileVisible && hitDrops.length)
                ? `<div class="wv-sum-drops" data-monitor-block="drops">Drops: ${hitDrops.map((d) => `${escapeHtml(d.name)} x${d.qty}`).join(' · ')}</div>`
                : '';

            // Todos os números de desempenho do painel, em quadros que a pessoa fecha (X), reorganiza e liga/desliga gráficos.
            const tilesHtml = sumPanelHtml({ acc, st, m, hd, graphs, killsPerMin, inv: inventoryTotals(s), drops: dr, dropsInfo });

            // Hierarquia: Pokémon + buffs + PvP > quadros de desempenho > drops (se houver) > eventos.
            // Se o bloco do Pokémon estiver oculto em Exibir, buffs e PvP ainda aparecem separados.
            const trailingPvp = buffsInPoke ? '' : pvpHtml;
            const metaRow = (trailingPvp || dropsHtml) ? `<div class="wv-sum-meta-row">${trailingPvp}${dropsHtml}</div>` : '';
            const nextFullHtml = `${pokeHtml}${tilesHtml}${compactKpis()}${separateCharts}${buffsInPoke ? '' : buffsSection}${metaRow}`;
            if (content.__lastHtml !== nextFullHtml) {
                content.__lastHtml = nextFullHtml;
                content.innerHTML = nextFullHtml;
            }
        }
        highlightNewestMonitorEvent();
    }

    // ===== ganchos chamados pelo renderer =====
    // A varredura `querySelectorAll('[data-acc=…]')` percorre o DOM inteiro 4 vezes por tique. Os elementos
    // criados em tempo de execução (eventos, sino, registro) já nascem com data-acc-color; só os fixos
    // (abas, telas, cartões) dependem desta passada, e eles só mudam com a paleta, a conta ativa ou a
    // quantidade de cartões. Fora disso refaz no máximo a cada 10 s, por garantia.
    let lastAccColorsSig = '';
    function applyAccountColors() {
        const ni = window.nexoIcons;
        if (!ni?.accountAccent) return;
        const theme = document.documentElement.dataset.theme || '';
        const sweepSig = `${activeAccount}|${theme}|${ni.getAccentNotifOnly?.() ? 1 : 0}|${ni.getUiAccent?.() || ''}|${ACCOUNTS.map((acc) => `${ni.accountAccent(acc)}:${ni.accountIdentity?.(acc) || ''}`).join(',')}|${document.getElementsByClassName('pcard').length}|${document.getElementsByClassName('popout-acc').length}`;
        if (sweepSig !== lastAccColorsSig) {
            lastAccColorsSig = sweepSig;
            ni.applyAccountAccent(activeAccount);
            const panel = document.querySelector('.control-pane');
            if (panel && panel.dataset.acc !== String(activeAccount)) panel.dataset.acc = String(activeAccount);
            const uiColors = {};
            const idColors = {};
            for (const acc of ACCOUNTS) {
                uiColors[acc] = ni.accountUiAccent ? ni.accountUiAccent(acc) : ni.accountAccent(acc);
                idColors[acc] = ni.accountIdentity ? ni.accountIdentity(acc) : ni.accountAccent(acc);
            }
            // Contorno da conta e eventos internos de cada slot/cartão usam o destaque da interface (uiColors);
            // locais onde as contas aparecem juntas (Atividades, Sino, Toasts, Mini-HUD) preservam cores por conta (idColors).
            for (const el of document.querySelectorAll('.acc-tab[data-acc], .pcard[data-acc], .popout-acc[data-pop-acc], .wv-slot[data-slot], .ev[data-acc]')) {
                const acc = Number(el.dataset.acc || el.dataset.popAcc || el.dataset.slot);
                const c = uiColors[acc];
                if (c && el.dataset.accColor !== c) el.dataset.accColor = c;
            }
            for (const el of document.querySelectorAll('.log-row[data-acc]:not(.multi), .log-acc[data-acc], .bell-item[data-acc], .acc-pill[data-acc], .slot-toast[data-acc], .toast-item[data-acc], .mh-row[data-acc]')) {
                const acc = Number(el.dataset.acc);
                const idColor = idColors[acc];
                if (idColor && el.dataset.accColor !== idColor) el.dataset.accColor = idColor;
            }
        }
        const name = $('accentAccName');
        const label = `Conta ${editingAccount()}`;
        if (name && name.textContent !== label) name.textContent = label;
    }
    function afterRender() {
        if (viewMode === 'split' || viewMode === 'panel-only' || POPOUT) queueCompactCards();
        // Com o painel de desempenho aberto (Ctrl+Shift+D) cada parte é cronometrada; fechado, é chamada direta.
        const T = window.nexoPerfStage || ((_name, fn) => fn());
        T('sampleHistory', sampleHistory);
        T('updateShinyFlash', updateShinyFlash);
        T('applyAccountColors', applyAccountColors);
        if (POPOUT) {
            T('renderPopoutBar', renderPopoutBar);
            T('renderHero', renderHero);
            T('renderOverviewExtras', renderOverviewExtras);
            T('renderScope', renderScope);
            ensureAria();
            return;
        }
        T('renderTabs', renderTabs);
        T('updateAllRecords', updateAllRecords);
        if (viewMode === 'split' || viewMode === 'panel-only' || $('automationSettings')?.open) {
            T('renderHero', renderHero);
            T('renderRecordsStrip', renderRecordsStrip);
            T('renderCustomPresets', renderCustomPresets);
            T('renderOverviewExtras', renderOverviewExtras);
        }
        T('renderFeatureTip', renderFeatureTip);
        for (const acc of ACCOUNTS) {
            T('renderStageLive', () => renderStageLive(acc));
            if (viewMode === 'grid' ? slotVisibleInGrid(acc) : (viewMode === 'split' && acc === activeAccount)) {
                T('renderHud', () => renderHud(acc));
            }
        }
        T('renderPcardsExtra', renderPcardsExtra);
        T('renderWvSummaries', renderWvSummaries);
        T('renderBell', renderBell);
        T('renderScope', renderScope);
        if ($('automationSettings')?.open) T('refreshSettingsAccount', refreshSettingsAccount);
        T('renderActivityBadge', renderActivityBadge);
        if (activityPinned) renderLogView(logViews.get('dock'));
        ensureAria();
    }
    function onSubtab(tab) {
        if (POPOUT) {
            document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
            return true;
        }
        if (!dockActive()) return false;
        if (dockCols.includes(tab)) {
            const col = document.querySelectorAll('.dock-col')[dockCols.indexOf(tab)];
            col?.classList.add('pulse');
            setTimeout(() => col?.classList.remove('pulse'), 600);
            return true;
        }
        setColPanel(Math.min(focusCol, dockCols.length - 1), tab);
        return true;
    }
    function routeToast(opts) {
        if (POPOUT) return true;
        if (Date.now() < suppressToastsUntil) return true;
        if (opts.account && slotVisibleInGrid(opts.account) && isEmbedded(opts.account)) {
            slotToast(opts.account, opts);
            return true;
        }
        return false;
    }
    function recordEvent(e) {
        eventLog.push(e);
        // Cheio, sai primeiro o mais antigo que não é erro
        if (eventLog.length > 200) eventLog.splice(Math.max(0, eventLog.findIndex((x) => x.kind !== 'error')), 1);
    }
    function renderMainLog() {
        const view = logViews.get('main') || mountLogView($('logViewMain'), 'main', { scope: 'acc' });
        if (!view) return false;
        renderLogView(view);
        return true;
    }

    // ===== Buffs das lives: resumo usado na Visão geral e no painel vivo =====
    const LB_KINDS = [['xp', 'XP'], ['captura', 'Captura'], ['shiny', 'Shiny']];
    const LB_KIND_LABEL = { xp: 'XP', captura: 'Captura', shiny: 'Shiny' };
    const fmtBuffMin = (m) => {
        const v = Math.max(0, Math.round(Number(m) || 0));
        if (v >= 1440) return `${Math.floor(v / 1440)}d ${Math.floor((v % 1440) / 60)}h`;
        return v >= 60 ? `${Math.floor(v / 60)}h ${String(v % 60).padStart(2, '0')}m` : `${v}m`;
    };
    /** Minutos a guardar de um buff: o tempo próprio dele ou o tempo geral da conta. */
    function liveTargetMin(lv, kind) {
        return Math.max(30, Number(lv?.targetHoursByKind?.[kind] || lv?.targetHours || 24) * 60);
    }
    function liveHoursSig(lv) {
        return BUFF_KINDS.map(([k]) => liveTargetMin(lv, k)).join('/');
    }
    /** Barras flat dos buffs (uma por tipo, Kick + Twitch juntas) com o tempo de cada plataforma. */
    function flatBuffsHtml(acc, { foot = false, mini = false } = {}) {
        const lv = snapshots[acc]?.lives;
        if (!lv) return '';
        const bonus = lv.activeBonuses || {};
        const twList = Array.isArray(lv.twitchRewards) ? lv.twitchRewards : [lv.rewardType || 'xp'];
        const kkList = Array.isArray(lv.kickRewards) ? lv.kickRewards : [lv.rewardType || 'xp'];
        const fmtMinShort = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`);
        const anyMiniActive = mini && BUFF_KINDS.some(([k]) => Number(bonus.twitch?.[k] || 0) > 0 || Number(bonus.kick?.[k] || 0) > 0);
        const rows = BUFF_KINDS.map(([k, label]) => {
            const target = liveTargetMin(lv, k);
            const twOn = Boolean(lv.hasTwitchToken) && twList.includes(k);
            const kkOn = Boolean(lv.hasKickToken) && kkList.includes(k);
            const twMin = Number(bonus.twitch?.[k] || 0);
            const kkMin = Number(bonus.kick?.[k] || 0);
            let pct;
            if (twOn && kkOn) pct = ((Math.min(twMin, target) + Math.min(kkMin, target)) / (2 * target)) * 100;
            else if (twOn) pct = (twMin / target) * 100;
            else if (kkOn) pct = (kkMin / target) * 100;
            else pct = (Math.max(twMin, kkMin) / target) * 100;
            pct = Math.min(100, pct);
            const parts = [];
            if (kkOn || kkMin > 0) parts.push(`Kick ${kkMin > 0 ? fmtMinShort(kkMin) : '-'}`);
            if (twOn || twMin > 0) parts.push(`Twitch ${twMin > 0 ? fmtMinShort(twMin) : '-'}`);
            const val = parts.length ? parts.join(' · ') : 'não coleta';
            const tip = `${label}: Kick ${fmtMinShort(kkMin)} + Twitch ${fmtMinShort(twMin)} (meta individual: ${fmtMinShort(target)} cada)`;
            // Faixa fina do resumo (buff do treinador): tipo + tempo restante nas cores da plataforma (roxo = Twitch, verde = Kick).
            if (mini) {
                const off = twMin <= 0 && kkMin <= 0;
                if (anyMiniActive && off) return '';
                const fmtDur = (m) => {
                    const r = Math.round(m);
                    if (r >= 60) {
                        const h = Math.floor(r / 60);
                        const rm = r % 60;
                        return rm ? `${h}h${String(rm).padStart(2, '0')}` : `${h}h`;
                    }
                    return `${r}m`;
                };
                const durs = [];
                if (twMin > 0) {
                    const twTxt = fmtDur(twMin);
                    durs.push(`<span class="tw" data-platform="twitch" aria-label="${esc(`Twitch ${twTxt}`)}">${twTxt}</span>`);
                }
                if (kkMin > 0) {
                    const kkTxt = fmtDur(kkMin);
                    durs.push(`<span class="kk" data-platform="kick" aria-label="${esc(`Kick ${kkTxt}`)}">${kkTxt}</span>`);
                }
                const durHtml = durs.length ? durs.join(' ') : '-';
                const buffIcon = k === 'xp' ? 'zap' : (k === 'captura' || k === 'catch') ? 'pokeball' : 'sparkles';
                return `<span class="pbuff ${k}${off ? ' off' : ''}" title="${esc(tip)}" aria-label="${esc(label)}"><b><span class="pbuff-ico" aria-hidden="true">${IC(buffIcon)}</span><em class="pbuff-times">${durHtml}</em></b></span>`;
            }
            return `<span class="pbuff ${k}" title="${esc(tip)}"><b>${label}</b><i><u style="width:${pct.toFixed(0)}%"></u></i><small>${escapeHtml(val)}</small></span>`;
        }).join('');
        if (!foot) return rows;
        const next = [];
        for (const [p, pl] of [['kick', 'Kick'], ['twitch', 'Twitch']]) {
            const k = lv.smartStatus?.[p]?.nextKind;
            if (lv.smartBalance && k) next.push(`${LB_KIND_LABEL[k] || k} na ${pl}`);
        }
        const f = [lv.enabled ? 'Coleta ligada' : 'Coleta desligada', `meta ${BUFF_KINDS.map(([k, label]) => `${label} ${fmtMinShort(liveTargetMin(lv, k)).replace(' 0m', '')}`).join(', ')}`, next.length ? `próximo: ${next.join(', ')}` : ''].filter(Boolean).join(' · ');
        return `<div class="pcard-buffs pbuffs-wide">${rows}</div><div class="lb-foot">${escapeHtml(f)}</div>`;
    }
    function buffsHtml(acc, compact = false) {
        const lv = snapshots[acc]?.lives;
        if (!lv) return '';
        const bonus = lv.activeBonuses || {};
        const plats = [
            ['kick', 'Kick', 'kk', Boolean(lv.hasKickToken), lv.kickRewards],
            ['twitch', 'Twitch', 'tw', Boolean(lv.hasTwitchToken), lv.twitchRewards],
        ];
        const kinds = LB_KINDS.map(([k, label]) => {
            let activeCount = 0;
            const rows = plats.map(([p, pl, cls, tok, listRaw]) => {
                const list = Array.isArray(listRaw) ? listRaw : [lv.rewardType || 'xp'];
                const m = Math.max(0, Number(bonus[p]?.[k]) || 0);
                if (m > 0) activeCount += 1;
                const collects = tok && list.includes(k);
                const txt = !tok ? 'sem conta' : m > 0 ? fmtBuffMin(m) : collects ? 'sem buff' : 'não coleta';
                const st = !tok ? 'off' : m <= 0 ? (collects ? 'empty' : 'off') : m <= 30 ? 'low' : 'ok';
                return `<div class="lb-row ${st}"><span class="plat-badge ${cls}">${pl}</span><span class="lb-time">${txt}</span></div>`;
            }).join('');
            const tag = activeCount ? `+${activeCount * 15}%` : 'parado';
            return `<div class="lb-kind ${k}${activeCount ? ' on' : ''}"><div class="lb-head"><i></i><b>${label}</b><span class="lb-tag" title="Cada plataforma com o buff ativo soma +15%">${tag}</span></div>${rows}</div>`;
        }).join('');
        const next = [];
        for (const [p, pl] of plats) {
            const k = lv.smartStatus?.[p]?.nextKind;
            if (lv.smartBalance && k) next.push(`${LB_KIND_LABEL[k] || k} na ${pl}`);
        }
        const foot = [
            lv.enabled ? 'Coleta ligada' : 'Coleta desligada',
            next.length ? `próximo: ${next.join(', ')}` : '',
            compact ? '' : `${fmtNum(lv.minutesWatched || 0)} min assistidos`,
            compact ? '' : `${fmtNum(lv.chestsClaimed || 0)} baús +50`,
        ].filter(Boolean).join(' · ');
        return `<div class="lb-grid">${kinds}</div><div class="lb-foot">${escapeHtml(foot)}</div>`;
    }
    const COL_MODE_LABEL = { off: 'Farm normal', pokedex: 'Completar Pokédex', topcatch: 'Top Catch', bestiary: 'Bestiário', 'team-pvp': 'Montar Time PvP' };
    function renderOverviewExtras() {
        const s = snapshots[activeAccount] || {};
        const box = $('ovBuffs');
        if (box) {
            const html = buffsHtml(activeAccount) || '<span class="hint-text">Conecte a conta para ver os buffs.</span>';
            if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
        }
        const flatHtml = flatBuffsHtml(activeAccount, { foot: true }) || '<span class="hint-text">Conecte a conta para ver os buffs.</span>';
        for (const id of ['ovBuffsFlat', 'buffFlat']) {
            const fb = $(id);
            if (fb && fb.dataset.sig !== flatHtml) { fb.dataset.sig = flatHtml; fb.innerHTML = flatHtml; }
        }
        syncBuffViewButtons();
        const pill = $('colModePill');
        if (pill) {
            const mode = s.collection?.mode || s.config?.farmObjective || 'off';
            const txt = COL_MODE_LABEL[mode] || mode;
            if (pill.textContent !== txt) pill.textContent = txt;
            pill.classList.toggle('on', mode !== 'off');
        }
    }

    // ===== Recordes Históricos da Conta (nexo.records.v1) & Perfis de Farm (Presets) =====
    const RECORDS_KEY = 'nexo.records.v1';
    const streakTracker = {};
    function readRecordsMap() {
        return LS.getObj(RECORDS_KEY);
    }
    function updateAllRecords() {
        const map = readRecordsMap();
        let changed = false;
        const now = Date.now();
        for (const acc of ACCOUNTS) {
            const s = snapshots[acc];
            const st = s?.stats;
            if (!st) continue;
            const key = String(acc);
            const rec = map[key] || { xpH: 0, profitH: 0, capPct: 0, noDeathStreak: 0 };
            const kills = Number(st.kills || 0);
            const deaths = Number(st.playerDeaths || 0);
            const tr = streakTracker[acc] || { lastKills: kills, lastDeaths: deaths, streak: 0 };
            if (kills < tr.lastKills || deaths > tr.lastDeaths) {
                tr.streak = 0;
            } else {
                tr.streak += Math.max(0, kills - tr.lastKills);
            }
            tr.lastKills = kills;
            tr.lastDeaths = deaths;
            streakTracker[acc] = tr;

            const xpH = Number(st.xpPerHour || 0);
            const profitH = Number(st.netGoldPerHour ?? st.goldPerHour ?? 0);
            const capPct = kills >= 15 ? Number(st.capturePerKillPct ?? ((Number(st.captures || 0) / kills) * 100)) : 0;

            if (xpH > Number(rec.xpH || 0)) { rec.xpH = Math.round(xpH); rec.xpAt = now; changed = true; }
            if (profitH > Number(rec.profitH || 0)) { rec.profitH = Math.round(profitH); rec.profitAt = now; changed = true; }
            if (capPct > Number(rec.capPct || 0)) { rec.capPct = Math.round(capPct * 10) / 10; rec.capAt = now; changed = true; }
            if (tr.streak > Number(rec.noDeathStreak || 0)) { rec.noDeathStreak = tr.streak; rec.streakAt = now; changed = true; }
            map[key] = rec;
        }
        if (changed) LS.set(RECORDS_KEY, map);
    }
    function renderRecordsStrip() {
        const box = $('recordsStrip');
        if (!box) return;
        const rec = readRecordsMap()[String(activeAccount)] || {};
        const hasAny = rec.xpH > 0 || rec.profitH > 0 || rec.capPct > 0 || rec.noDeathStreak > 0;
        box.classList.toggle('hidden', !hasAny);
        if (!hasAny) return;
        const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString('pt-BR') : '');
        const sig = `${activeAccount}|${rec.xpH}|${rec.profitH}|${rec.capPct}|${rec.noDeathStreak}`;
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        box.innerHTML = `<div class="records-head"><span>${IC('trophy')}Recordes da Conta ${activeAccount}</span><button type="button" class="link-btn" id="btnResetRecords" title="Zerar recordes históricos desta conta">Limpar</button></div>` +
            `<div class="records-grid">` +
            `<span class="rec-pill" title="Maior XP/h (${fmtDate(rec.xpAt)})">XP/h: <b>${fmtCompact(rec.xpH || 0)}</b></span>` +
            `<span class="rec-pill" title="Maior Lucro/h (${fmtDate(rec.profitAt)})">Lucro/h: <b>${signed(rec.profitH || 0)}</b></span>` +
            `<span class="rec-pill" title="Melhor Capturas/abate com 15 abates ou mais${rec.capAt ? ` (${fmtDate(rec.capAt)})` : ''}">Capturas/abate: <b>${String(rec.capPct || 0).replace('.', ',')}%</b></span>` +
            `<span class="rec-pill" title="Maior sequência sem morte (${fmtDate(rec.streakAt)})">Sem morte: <b>${fmtNum(rec.noDeathStreak || 0)}</b></span>` +
            `</div>`;
    }

    const PRESETS_KEY = 'nexo.farmPresets.v1';
    const BUILTIN_PRESETS = globalThis.nexoFarmPresets || {};
    async function applyFarmPreset(label, config) {
        if (!config) return;
        const acc = editingAccount();
        if (!await flushSave(acc)) return;
        const approved = await nexoConfirm({
            title: `${label} · ${accountLabel(acc)}`,
            message: globalThis.nexoFarmPresetPreview?.(config) || [],
            confirmLabel: 'Aplicar perfil',
        });
        if (!approved || !await flushSave(acc)) return;
        // Perfil antigo traz só o tempo geral, que vale para os três buffs: os tempos próprios zeram e o Desfazer os devolve.
        if (config.liveTargetHours !== undefined && config.liveTargetHoursByKind === undefined) {
            config = { ...config, liveTargetHoursByKind: {} };
        }
        const state = accountConfigState(acc);
        const current = snapshots[acc]?.config || state.base || {};
        const previous = Object.fromEntries(Object.keys(config)
            .filter((key) => current[key] !== undefined && JSON.stringify(current[key]) !== JSON.stringify(config[key]))
            .map((key) => [key, current[key]]));
        state.inFlight = tryApplyConfig(acc, config);
        const res = await state.inFlight;
        state.inFlight = null;
        if (res.ok) {
            state.base = { ...state.base, ...config };
            state.undo = Object.keys(previous).length ? { config: previous, until: Date.now() + 20_000 } : null;
            setSaveState(`${IC('check')}Perfil "${escapeHtml(label)}" aplicado`, 'ok', acc);
            window.nexoToast?.({ kind: 'ok', title: `Perfil: ${label}`, text: `Configurações aplicadas na Conta ${acc}.`, account: acc });
        } else {
            setSaveState(IC('alert') + ' Falha ao aplicar perfil: ' + escapeHtml(res.error), 'err', acc);
        }
        if (state.draft) void flushSave(acc);
    }
    function renderCustomPresets() {
        const list = $('presetCustomList');
        if (!list) return;
        const custom = LS.getObj(PRESETS_KEY);
        const names = Object.keys(custom).sort();
        const sig = names.join('|');
        if (list.dataset.sig === sig) return;
        list.dataset.sig = sig;
        list.innerHTML = names.length
            ? names.map((n) => `<span class="preset-chip"><button type="button" class="preset-chip-apply" data-custom-preset="${esc(n)}">${escapeHtml(n)}</button><button type="button" class="preset-chip-del" data-del-preset="${esc(n)}" aria-label="Excluir perfil ${esc(n)}">×</button></span>`).join('')
            : '';
    }

    // ===== Cards: fechar, recolher e devolver =====
    const CARD_LABEL = {
        poke: 'Pokémon ativo', buffs: 'Buffs das lives', collection: 'Pokédex e Top Catch', perf: 'Desempenho',
        events: 'Eventos, Bosses e PvP',
        drops: 'Drops', inv: 'Mochila', quick: 'Ações rápidas',
        presets: 'Perfis de farm', gameAutos: 'Automações do jogo', huntControl: 'Controle de Hunt', hunt: 'Hunt e objetivo', capture: 'Captura e cura',
        buy: 'Compras e reservas', daily: 'Rotinas diárias e ovos', autoEvents: 'Eventos automáticos',
        team: 'Equipe e PvP', econ: 'Otimização e economia', lives: 'Lives', link: 'Internet e sessão',
        prey: 'Prey e Auto-Coleção', utilities: 'Sacrifício, Refino e Utilidades',
        trainer: 'Treinador (Exp. Share e Casas)', sniper: 'Sniper do Mercado', auction: 'Leilão dos Banidos',
        prices: 'Preços por nome', advisor: 'Consultor de Economia',
        alerts: 'Tipos de aviso', conn: 'Contas vinculadas', liveWatching: 'Lives assistidas agora', liveStats: 'Recompensas da conta',
        channels: 'Canais e chat', activityLog: 'Registro de eventos', shinyFeed: 'Shinies do servidor',
    };
    const legacyCards = LS.get('nexo.cards', null);
    const legacyPaneW = Number(LS.get('nexo.paneW', 0)) || 0;
    const accountLayouts = LS.getObj('nexo.accountLayouts.v1');
    let cardState = accountLayouts[activeAccount]?.cards ?? legacyCards;
    function sanitizeCards() {
        if (!cardState || typeof cardState !== 'object') cardState = {};
        const clean = (a) => (Array.isArray(a) ? [...new Set(a.filter((k) => CARD_LABEL[k]))] : []);
        const order = {};
        if (cardState.order && typeof cardState.order === 'object') {
            for (const [panel, keys] of Object.entries(cardState.order)) {
                if (/^tab-[a-z]+$/.test(panel)) { const k = clean(keys); if (k.length) order[panel] = k; }
            }
        }
        const columns = Object.fromEntries(Object.entries(cardState.columns || {}).filter(([key, panel]) =>
            CARD_LABEL[key] && PANELS.includes(panel)));
        cardState = { hidden: clean(cardState.hidden), collapsed: clean(cardState.collapsed), resumo: clean(cardState.resumo), order, columns };
    }
    const DEFAULT_ORDER = {};
    // Cards com versão resumida: o CSS esconde o que é detalhe em .card.is-resumo.
    const RESUMO_CARDS = new Set(['poke', 'buffs', 'collection', 'perf', 'events', 'drops', 'inv', 'presets', 'gameAutos', 'huntControl', 'hunt', 'capture', 'buy', 'daily', 'autoEvents', 'team', 'econ', 'lives', 'prey', 'utilities', 'trainer', 'auction', 'sniper', 'advisor', 'alerts', 'conn', 'liveWatching', 'liveStats', 'channels', 'activityLog', 'shinyFeed']);
    const dockCardAnchors = new Map();
    const cardAtAnchor = new Map();
    function panelCards(panel) {
        return [...panel.childNodes].map((node) => cardAtAnchor.get(node) || node)
            .filter((node) => node.matches?.('.card[data-card]'));
    }
    function restoreDockCards() {
        for (const [card, anchor] of dockCardAnchors) anchor.replaceWith(card);
        dockCardAnchors.clear();
        cardAtAnchor.clear();
        document.querySelectorAll('.dock-extra-cards').forEach((list) => list.remove());
    }
    function applyDockCards() {
        if (!dockActive() || $('automationSettings')?.open) return;
        const groups = new Map();
        for (const source of dockCols) {
            for (const card of panelCards(panelEl(source))) {
                const isHidden = cardState.hidden.includes(card.dataset.card);
                const panel = cardState.columns[card.dataset.card];
                const body = !isHidden && panel !== source && dockCols.includes(panel) ? panelEl(panel)?.closest('.dock-col-body') : null;
                const anchor = dockCardAnchors.get(card);
                if (!body) {
                    if (anchor) {
                        anchor.replaceWith(card);
                        dockCardAnchors.delete(card);
                        cardAtAnchor.delete(anchor);
                    }
                    continue;
                }
                if (!anchor) {
                    const marker = document.createComment('card original');
                    card.before(marker);
                    dockCardAnchors.set(card, marker);
                    cardAtAnchor.set(marker, card);
                }
                let list = body.querySelector(`.dock-extra-cards[data-dock-source="${source}"]`);
                if (!list) {
                    list = document.createElement('section');
                    list.className = 'dock-extra-cards';
                    list.dataset.dockSource = source;
                    list.setAttribute('aria-label', `Cartões de ${PANEL_LABEL[source]}`);
                    body.prepend(list);
                }
                if (!groups.has(list)) groups.set(list, []);
                groups.get(list).push(card);
            }
        }
        for (const [list, cards] of groups) {
            if (cards.some((card, i) => list.children[i] !== card)) list.append(...cards);
        }
        for (const list of document.querySelectorAll('.dock-extra-cards')) {
            if (!list.firstElementChild) list.remove();
        }
    }
    // Reposiciona os cards na ordem salva usando os lugares que eles já ocupam:
    // barras e avisos que não são card ficam onde estão.
    function applyCardOrder() {
        document.querySelectorAll('.tab-panel').forEach((panel) => {
            const cards = panelCards(panel);
            if (cards.length < 2) return;
            const want = cardState.order[panel.id] || DEFAULT_ORDER[panel.id];
            if (!want) return;
            const rank = (c) => { const i = want.indexOf(c.dataset.card); return i < 0 ? 999 + cards.indexOf(c) : i; };
            const sorted = [...cards].sort((a, b) => rank(a) - rank(b));
            if (sorted.every((c, i) => c === cards[i])) return;
            const position = (card) => dockCardAnchors.get(card) || card;
            const marks = cards.map((card) => { const marker = document.createComment(''); position(card).before(marker); return marker; });
            sorted.forEach((card, i) => marks[i].replaceWith(position(card)));
        });
    }
    function saveCardOrder(panel) {
        const keys = panelCards(panel).map((c) => c.dataset.card);
        if (keys.join() === (DEFAULT_ORDER[panel.id] || []).join()) delete cardState.order[panel.id];
        else cardState.order[panel.id] = keys;
        saveCards();
        applyCards();
    }
    let dragCard = null;
    function setupCardDrag() {
        const finish = () => {
            if (!dragCard) return;
            dragCard.draggable = false;
            dragCard.classList.remove('card-dragging');
            document.querySelector('.card.card-drop-target')?.classList.remove('card-drop-target');
            document.body.classList.remove('dragging-card');
            dragCard = null;
        };
        const clearDrag = () => {
            if (!dragCard) document.querySelectorAll('.card[draggable="true"]').forEach((c) => { c.draggable = false; });
        };
        document.addEventListener('pointerdown', (ev) => {
            const grip = ev.target.closest('[data-card-act="drag"]');
            const card = grip?.closest('.card[data-card]');
            if (card && !card.closest('#automationSettings')) card.draggable = true;
        });
        document.addEventListener('pointerup', clearDrag);
        document.addEventListener('pointercancel', clearDrag);
        document.addEventListener('dragstart', (ev) => {
            if (ev.target.closest?.('input, textarea, select')) return;
            const card = ev.target.closest?.('.card[data-card][draggable="true"]');
            if (!card || card.closest('#automationSettings')) return;
            dragCard = card;
            ev.dataTransfer.effectAllowed = 'move';
            try { ev.dataTransfer.setData('text/plain', card.dataset.card); } catch { /* ignore */ }
            document.body.classList.add('dragging-card');
            setTimeout(() => { if (dragCard === card) card.classList.add('card-dragging'); }, 0);
        });
        document.addEventListener('dragover', (ev) => {
            if (!dragCard) return;
            const over = ev.target.closest?.('.card[data-card]');
            if (!over || over.parentElement !== dragCard.parentElement) return;
            ev.preventDefault();
            ev.dataTransfer.dropEffect = 'move';
            document.querySelector('.card.card-drop-target')?.classList.remove('card-drop-target');
            if (over !== dragCard) over.classList.add('card-drop-target');
        });
        document.addEventListener('drop', (ev) => {
            if (!dragCard) return;
            const over = ev.target.closest?.('.card[data-card]');
            if (!over || over === dragCard || over.parentElement !== dragCard.parentElement) return;
            ev.preventDefault();
            const card = dragCard;
            const anchor = dockCardAnchors.get(card);
            const panel = anchor?.parentElement || card.closest('.tab-panel');
            const position = dockCardAnchors.get(over) || over;
            const rect = over.getBoundingClientRect();
            finish();
            if (ev.clientY > rect.top + rect.height / 2) position.after(anchor || card);
            else position.before(anchor || card);
            if (panel) saveCardOrder(panel);
        });
        document.addEventListener('dragend', finish);
    }
    sanitizeCards();
    const saveCards = () => saveAccountLayout();
    function setupCards() {
        document.querySelectorAll('.card[data-card]').forEach((card) => {
            if (card.dataset.cardReady) return;
            let head = card.querySelector(':scope > .card-head-row, :scope > .activity-head');
            if (!head) {
                const h3 = card.querySelector(':scope > h3');
                if (!h3) return;
                head = document.createElement('div');
                head.className = 'card-head-row';
                h3.before(head);
                head.append(h3);
            } else {
                head.classList.add('card-head-row');
            }
            card.dataset.cardReady = '1';
            head.classList.add('has-tools');
            const name = CARD_LABEL[card.dataset.card] || 'card';
            const tools = document.createElement('span');
            tools.className = 'card-tools';
            const dense = RESUMO_CARDS.has(card.dataset.card)
                ? `<button type="button" class="icon-btn card-tool card-dense" data-card-act="dense" aria-label="Resumo ou detalhado: ${esc(name)}">${IC('layout')}</button>`
                : '';
            tools.innerHTML = dense + `<button type="button" class="icon-btn card-tool card-grip" data-card-act="drag" title="Arraste para mudar a ordem dos cards" aria-label="Arrastar ${esc(name)}">${IC('grip')}</button>`
                + `<details class="card-move"><summary aria-label="Organizar ${esc(name)}">Mover</summary><div class="card-move-options">
                    <button type="button" class="btn sm" data-card-act="up">Mover para cima</button>
                    <button type="button" class="btn sm" data-card-act="down">Mover para baixo</button>
                    <select data-card-column aria-label="Coluna de ${esc(name)}" hidden></select>
                  </div></details>`
                + `<button type="button" class="icon-btn card-tool" data-card-act="collapse" title="Recolher ou abrir (clique no título também)" aria-label="Recolher ${esc(name)}">${IC('chevron')}</button>`
                + `<button type="button" class="icon-btn card-tool" data-card-act="hide" title="Fechar este card. Ele volta pelo rodapé da aba." aria-label="Fechar ${esc(name)}">${IC('x')}</button>`;
            head.append(tools);
        });
        document.querySelectorAll('.tab-panel').forEach((panel) => {
            if (!DEFAULT_ORDER[panel.id]) DEFAULT_ORDER[panel.id] = panelCards(panel).map((c) => c.dataset.card);
            if (!panel.querySelector('.card[data-card]') || panel.querySelector(':scope > .cards-restore')) return;
            const bar = document.createElement('div');
            bar.className = 'cards-restore hidden';
            panel.append(bar);
        });
        applyCards();
    }
    const compactObserved = new Set();
    let compactFrame = 0;
    const compactObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(queueCompactCards) : null;
    function queueCompactCards() {
        if (!compactObserver || compactFrame) return;
        compactFrame = requestAnimationFrame(() => {
            compactFrame = 0;
            const observed = new Set();
            // Em fases (lê tudo, escreve tudo): intercalar getComputedStyle/offsetHeight com escrita forçava um layout por card.
            // Com align-items: start a altura do card só depende do conteúdo e da largura da coluna, então ler em lote dá o mesmo valor.
            const panels = [...document.querySelectorAll('.pane-scroll > .tab-panel, .dock-col-body > .tab-panel, .dock-extra-cards')];
            const compactFlags = panels.map((panel) => {
                const style = getComputedStyle(panel);
                return style.display === 'grid' && style.gridTemplateColumns.split(' ').filter((size) => parseFloat(size) > 0).length > 1;
            });
            panels.forEach((panel, i) => { observed.add(panel); panel.toggleAttribute('data-compact-cards', compactFlags[i]); });
            const pending = [];
            panels.forEach((panel, i) => {
                if (!compactFlags[i]) return;
                for (const card of panel.children) {
                    observed.add(card);
                    const h = card.offsetHeight;
                    if (h) pending.push([card, String(Math.ceil((h + 10) / 2))]);
                }
            });
            for (const [card, rows] of pending) {
                if (card.style.getPropertyValue('--compact-rows') !== rows) card.style.setProperty('--compact-rows', rows);
            }
            for (const node of compactObserved) if (!observed.has(node)) { compactObserver.unobserve(node); compactObserved.delete(node); }
            for (const node of observed) if (!compactObserved.has(node)) { compactObserver.observe(node); compactObserved.add(node); }
        });
    }

    function applyCards() {
        queueCompactCards();
        applyCardOrder();
        applyDockCards();
        const hidden = new Set(cardState.hidden);
        const collapsed = new Set(cardState.collapsed);
        const resumo = new Set(cardState.resumo);
        document.querySelectorAll('.card[data-card]').forEach((card) => {
            if (card.classList.contains('settings-mounted')) return;
            const k = card.dataset.card;
            const short = RESUMO_CARDS.has(k) && resumo.has(k);
            card.classList.toggle('is-resumo', short);
            const dense = card.querySelector('[data-card-act="dense"]');
            if (dense) {
                dense.setAttribute('aria-pressed', String(short));
                dense.title = short ? 'Versão resumida. Clique para ver a detalhada' : 'Versão detalhada. Clique para resumir';
            }
            card.classList.toggle('card-off', hidden.has(k));
            card.classList.toggle('is-collapsed', collapsed.has(k));
            const collapse = card.querySelector('[data-card-act="collapse"]');
            if (collapse) {
                const expanded = !collapsed.has(k);
                const action = expanded ? 'Recolher' : 'Expandir';
                const label = `${action} ${CARD_LABEL[k] || k}`;
                collapse.setAttribute('aria-expanded', String(expanded));
                collapse.setAttribute('aria-label', label);
                collapse.title = label;
            }
        });
        document.querySelectorAll('.tab-panel > .cards-restore').forEach((bar) => {
            const pCards = panelCards(bar.parentElement);
            const keys = pCards.filter((card) => card.classList.contains('card-off')).map((card) => card.dataset.card);
            const custom = Boolean(cardState.order[bar.parentElement.id]);
            const panelKey = bar.parentElement.id.slice('tab-'.length);
            const moved = pCards.some((card) => cardState.columns[card.dataset.card] && cardState.columns[card.dataset.card] !== panelKey);
            bar.classList.toggle('hidden', !keys.length && !custom && !moved);
            const html = (keys.length
                ? `<span>${IC('eyeoff')}Cards fechados:</span>${keys.map((k) => `<button type="button" class="filter-pill" data-card-show="${esc(k)}" title="Mostrar de novo">${escapeHtml(CARD_LABEL[k] || k)}</button>`).join('')}`
                : '')
                + (custom || moved ? `<button type="button" class="link-btn cards-reset" data-card-reset="${esc(bar.parentElement.id)}" title="Volta os cards desta aba para a ordem original">Ordem padrão</button>` : '');
            if (bar.dataset.sig !== html) { bar.dataset.sig = html; bar.innerHTML = html; }
        });
        updateCardMoves();
    }
    function cardSiblings(card) {
        const parent = card.parentElement;
        return parent?.matches('.tab-panel, .dock-extra-cards')
            ? [...parent.children].filter((node) => node.matches('.card[data-card]:not(.card-off)')) : [];
    }
    function cardSource(card) {
        const parent = dockCardAnchors.get(card)?.parentElement || card.parentElement;
        return parent?.classList.contains('tab-panel') ? parent.id.slice('tab-'.length) : null;
    }
    function updateCardMoves() {
        document.querySelectorAll('.card[data-card]').forEach((card) => {
            const move = card.querySelector('.card-move');
            if (!move) return;
            const siblings = cardSiblings(card);
            const index = siblings.indexOf(card);
            const source = cardSource(card);
            const destinations = dockActive() && dockCols.includes(source) ? dockCols : [];
            move.hidden = siblings.length < 2 && destinations.length < 2;
            const grip = card.querySelector('.card-grip');
            if (grip) grip.hidden = siblings.length < 2;
            move.querySelector('[data-card-act="up"]').disabled = index < 1;
            move.querySelector('[data-card-act="down"]').disabled = index < 0 || index === siblings.length - 1;
            const select = move.querySelector('[data-card-column]');
            select.hidden = destinations.length < 2;
            const signature = destinations.join(',');
            if (select.dataset.options !== signature) {
                select.dataset.options = signature;
                select.replaceChildren(...destinations.map((panel) => new Option(`Coluna: ${PANEL_LABEL[panel]}`, panel)));
            }
            select.value = dockCardAnchors.has(card) ? cardState.columns[card.dataset.card] : source;
        });
    }
    function moveCard(card, direction) {
        const siblings = cardSiblings(card);
        const neighbor = siblings[siblings.indexOf(card) + direction];
        if (!neighbor) return;
        const anchor = dockCardAnchors.get(card);
        const source = anchor?.parentElement || card.parentElement;
        const position = dockCardAnchors.get(neighbor) || neighbor;
        if (direction < 0) position.before(anchor || card);
        else position.after(anchor || card);
        saveCardOrder(source);
        const move = card.querySelector('.card-move');
        if (move) move.open = false;
        card.querySelector('.card-move summary')?.focus();
    }
    function moveCardToColumn(select) {
        const card = select.closest('.card[data-card]');
        const panel = select.value;
        if (select.hidden || !card || !dockCols.includes(panel)) return;
        const move = card.querySelector('.card-move');
        if (move) move.open = false;
        if (panel === cardSource(card)) delete cardState.columns[card.dataset.card];
        else cardState.columns[card.dataset.card] = panel;
        saveCards();
        applyCards();
        card.querySelector('.card-move summary')?.focus();
    }
    function toggleCardKey(list, k, on) {
        const set = new Set(cardState[list]);
        if (on) set.add(k); else set.delete(k);
        cardState[list] = [...set];
        saveCards();
        applyCards();
    }
    function onCardClick(ev) {
        const reset = ev.target.closest('[data-card-reset]');
        if (reset) {
            const panel = $(reset.dataset.cardReset);
            delete cardState.order[reset.dataset.cardReset];
            if (panel) for (const c of panelCards(panel)) delete cardState.columns[c.dataset.card];
            saveCards();
            applyCards();
            return;
        }
        const show = ev.target.closest('[data-card-show]');
        if (show) { toggleCardKey('hidden', show.dataset.cardShow, false); return; }
        const act = ev.target.closest('[data-card-act]');
        const card = ev.target.closest('.card[data-card]');
        if (!card || card.closest('#automationSettings')) return;
        const k = card.dataset.card;
        if (act?.dataset.cardAct === 'hide') { toggleCardKey('hidden', k, true); return; }
        if (act?.dataset.cardAct === 'drag') return;
        if (act?.dataset.cardAct === 'up' || act?.dataset.cardAct === 'down') {
            moveCard(card, act.dataset.cardAct === 'up' ? -1 : 1);
            return;
        }
        if (act?.dataset.cardAct === 'dense') { toggleCardKey('resumo', k, !cardState.resumo.includes(k)); return; }
        const onTitle = !act && ev.target.closest('.card-head-row > h3');
        if (act?.dataset.cardAct === 'collapse' || onTitle) toggleCardKey('collapsed', k, !cardState.collapsed.includes(k));
    }

    // ===== Painel lateral com largura arrastável (modo Painel + Jogo) =====
    const PANE_MIN = 380;
    const paneMax = () => Math.max(PANE_MIN, Math.round(window.innerWidth * 0.72));
    let paneW = Number(accountLayouts[activeAccount]?.paneW ?? legacyPaneW) || 0;
    function saveAccountLayout() {
        accountLayouts[activeAccount] = { paneW, cards: cardState };
        LS.set('nexo.accountLayouts.v1', accountLayouts);
    }
    function loadAccountLayout() {
        const saved = accountLayouts[activeAccount];
        cardState = saved?.cards ?? legacyCards;
        paneW = Number(saved?.paneW ?? legacyPaneW) || 0;
        sanitizeCards();
        applyCards();
        applyPaneWidth();
    }
    function applyPaneWidth() {
        const pane = document.querySelector('.control-pane');
        if (!pane) return;
        if (POPOUT || !paneW || viewMode !== 'split') {
            pane.style.removeProperty('width');
            pane.style.removeProperty('max-width');
            pane.style.removeProperty('min-width');
        } else {
            pane.style.width = `${Math.max(PANE_MIN, Math.min(paneMax(), paneW))}px`;
            pane.style.maxWidth = 'none';
            pane.style.minWidth = `${PANE_MIN}px`;
        }
        const grip = pane.querySelector(':scope > .pane-resizer');
        grip?.setAttribute('aria-valuemax', String(paneMax()));
        grip?.setAttribute('aria-valuenow', String(Math.round(pane.getBoundingClientRect().width)));
    }
    function ensurePaneResizer() {
        const pane = document.querySelector('.control-pane');
        if (!pane || POPOUT || pane.querySelector(':scope > .pane-resizer')) return;
        const grip = document.createElement('div');
        grip.className = 'pane-resizer';
        grip.title = 'Arraste ou use as setas para ajustar a largura · duplo clique volta ao padrão';
        grip.tabIndex = 0;
        grip.setAttribute('role', 'separator');
        grip.setAttribute('aria-orientation', 'vertical');
        grip.setAttribute('aria-label', 'Largura do painel');
        grip.setAttribute('aria-controls', pane.id);
        grip.setAttribute('aria-valuemin', String(PANE_MIN));
        pane.append(grip);
        grip.addEventListener('dblclick', () => { paneW = 0; saveAccountLayout(); applyPaneWidth(); });
        grip.addEventListener('keydown', (ev) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
            ev.preventDefault();
            const dockRight = $('workspace')?.classList.contains('split-dock-right');
            if (ev.key === 'Home') paneW = PANE_MIN;
            else if (ev.key === 'End') paneW = paneMax();
            else {
                const grow = (ev.key === 'ArrowRight') !== dockRight;
                const width = pane.getBoundingClientRect().width || paneW || 470;
                paneW = Math.max(PANE_MIN, Math.min(paneMax(), width + (grow ? 24 : -24)));
            }
            saveAccountLayout();
            applyPaneWidth();
        });
        grip.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            try { grip.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
            const startX = ev.clientX;
            const startW = pane.getBoundingClientRect().width;
            const dockRight = $('workspace')?.classList.contains('split-dock-right');
            document.body.classList.add('is-resizing');
            const move = (e) => {
                const delta = dockRight ? -(e.clientX - startX) : (e.clientX - startX);
                paneW = Math.round(startW + delta);
                applyPaneWidth();
            };
            const up = () => {
                grip.removeEventListener('pointermove', move);
                grip.removeEventListener('pointerup', up);
                grip.removeEventListener('pointercancel', up);
                document.body.classList.remove('is-resizing');
                paneW = Math.round(pane.getBoundingClientRect().width);
                saveAccountLayout();
            };
            grip.addEventListener('pointermove', move);
            grip.addEventListener('pointerup', up);
            grip.addEventListener('pointercancel', up);
        });
        applyPaneWidth();
        window.addEventListener('resize', applyPaneWidth);
    }

    function clearAccountSessionUi(acc) {
        const num = Number(acc);
        if (Array.isArray(hist[num])) hist[num].length = 0;
        eventCache.delete(num);
        for (let i = eventLog.length - 1; i >= 0; i--) {
            if (Number(eventLog[i]?.account ?? eventLog[i]?.acc) === num) eventLog.splice(i, 1);
        }
        const prevBellLen = bellFeed.length;
        bellFeed = bellFeed.filter((r) => Number(r?.acc) !== num);
        if (bellFeed.length !== prevBellLen) saveBellFeed();
        renderBell();
        if (num === activeAccount) lastHeroSig = '';
        const stage = $(`stageLive-${num}`);
        if (stage) {
            delete stage.dataset.sparkSig;
            delete stage.dataset.stageSig;
            delete stage.dataset.sig;
            const ul = stage.querySelector('.sl-events');
            if (ul) delete ul.dataset.sig;
        }
        const sumEl = document.querySelector(`.wv-slot[data-slot="${num}"] .wv-summary`);
        if (sumEl) {
            delete sumEl.dataset.sparkSig;
            delete sumEl.dataset.sig;
            delete sumEl.dataset.fastSig;
        }
        for (const view of logViews.values()) view.sig = '';
        renderMainLog();
        renderStageLive(num);
        renderWvSummaries();
    }

    window.nexoHubUI = { openSettings };
    window.hubUi = {
        openSettings,
        openConfigCopy,
        afterRender,
        onSubtab,
        clearAccountSessionUi,
        onViewMode: () => { setPopover('more', false); },
        onSelectAccount: () => {
            loadAccountLayout();
            syncMonitorVisibility();
            renderMonitorTilesMenu();
        },
        resetAccountLayout: () => {
            paneW = 0;
            cardState = {};
            sanitizeCards();
            saveAccountLayout();
            applyCards();
            applyPaneWidth();
        },
        afterViewMode: () => {
            buildDock();
            applyPaneWidth();
            if (viewMode === 'grid') applyGridLayout();
            for (const acc of ACCOUNTS) renderStageLive(acc);
            renderWvSummaries();
            if (viewMode === 'panels-grid') renderPcardsExtra();
        },
        renderWvSummaries,
        syncMenuState,
        onConfigDirty,
        getConfigDraft,
        onConfigFormRendered,
        getSettingsAccount: () => settingsAccount,
        routeToast,
        recordEvent,
        bellFromToast,
        renderMainLog,
        isPopout: () => Boolean(POPOUT),
    };

    // ===== ligação dos controles =====
    function wire() {
        const fxMode = $('fxMode');
        if (fxMode) {
            fxMode.value = window.nexoIcons?.getFx?.() || 'on';
            fxMode.addEventListener('change', () => { window.nexoIcons?.setFx?.(fxMode.value); syncMenuState(); });
        }
        const fontMode = $('fontMode');
        if (fontMode) {
            fontMode.value = window.nexoIcons?.getFont?.() || 'pixel';
            fontMode.addEventListener('change', () => window.nexoIcons?.setFont?.(fontMode.value));
        }
        const fontScale = $('fontScale');
        if (fontScale) {
            fontScale.value = window.nexoIcons?.getFontScale?.() || 'padrao';
            fontScale.addEventListener('change', () => window.nexoIcons?.setFontScale?.(fontScale.value));
        }
        const fontWeight = $('fontWeight');
        if (fontWeight) {
            fontWeight.value = window.nexoIcons?.getFontWeight?.() || 'regular';
            fontWeight.addEventListener('change', () => window.nexoIcons?.setFontWeight?.(fontWeight.value));
        }
        const AUTO_CAT_CARDS = {
            all: null,
            hunt: new Set(['gameAutos', 'huntControl', 'hunt', 'prey', 'capture']),
            farm: new Set(['presets', 'gameAutos', 'huntControl', 'hunt', 'capture', 'prey', 'buy', 'daily', 'autoEvents']),
            team: new Set(['team', 'trainer']),
            economy: new Set(['econ', 'utilities', 'auction', 'sniper', 'prices', 'advisor']),
            lives: new Set(['lives', 'alerts', 'link']),
        };
        const applyAutoCat = (cat = 'all') => {
            const allow = Object.hasOwn(AUTO_CAT_CARDS, cat) ? AUTO_CAT_CARDS[cat] : null;
            document.querySelectorAll('#autoCatTabs [data-auto-cat]').forEach((btn) => {
                const on = btn.dataset.autoCat === cat;
                btn.classList.toggle('active', on);
                btn.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            document.querySelectorAll('#tab-automation > .card[data-card]').forEach((card) => {
                card.classList.toggle('auto-cat-hidden', Boolean(allow && !allow.has(card.dataset.card)));
            });
        };
        $('autoCatTabs')?.addEventListener('click', (ev) => {
            const btn = ev.target.closest('[data-auto-cat]');
            if (btn) applyAutoCat(btn.dataset.autoCat);
        });
        const uiDensity = $('uiDensity');
        if (uiDensity) {
            uiDensity.value = window.nexoIcons?.getUiDensity?.() || 'padrao';
            uiDensity.addEventListener('change', () => window.nexoIcons?.setUiDensity?.(uiDensity.value));
        }
        if (POPOUT) setupPopout();
        else wireMonitorVisibility();
        installTips();
        document.addEventListener('keydown', onKey);
        document.addEventListener('click', (ev) => {
            const tip = ev.target.closest('.tip');
            if (tip) { ev.preventDefault(); ev.stopPropagation(); showTip(tip); return; }
            hideTip();
            if (!ev.target.closest('#bellWrap')) setPopover('bell', false);
            if (!ev.target.closest('#moreWrap')) setPopover('more', false);
            const activeMove = ev.target.closest('.card-move');
            document.querySelectorAll('.card-move[open]').forEach((d) => { if (d !== activeMove) d.open = false; });
        }, true);
        document.addEventListener('mouseover', (ev) => {
            const tip = ev.target.closest?.('.tip');
            if (tip) showTip(tip);
        });
        document.addEventListener('mouseout', (ev) => {
            const tip = ev.target.closest?.('.tip');
            if (tip && ev.relatedTarget?.closest?.('.tip') !== tip) hideTip();
        });
        document.addEventListener('focusin', (ev) => { if (ev.target.classList?.contains('tip')) showTip(ev.target); });
        document.addEventListener('focusout', (ev) => { if (ev.target.classList?.contains('tip')) hideTip(); });
        document.addEventListener('scroll', hideTip, true);
        window.addEventListener('resize', hideTip);
        window.addEventListener('nexo:accent-change', () => { lastAccColorsSig = ''; applyAccountColors(); });
        window.addEventListener('storage', (ev) => {
            if (['nexo.fx', 'nexo.font', 'nexo.fontScale', 'nexo.fontWeight', 'nexo.uiDensity', 'nexo.theme', 'nexo.layoutArt', 'nexo.topbarArt', 'nexo.backdrop', 'nexo.backdropInt', 'nexo.backdropCustom'].includes(ev.key)) syncMenuState();
            if ([MONITOR_EVENTS_H_KEY, MONITOR_EVENTS_H_SIDE_KEY, MONITOR_EVENTS_H_BOTTOM_KEY].includes(ev.key)) applyMonitorEventsHeight(null, getMonitorEventsOrient());
        });
        applyMonitorEventsHeight();
        document.addEventListener('pointerdown', (ev) => {
            const rz = ev.target.closest?.('.monitor-events-resizer[data-events-resize]');
            if (!rz) return;
            const frame = rz.closest('.monitor-summary-frame');
            const evEl = frame?.querySelector('.monitor-events');
            if (!frame || !evEl) return;
            ev.preventDefault();
            const orient = getMonitorEventsOrient(rz);
            const startY = Number(ev.clientY || 0);
            const startH = evEl.getBoundingClientRect().height || monitorEventsH || 100;
            const frameH = frame.getBoundingClientRect().height || 0;
            const maxH = frameH > 0 ? Math.max(96, Math.round(frameH * 0.72)) : 420;
            document.body.classList.add('is-resizing');
            rz.classList.add('dragging');
            try { rz.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
            const move = (e) => {
                const nextH = Math.round(Math.max(42, Math.min(maxH, startH + (startY - Number(e.clientY || 0)))));
                applyMonitorEventsHeight(nextH, orient);
            };
            const up = () => {
                document.removeEventListener('pointermove', move);
                document.removeEventListener('pointerup', up);
                document.removeEventListener('pointercancel', up);
                document.body.classList.remove('is-resizing');
                rz.classList.remove('dragging');
                LS.set(monitorEventsKeyFor(orient), monitorEventsH);
                LS.set(MONITOR_EVENTS_H_KEY, monitorEventsH);
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', up);
            document.addEventListener('pointercancel', up);
        });
        document.addEventListener('dblclick', (ev) => {
            const rz = ev.target.closest?.('.monitor-events-resizer[data-events-resize]');
            if (!rz) return;
            const orient = getMonitorEventsOrient(rz);
            applyMonitorEventsHeight(0, orient);
            LS.set(monitorEventsKeyFor(orient), 0);
            LS.set(MONITOR_EVENTS_H_KEY, 0);
        });

        $('btnBell')?.addEventListener('click', () => setPopover('bell', Boolean($('bellPopover')?.classList.contains('hidden'))));
        $('btnMore')?.addEventListener('click', () => setPopover('more', Boolean($('moreMenu')?.classList.contains('hidden'))));
        setupAutomationSettings();
        $('btnUpdateToggle')?.addEventListener('click', () => { setPopover('bell', false); setPopover('more', false); });
        $('btnPixToggle')?.addEventListener('click', () => { setPopover('bell', false); setPopover('more', false); });
        initBellConfig();
        $('bellPopover')?.addEventListener('click', (ev) => {
            const tabBtn = ev.target.closest('[data-bell-tab]');
            if (tabBtn) {
                if (bellTab === 'feed' && tabBtn.dataset.bellTab !== 'feed') markBellRead(bellAccFilter);
                bellTab = tabBtn.dataset.bellTab;
                bellCfgOpen = false;
                lastBellSig = '';
                renderBell();
                return;
            }
            const chip = ev.target.closest('[data-bell-acc]');
            if (chip) {
                markBellRead(bellAccFilter);
                bellAccFilter = Number(chip.dataset.bellAcc) || 0;
                lastBellSig = '';
                renderBell();
            }
        });
        $('btnBellCfg')?.addEventListener('click', () => { bellCfgOpen = !bellCfgOpen; lastBellSig = ''; renderBell(); });
        const changeBellPreference = (ev) => {
            const need = ev.target.closest('[data-bell-need]');
            if (need) {
                const k = need.dataset.bellNeed;
                bellNeedOff = need.checked ? bellNeedOff.filter((x) => x !== k) : [...new Set([...bellNeedOff, k])];
                LS.set(BELL_OFF_KEY, bellNeedOff);
                if (!ev.target.closest('#settingsBellOptions')) renderSettingsBellOptions();
                renderBell();
                return;
            }
            const evBox = ev.target.closest('[data-bell-ev]');
            if (evBox) { setBellChannel(evBox.dataset.bellEv, evBox.checked); renderBell(); }
        };
        $('bellCfg')?.addEventListener('change', changeBellPreference);
        $('settingsBellOptions')?.addEventListener('change', changeBellPreference);
        $('btnBellWipe')?.addEventListener('click', async () => {
            const accepted = await nexoConfirm({
                title: 'Limpar notificações',
                message: 'Apaga todas as notificações da lista do sino.',
                confirmLabel: 'Limpar',
                danger: true,
            });
            if (!accepted) return;
            bellFeed = [];
            saveBellFeed();
            lastBellSig = '';
            renderBell();
        });
        $('bellList')?.addEventListener('click', (ev) => {
            const rm = ev.target.closest('[data-bell-rm]');
            if (rm) {
                bellFeed = bellFeed.filter((r) => r.id !== Number(rm.dataset.bellRm));
                saveBellFeed(); lastBellSig = ''; renderBell();
                return;
            }
            const row = ev.target.closest('[data-bell-row]');
            if (row) {
                const r = bellFeed.find((x) => x.id === Number(row.dataset.bellRow));
                if (r) {
                    r.read = true;
                    saveBellFeed();
                    if (r.event === 'error' && !ACCOUNTS.includes(r.acc)) { lastBellSig = ''; renderBell(); void window.pokeHub?.showCrashLog?.(); }
                    else if (ACCOUNTS.includes(r.acc) && ['connections', 'automation'].includes(r.section)) openBellSettings(r.section, r.acc);
                    else if (ACCOUNTS.includes(r.acc)) goAccount(r.acc, 'activity');
                    else { lastBellSig = ''; renderBell(); }
                }
                return;
            }
            const act = ev.target.closest('[data-bell-act]');
            if (act) {
                const item = bellItems[Number(act.dataset.bell)];
                const fn = item?.actions?.[Number(act.dataset.bellAct)]?.[1];
                if (fn) fn();
                if (item && !/^(session|mw|err|pause|upd):/.test(item.key)) dismissBell([item.key]);
                return;
            }
            const x = ev.target.closest('[data-bell-dismiss]');
            if (x) dismissBell(bellKeys(bellItems[Number(x.dataset.bellDismiss)]));
        });
        $('btnBellClear')?.addEventListener('click', () => {
            if (bellTab === 'feed') { markBellRead(bellAccFilter); lastBellSig = ''; renderBell(); } else dismissBell(bellItems.flatMap(bellKeys));
        });

        document.querySelectorAll('[data-lang-pick]').forEach((b) => b.addEventListener('click', () => {
            window.nexoI18n?.setLang?.(b.dataset.langPick);
            syncMenuState();
        }));
        window.addEventListener('nexo:lang-change', () => syncMenuState());
        document.querySelectorAll('[data-theme-pick]').forEach((b) => b.addEventListener('click', () => { window.nexoIcons?.setTheme(b.dataset.themePick); syncMenuState(); }));
        wireAppearancePickerKeys($('themeSwatches'), '[data-theme-pick]');
        document.querySelectorAll('.bg-sw[data-bg-pick]').forEach((b) => b.addEventListener('click', () => { window.nexoIcons?.setBackdrop?.(b.dataset.bgPick); syncMenuState(); }));
        for (const group of document.querySelectorAll('#settingsBackdrop .bg-grid')) {
            wireAppearancePickerKeys(group, '[data-bg-pick]');
        }
        for (const [id, key] of [['bgC1', 'c1'], ['bgC2', 'c2']]) {
            $(id)?.addEventListener('input', (ev) => { window.nexoIcons?.setBackdropCustom?.({ [key]: ev.target.value }); syncMenuState(); });
        }
        document.querySelectorAll('[data-bgint-pick]').forEach((b) => b.addEventListener('click', () => { window.nexoIcons?.setBackdropIntensity?.(b.dataset.bgintPick); syncMenuState(); }));
        $('bgElem')?.addEventListener('change', (ev) => { window.nexoIcons?.setBackdropCustom?.({ elem: ev.target.value }); syncMenuState(); });
        $('accentSwatches')?.addEventListener('change', (ev) => {
            const ni = window.nexoIcons;
            ni?.setAccountAccent(editingAccount(), ev.target.value);
            applyAccountColors();
            syncMenuState();
        });
        const accentQuickPicker = $('accentQuickSwatches');
        accentQuickPicker?.addEventListener('click', (ev) => {
            const button = ev.target.closest('[data-accent-quick]');
            if (!button) return;
            window.nexoIcons?.setAccountAccent(editingAccount(), button.dataset.accentQuick);
            applyAccountColors();
            syncMenuState();
        });
        wireAppearancePickerKeys(accentQuickPicker, '[data-accent-quick]');
        const crestPicker = $('accountCrests');
        crestPicker?.addEventListener('click', (ev) => {
            const button = ev.target.closest('[data-crest-pick]');
            if (!button) return;
            window.nexoIcons?.setAccountCrest?.(editingAccount(), button.dataset.crestPick);
            syncMenuState();
        });
        wireAppearancePickerKeys(crestPicker, '[data-crest-pick]');
        $('btnAccentAll')?.addEventListener('click', () => {
            const ni = window.nexoIcons;
            ni?.setAccountAccent?.(editingAccount(), ni.accountAccent(editingAccount()), true);
            applyAccountColors();
            syncMenuState();
        });
        $('chkAccentNotifOnly')?.addEventListener('change', (ev) => {
            window.nexoIcons?.setAccentNotifOnly?.(ev.target.checked, editingAccount());
            applyAccountColors();
            syncMenuState();
        });
        $('uiAccentSwatches')?.addEventListener('change', (ev) => {
            const ni = window.nexoIcons;
            if (ev.target.value === 'account') ni?.setAccentNotifOnly(false, editingAccount());
            else {
                ni?.setAccentNotifOnly(true, editingAccount());
                ni?.setUiAccent(ev.target.value);
            }
            applyAccountColors();
            syncMenuState();
        });
        const onCustomUiAccent = (ev) => {
            window.nexoIcons?.setUiAccentCustom(ev.target.value);
            syncMenuState();
        };
        $('uiAccentCustom')?.addEventListener('input', onCustomUiAccent);
        $('uiAccentCustom')?.addEventListener('change', onCustomUiAccent);
        document.querySelectorAll('[data-hud-pos]').forEach((b) => b.addEventListener('click', () => setHudPos(b.dataset.hudPos)));
        $('btnPinActivityMenu')?.addEventListener('click', () => setActivityPinned(!activityPinned));
        $('btnPinActivity')?.addEventListener('click', () => setActivityPinned(!activityPinned));
        $('btnMiniHud')?.addEventListener('click', () => void toggleMiniHud());
        document.querySelectorAll('[data-wv-scale]').forEach((b) => b.addEventListener('click', () => window.nexoWvZoom?.setScale(Number(b.dataset.wvScale))));
        document.querySelectorAll('[data-wv-layout]').forEach((b) => b.addEventListener('click', () => window.nexoWvZoom?.setLayout(b.dataset.wvLayout)));
        $('btnShortcuts')?.addEventListener('click', showShortcuts);
        $('btnCopyDiagnostics')?.addEventListener('click', () => void copyDiagnostics());
        $('btnAwake')?.addEventListener('click', () => setTimeout(syncMenuState, 400));
        $('btnPopoutTab')?.addEventListener('click', () => {
            const tab = dockActive() && dockCols.length > 1 ? dockCols[focusCol] : (document.querySelector('.subtab.active')?.dataset.subtab || 'overview');
            void window.pokeHub.popout?.(tab, activeAccount);
        });
        window.pokeHub.onMiniHudState?.((open) => { miniHudOpen = open; syncMenuState(); });
        window.pokeHub.getMiniHudState?.().then((open) => { miniHudOpen = Boolean(open); syncMenuState(); }).catch(() => {});

        // layouts com nome
        $('btnLayoutSave')?.addEventListener('click', () => {
            $('layoutNameRow').classList.remove('hidden');
            $('layoutName').value = $('layoutSelect').value || '';
            $('layoutName').focus();
        });
        const saveNamed = () => {
            const name = $('layoutName').value.trim().slice(0, 32);
            if (!name) return;
            const layouts = LS.getObj(LAYOUTS_KEY);
            layouts[name] = currentLayout();
            LS.set(LAYOUTS_KEY, layouts);
            $('layoutNameRow').classList.add('hidden');
            renderLayoutSelect();
            $('layoutSelect').value = name;
        };
        $('btnLayoutNameOk')?.addEventListener('click', saveNamed);
        $('layoutName')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') saveNamed(); });
        $('layoutSelect')?.addEventListener('change', (ev) => {
            const layouts = LS.getObj(LAYOUTS_KEY);
            if (Object.hasOwn(layouts, ev.target.value)) applyLayout(layouts[ev.target.value]);
        });
        $('btnLayoutDelete')?.addEventListener('click', async () => {
            const sel = $('layoutSelect');
            const name = sel.value;
            if (!name || !Object.hasOwn(LS.getObj(LAYOUTS_KEY), name)) return;
            const accepted = await nexoConfirm({
                title: 'Excluir layout',
                message: `Excluir o layout "${name}"? Isso não pode ser desfeito.`,
                confirmLabel: 'Excluir',
                danger: true,
            });
            if (!accepted) return;
            const layouts = LS.getObj(LAYOUTS_KEY);
            delete layouts[name];
            LS.set(LAYOUTS_KEY, layouts);
            renderLayoutSelect();
        });

        // arrastar abas para as colunas do modo Só Painel
        document.querySelectorAll('.subtab[draggable]').forEach((b) => {
            b.addEventListener('dragstart', (ev) => {
                dragPanel = b.dataset.subtab;
                ev.dataTransfer.effectAllowed = 'move';
                ev.dataTransfer.setData('text/plain', dragPanel);
                document.body.classList.add('dragging-panel');
            });
            b.addEventListener('dragend', () => { dragPanel = ''; document.body.classList.remove('dragging-panel'); });
        });

        // configuração salva sozinha: o estado fica visível na barra do topo da aba
        if ($('cfgHint') && $('cfgScopeBar')) $('cfgScopeBar').append($('cfgHint'));
        $('cfgHint')?.addEventListener('click', (ev) => {
            if (ev.target.closest('#btnCfgUndo')) void undoSave();
            if (ev.target.closest('#btnCfgRetry')) void flushSave(editingAccount(), { retry: true });
        });
        $('btnCopyCfg')?.addEventListener('click', () => openConfigCopy('general'));
        $('btnCopySniperCfg')?.addEventListener('click', () => openConfigCopy('sniper'));
        $('btnCancelCfgCopy')?.addEventListener('click', () => $('copyConfigDialog').close());
        $('copyConfigDialog')?.addEventListener('cancel', (ev) => { if (copyBusy) ev.preventDefault(); });
        $('copyConfigForm')?.addEventListener('submit', (ev) => void copySelectedConfig(ev));
        $('copyConfigTargets')?.addEventListener('change', syncCopySubmitState);
        $('copyConfigSections')?.addEventListener('change', syncCopySubmitState);
        $('btnCopySelectAll')?.addEventListener('click', () => {
            if (copyBusy) return;
            const available = Array.from($('copyConfigTargets')?.querySelectorAll('input:not(:disabled)') || []);
            const nextChecked = !available.every((box) => box.checked);
            available.forEach((box) => { box.checked = nextChecked; });
            syncCopySubmitState();
        });
        $('accountTabs')?.addEventListener('pointerdown', () => void flushSave(), true);
        window.addEventListener('beforeunload', () => {
            if (saveFeedTimer) {
                clearTimeout(saveFeedTimer);
                saveFeedTimer = null;
                LS.set(BELL_FEED_KEY, limitedBellFeed(60));
            }
            for (const acc of ACCOUNTS) void flushSave(acc);
        });

        // ausência
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) markAway();
            else markBack(true);
        });
        window.addEventListener('blur', () => { if (!document.hidden) markAway(); });
        window.addEventListener('focus', () => markBack(false));

        setupCards();
        setupCardDrag();
        document.addEventListener('click', onCardClick);
        document.addEventListener('change', (ev) => {
            if (ev.target.matches('[data-card-column]')) moveCardToColumn(ev.target);
        });
        $('recordsStrip')?.addEventListener('click', async (ev) => {
            if (!ev.target.closest('#btnResetRecords')) return;
            const acc = activeAccount;
            const accepted = await nexoConfirm({
                title: 'Zerar recordes',
                message: `Apaga os recordes históricos da Conta ${acc} neste computador. Isso não pode ser desfeito.`,
                confirmLabel: 'Zerar recordes',
                danger: true,
            });
            if (!accepted) return;
            const map = readRecordsMap();
            delete map[String(acc)];
            LS.set(RECORDS_KEY, map);
            if ($('recordsStrip')) $('recordsStrip').dataset.sig = '';
            renderRecordsStrip();
        });
        $('presetBar')?.addEventListener('click', (ev) => {
            const btn = ev.target.closest('button[data-farm-preset]');
            if (!btn) return;
            const preset = BUILTIN_PRESETS[btn.dataset.farmPreset];
            if (preset) void applyFarmPreset(preset.label, preset.config);
        });
        $('btnSavePreset')?.addEventListener('click', () => {
            const inp = $('presetCustomName');
            const name = String(inp?.value || '').trim().slice(0, 24);
            if (!name) return;
            const custom = LS.getObj(PRESETS_KEY);
            custom[name] = readConfigForm();
            LS.set(PRESETS_KEY, custom);
            if (inp) inp.value = '';
            renderCustomPresets();
            setSaveState(`${IC('save')}Perfil "${escapeHtml(name)}" salvo`, 'ok');
        });
        $('presetCustomList')?.addEventListener('click', async (ev) => {
            const applyBtn = ev.target.closest('button[data-custom-preset]');
            if (applyBtn) {
                const name = applyBtn.dataset.customPreset;
                const custom = LS.getObj(PRESETS_KEY);
                if (Object.hasOwn(custom, name)) void applyFarmPreset(name, custom[name]);
                return;
            }
            const delBtn = ev.target.closest('button[data-del-preset]');
            if (delBtn) {
                const name = delBtn.dataset.delPreset;
                const accepted = await nexoConfirm({
                    title: 'Excluir perfil',
                    message: `Excluir o perfil "${name}"? Isso não pode ser desfeito.`,
                    confirmLabel: 'Excluir',
                    danger: true,
                });
                if (!accepted) return;
                const custom = LS.getObj(PRESETS_KEY);
                delete custom[name];
                LS.set(PRESETS_KEY, custom);
                renderCustomPresets();
            }
        });
        $('btnOvGoLives')?.addEventListener('click', () => goAccount(activeAccount, 'lives'));
        if (!POPOUT) {
            ensureActivityDock();
            buildDock();
            ensurePaneResizer();
        }
        syncMenuState();
        ensureAria(true); // depois disso o afterRender de cada tique chama, com limite de 3s
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire, { once: true });
    else wire();
})();
