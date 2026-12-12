// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Carregado no <head>: aplica tema e destaque antes da primeira pintura
// e injeta um único conjunto de ícones SVG (traço 2px, grade 24x24).
(function () {
    const root = document.documentElement;
    const THEMES = ['marinho', 'grafite', 'oled', 'contraste', 'indigo', 'floresta', 'cobre', 'meia-noite', 'vulcao', 'abissal', 'eclipse'];
    const FONT_MODES = ['pixel', 'clean', 'modern'];
    const FONT_SCALES = ['85', '92', '100', '110', '120'];
    const FONT_WEIGHTS = ['normal', 'regular', 'bold'];
    const UI_DENSITIES = ['compact', 'normal', 'comfortable'];
    const ACCENTS = ['azul', 'ciano', 'violeta', 'rosa', 'esmeralda', 'laranja', 'vermelho', 'amarelo', 'lima', 'turquesa', 'magenta', 'ardosia',
        'petroleo', 'safira', 'lavanda', 'rubi', 'coral', 'ambar', 'salvia', 'prata',
        'gelo', 'menta', 'ameixa', 'terracota', 'marfim', 'oliva'];
    const read = (k, fallback) => {
        try { return localStorage.getItem(k) || fallback; } catch { return fallback; }
    };
    const theme = read('nexo.theme', 'marinho');
    function applyLayoutArt(value) {
        const choice = THEMES.includes(value) || value === 'plain' ? value : 'theme';
        if (choice === 'theme') delete root.dataset.layoutArt;
        else root.dataset.layoutArt = choice;
        return choice;
    }
    applyLayoutArt(read('nexo.layoutArt', 'theme'));
    // Cenário do Pokémon desativado nos cards (limpa preferências antigas salvas)
    root.dataset.habitatStyle = 'off';
    const accent = read('nexo.accent', 'azul');
    if (THEMES.includes(theme) && theme !== 'marinho') root.dataset.theme = theme;

    // ===== Pixel art 32 bits: fundos e ícones =====
    // Cada desenho é uma grade de caracteres (uma letra por pixel) + a paleta do tema, convertida UMA vez
    // em data URI SVG (um <rect> por trecho horizontal, crispEdges). O CSS que usa isso fica em
    // pixel-backdrops.css; aqui só nascem as imagens. Letras: o contorno, d sombra, b base, m meia luz,
    // l luz, h brilho de 1 px, a e c cores de apoio do tema. "." é transparente.
    const PXPAL = {
        agua: { o: '#050e1c', d: '#09182f', b: '#0f2849', m: '#1d4d8a', l: '#3a86c8', h: '#9be0f5', a: '#1c4f8a', c: '#0a2f55' },
        fogo: { o: '#100505', d: '#230a08', b: '#35100c', m: '#5c1a0e', l: '#b23a0c', h: '#fbbf24', a: '#e8541c', c: '#7a2410' },
        planta: { o: '#05120a', d: '#0b2512', b: '#113a19', m: '#1b5726', l: '#2e7d36', h: '#79cf62', a: '#e2cf45', c: '#d6407a' },
        eletrico: { o: '#0c0a03', d: '#1a1606', b: '#282208', m: '#40370b', l: '#8f7a0e', h: '#fde047', a: '#f2c40f', c: '#5a4c0a' },
        gelo: { o: '#051318', d: '#0b2634', b: '#123d54', m: '#255f7a', l: '#5fb8d2', h: '#d8f6ff', a: '#4aa3c4', c: '#184d66' },
        lutador: { o: '#100605', d: '#260c09', b: '#3f130d', m: '#611e12', l: '#962f1b', h: '#d9644a', a: '#b8391c', c: '#33241a' },
        venenoso: { o: '#0c0512', d: '#1a0a27', b: '#290f3e', m: '#431c66', l: '#6e36a3', h: '#aee05a', a: '#7fc21a', c: '#386010' },
        terra: { o: '#100902', d: '#241506', b: '#3a210a', m: '#5e3510', l: '#935419', h: '#cf913a', a: '#7c4b15', c: '#281707' },
        voador: { o: '#0a1124', d: '#14204a', b: '#1e2f66', m: '#35529b', l: '#6f94d6', h: '#dcebff', a: '#9ab6ec', c: '#27407f' },
        psiquico: { o: '#13051a', d: '#26092f', b: '#3d114e', m: '#641e7a', l: '#a63f93', h: '#f5a3d0', a: '#e0409a', c: '#7f36ad' },
        inseto: { o: '#091103', d: '#182606', b: '#273a0a', m: '#40600f', l: '#6f9a1b', h: '#bde343', a: '#9bc424', c: '#1c2d06' },
        pedra: { o: '#0e0a07', d: '#211912', b: '#352a1f', m: '#524230', l: '#7e684c', h: '#b69d76', a: '#625038', c: '#170f0a' },
        fantasma: { o: '#09050f', d: '#130a23', b: '#1d0f37', m: '#301c57', l: '#533693', h: '#c4b0ff', a: '#9f84f5', c: '#26144a' },
        dragao: { o: '#070918', d: '#0e123a', b: '#171d58', m: '#26348c', l: '#4863d4', h: '#9db1ff', a: '#35b5ee', c: '#121a5e' },
        sombrio: { o: '#040406', d: '#0d0d12', b: '#17171f', m: '#262633', l: '#3e3e52', h: '#74748e', a: '#9b1c1c', c: '#561010' },
        aco: { o: '#090c10', d: '#141a23', b: '#212937', m: '#364152', l: '#5d6d84', h: '#aebcd0', a: '#44526a', c: '#18202b' },
        fada: { o: '#12071a', d: '#260f31', b: '#3d1849', m: '#652873', l: '#b863c0', h: '#ffd0ef', a: '#f06fb2', c: '#9440a8' },
        pokebola: { o: '#0a0a0e', d: '#16161d', b: '#212029', m: '#3a3a48', l: '#8a8da0', h: '#d4d8e6', a: '#b3262c', c: '#6e1519' },
        normal: { o: '#0f0c0a', d: '#1f1916', b: '#322a25', m: '#4d4139', l: '#7d6b5e', h: '#cfb9a4', a: '#8f3a3a', c: '#5c2828' },
        estrelas: { o: '#04061a', d: '#080c2e', b: '#0d1445', m: '#1a2778', l: '#4a5ccc', h: '#e8ecff', a: '#7fa2ff', c: '#10186a' },
        aurora: { o: '#050f0d', d: '#08241e', b: '#0c382d', m: '#13644f', l: '#27a67b', h: '#86efc4', a: '#6a3fcf', c: '#33208a' },
        nebulosa: { o: '#0b0615', d: '#150b2a', b: '#21103f', m: '#3a1b69', l: '#6a2fa8', h: '#e9a3ff', a: '#e0409a', c: '#2a1450' },
        crepusculo: { o: '#120610', d: '#240a1c', b: '#3b0f26', m: '#661a2a', l: '#c0451a', h: '#ffb347', a: '#f97316', c: '#5a1240' },
        oceano: { o: '#040b1a', d: '#07142e', b: '#0a2048', m: '#103a78', l: '#1d6fb8', h: '#7fd2f2', a: '#1a4fa0', c: '#082a58' },
    };
    const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const rgb2hex = (r) => `#${r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
    const mixHex = (a, b, t) => { const x = hex2rgb(a); const y = hex2rgb(b); return rgb2hex(x.map((v, i) => v + (y[i] - v) * t)); };
    // paleta escura derivada das duas cores do fundo "Seu"
    function customPal(c1, c2) {
        const ink = getComputedStyle(root).getPropertyValue('--bt-ink').trim() || '#0c1420';
        const baseInk = /^#[0-9a-f]{6}$/i.test(ink) ? ink : '#0c1420';
        const mid = mixHex(c1, c2, 0.5);
        return {
            o: mixHex(baseInk, c1, 0.05), d: mixHex(baseInk, c1, 0.12), b: mixHex(baseInk, c1, 0.2), m: mixHex(baseInk, c1, 0.34),
            l: mixHex(baseInk, mid, 0.55), h: mixHex(mid, '#ffffff', 0.6), a: mixHex(baseInk, c2, 0.55), c: mixHex(baseInk, c1, 0.45),
        };
    }

    // escurece de leve luz e brilho: o fundo fica presente sem competir com os cards
    const DIM = { m: 0.08, l: 0.2, h: 0.3, a: 0.2, c: 0.08 };
    const dimPal = (p) => { const out = { ...p }; for (const [k, t] of Object.entries(DIM)) out[k] = mixHex(p[k], p.o, t); return out; };

    const mkGrid = (w, h, ch) => Array.from({ length: h }, () => Array(w).fill(ch));
    const stamp = (g, spr, x0, y0) => {
        const H = g.length; const W = g[0].length;
        spr.forEach((row, j) => { for (let i = 0; i < row.length; i += 1) if (row[i] !== '.') g[(y0 + j) % H][(x0 + i) % W] = row[i]; });
    };
    const dots = (g, c, pts) => { for (const [x, y] of pts) g[y][x] = c; };
    const rowsOf = (g) => g.map((r) => r.join(''));
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const bay = (x, y) => BAYER[((y & 3) * 4) + (x & 3)] / 16;
    // quantiza v (0..1) numa rampa de letras com dithering ordenado (xadrez nas transições)
    function ramp(v, ls, x, y) {
        const n = ls.length - 1; const t = Math.max(0, Math.min(1, v)) * n; const i = Math.floor(t);
        return ls[Math.min(n, i + (t - i > bay(x, y) ? 1 : 0))];
    }
    const gen16 = (fn) => Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => fn(x, y)).join(''));
    const TAU = Math.PI * 2;
    // Voronoi com borda: pedras facetadas e terra rachada, sempre emendando nas bordas do tile
    function voronoi(seeds, tones, edge, light) {
        const near = (x, y) => {
            let best = 1e9; let bi = 0;
            seeds.forEach(([sx, sy], i) => {
                let dx = Math.abs(x - sx); dx = Math.min(dx, 16 - dx);
                let dy = Math.abs(y - sy); dy = Math.min(dy, 16 - dy);
                const d = (dx * dx) + (dy * dy);
                if (d < best) { best = d; bi = i; }
            });
            return bi;
        };
        const id = (x, y) => near((x + 16) % 16, (y + 16) % 16);
        const isEdge = (x, y) => { const c = id(x, y); return id(x + 1, y) !== c || id(x, y + 1) !== c; };
        return gen16((x, y) => {
            if (isEdge(x, y)) return edge;
            if (isEdge(x - 1, y) || isEdge(x, y - 1)) return light;
            return tones[id(x, y) % tones.length];
        });
    }

    // sprites (usados nos tiles e nos detalhes esparsos)
    const SP = {
        crest: ['.mmlhhlmm.', 'm........m', '..d.d.d.d.'],
        bubble: ['.lh.', 'l..l', 'l..l', '.ll.'],
        ripple: ['...lhhhl...', '.ll.....ll.', 'l.........l', '.ll.....ll.', '...lllll...'],
        tuft: ['.l.l.', '.mlm.', 'm.m.m', '.d.d.'],
        flower: ['.c.c.', '..a..', '.c.c.', '..l..', '..m..'],
        bush: ['..ooooo..', '.ohhllmmo', 'ohhllllmo', 'olllllmmo', '.ooooooo.'],
        bolt: ['..hh.', '.hh..', 'hhhh.', '..hh.', '.hh..', 'hh...'],
        crystal: ['...h...', '.h.h.h.', '..hhh..', 'hhhlhhh', '..hhh..', '.h.h.h.', '...h...'],
        impact: ['l..l..l', '.l.l.l.', '..lll..', 'lllhlll', '..lll..', '.l.l.l.', 'l..l..l'],
        blob: ['.aaa.', 'aahaa', '.aaa.'],
        pebble: ['.mmm..', 'mlllm.', '.ooo..'],
        cloud: ['...hhhh....', '.hhllllhh..', 'hllllllllhh', 'mmmmmmmmmmm'],
        spark: ['...h...', '...h...', '..hlh..', 'hhhlhhh', '..hlh..', '...h...', '...h...'],
        shard: ['..l..', '.lhl.', 'lhhhl', 'lhhml', '.lml.', '..m..'],
        beetle: ['..o.o..', '.oaaao.', 'oaahaao', 'oaaaaao', '.oaaao.', '..o.o..'],
        boulder: ['..oooooo..', '.ommmllhlo', 'ommmlllllo', 'ombbbmmmmo', '.obbbbbbo.', '..oooooo..'],
        ghost: ['..hhhh..', '.llllll.', 'llolloll', 'llllllll', 'llllllll', 'llllllll', 'lm.ll.ml', 'm..mm..m'],
        egg: ['..lll..', '.lhhll.', 'lhhllll', 'llllall', 'lalllll', 'lllllal', 'mlllllm', '.mlllm.', '..mmm..'],
        moon: ['..hhh.', '.hh...', 'hh....', 'hh....', 'hh....', 'hh....', '.hh..h', '..hhh.'],
        eyes: ['a.....a', 'aa...aa', '.a...a.'],
        rivet: ['.lll.', 'lhhlm', 'lhllm', '.mmm.'],
        heart: ['.aa.aa.', 'ahhaaaa', 'aahaaaa', '.aaaaa.', '..aaa..', '...a...'],
        plus: ['..h..', '..h..', 'hhlhh', '..h..', '..h..'],
        ember: ['..h..', '.hah.', '.aaa.', 'caaac', '.ccc.'],
        lava: ['..cccc...', '.caaaac..', 'caahhaac.', '.cccccc..'],
        bird: ['o...o', '.o.o.', '..o..'],
        fish: ['..ll....', '.llllll.', 'lllllhll', '.llllll.', '..ll...l'],
        crack: ['m.......', '.mm.....', '...mm...', '.....mm.'],
        tomb: ['..mmmm..', '.mllllm.', '.mllllm.', '.mlmmlm.', '.mllllm.', '.mllllm.'],
    };
    // pokébola de pixel: contorno, tampa vermelha, base clara, faixa e botão
    function ball(n) {
        const g = mkGrid(n, n, '.'); const c = (n - 1) / 2;
        for (let y = 0; y < n; y += 1) {
            for (let x = 0; x < n; x += 1) {
                const d = Math.hypot(x - c, y - c);
                if (d > n / 2) continue;
                let ch;
                if (d > (n / 2) - 1) ch = 'o';
                else if (Math.abs(y - c) < 0.7) ch = d < 1.1 ? 'h' : 'o';
                else ch = y < c ? (x + y < c + 1 ? 'a' : 'c') : (x + y < c + n / 2 ? 'l' : 'm');
                g[y][x] = ch;
            }
        }
        return rowsOf(g);
    }
    SP.ball8 = ball(8);
    SP.ball9 = ball(9);
    SP.ball11 = ball(11);

    // ---- tiles base 16x16 (emendam em todos os lados) ----
    const TL = {};
    TL.agua = () => {
        const g = mkGrid(16, 16, 'b');
        dots(g, 'd', [[1, 6], [9, 6], [14, 1], [6, 13], [13, 14]]);
        dots(g, 'm', [[12, 5], [13, 5], [5, 13], [6, 13], [2, 15], [8, 0]]);
        stamp(g, SP.crest, 3, 1); stamp(g, SP.crest, 11, 9); stamp(g, SP.crest, 14, 4); stamp(g, SP.crest, 0, 13);
        return rowsOf(g);
    };
    TL.fogo = () => {
        const g = mkGrid(16, 16, 'b');
        dots(g, 'd', [[1, 1], [2, 1], [10, 2], [11, 2], [13, 13], [14, 13], [4, 14], [5, 14], [9, 11], [3, 3]]);
        dots(g, 'm', [[6, 2], [12, 4], [3, 11], [9, 14], [14, 9], [1, 13]]);
        const ys = [7, 7, 6, 6, 5, 5, 6, 7, 8, 8, 9, 9, 8, 7, 7, 7];
        ys.forEach((y, x) => {
            g[y - 1][x] = 'c'; g[y + 1][x] = 'c';
            g[y][x] = x % 4 === 1 ? 'h' : 'a';
        });
        dots(g, 'l', [[2, 4], [3, 4], [10, 10], [11, 10], [6, 8], [7, 6]]);
        dots(g, 'o', [[0, 4], [15, 10], [4, 4], [8, 6]]);
        return rowsOf(g);
    };
    TL.planta = () => {
        const g = mkGrid(16, 16, 'b');
        dots(g, 'd', [[1, 6], [8, 3], [13, 7], [6, 12], [14, 14], [10, 0], [2, 13], [11, 5]]);
        dots(g, 'm', [[5, 8], [12, 1], [0, 10], [9, 14], [15, 4]]);
        stamp(g, SP.tuft, 2, 0); stamp(g, SP.tuft, 10, 8);
        return rowsOf(g);
    };
    TL.eletrico = () => {
        const g = mkGrid(16, 16, 'b');
        for (let i = 0; i < 16; i += 1) { g[0][i] = 'm'; g[i][0] = 'm'; g[15][i] = 'd'; g[i][15] = 'd'; }
        g[0][0] = 'l'; g[15][15] = 'o';
        for (let y = 2; y < 14; y += 1) for (let x = 2; x < 14; x += 1) if (((x + y) & 1) === 0 && (x < 5 || x > 10) && (y < 5 || y > 10)) g[y][x] = 'd';
        dots(g, 'l', [[3, 3], [12, 3], [3, 12], [12, 12]]);
        stamp(g, SP.bolt, 5, 4);
        dots(g, 'o', [[3, 4], [12, 4], [3, 13], [12, 13]]);
        return rowsOf(g);
    };
    TL.gelo = () => gen16((x, y) => {
        const d1 = (x - y + 16) % 16; const d2 = (x + y) % 16;
        if (d1 === 0) return (x + y) % 5 === 0 ? 'h' : 'l';
        if (d1 === 1 || d1 === 15) return 'm';
        if (d2 === 8) return 'a';
        const v = 0.45 + (0.35 * Math.sin((TAU * (x + y)) / 16)) + (0.15 * Math.sin((TAU * (x - (2 * y))) / 16));
        return ramp(v, ['d', 'b', 'm', 'a'], x, y);
    });
    TL.lutador = () => gen16((x, y) => {
        const br = y >> 2; const iy = y & 3;
        const xs = (x + (br % 2 ? 4 : 0)) % 8;
        if (iy === 3) return 'o';
        if (xs === 7) return 'd';
        const tone = ((br * 5) + (((x + (br % 2 ? 4 : 0)) >> 3) * 3)) % 4;
        if (iy === 0) return tone === 1 ? 'l' : 'm';
        if (xs === 0) return 'm';
        return tone === 2 ? 'd' : 'b';
    });
    TL.venenoso = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if (((x + y) & 1) === 0 && ((x >> 2) + (y >> 2)) % 3 === 0) g[y][x] = 'd';
        stamp(g, SP.bubble, 2, 2); stamp(g, SP.bubble, 10, 9); stamp(g, SP.bubble, 12, 1);
        dots(g, 'm', [[6, 7], [7, 7], [4, 12], [5, 12], [5, 13]]);
        dots(g, 'a', [[8, 13], [9, 13], [9, 12], [1, 9]]);
        dots(g, 'c', [[8, 14], [9, 14], [1, 10]]);
        return rowsOf(g);
    };
    TL.terra = () => voronoi([[2, 3], [10, 2], [13, 10], [5, 11], [8, 7]], ['b', 'b', 'a', 'b', 'a'], 'o', 'm');
    TL.pedra = () => voronoi([[3, 3], [11, 4], [7, 9], [14, 13], [2, 13], [9, 14]], ['d', 'b', 'm', 'b', 'a', 'd'], 'o', 'l');
    TL.voador = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if (((x + y) & 1) === 0 && y > 10) g[y][x] = 'd';
        stamp(g, SP.cloud, 1, 2); stamp(g, SP.cloud, 9, 10);
        dots(g, 'h', [[13, 5], [5, 13], [14, 6]]);
        return rowsOf(g);
    };
    TL.psiquico = () => gen16((x, y) => {
        const u = (x + y) % 8; const v = (x - y + 16) % 8;
        if (u === 0 && v === 0) return 'h';
        if (u === 0 || v === 0) return 'l';
        if (u === 1 || v === 1) return 'm';
        const cell = ((x + y) >> 3) + ((x - y + 16) >> 3);
        return cell % 2 ? (((x + y) & 1) ? 'b' : 'd') : (((x + y) & 1) ? 'c' : 'b');
    });
    TL.inseto = () => {
        const g = mkGrid(16, 16, 'd');
        const oct = ['..oooo..', '.ohhbbo.', 'ohbbbbbo', 'obbbbbmo', 'obbbbbmo', 'obbbbmmo', '.obmmmo.', '..oooo..'];
        stamp(g, oct, 0, 0); stamp(g, oct, 8, 0); stamp(g, oct, 4, 8); stamp(g, oct, 12, 8);
        dots(g, 'a', [[3, 3], [11, 3], [7, 11], [15, 11]]);
        return rowsOf(g);
    };
    TL.fantasma = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if (((x + (y >> 1)) & 3) === 0 && (y & 1) === 0) g[y][x] = 'd';
        dots(g, 'h', [[3, 2], [12, 6], [7, 12]]);
        dots(g, 'l', [[10, 1], [1, 8], [14, 13], [5, 5]]);
        dots(g, 'm', [[9, 8], [8, 8], [2, 14], [3, 14], [13, 10]]);
        return rowsOf(g);
    };
    TL.dragao = () => {
        const g = mkGrid(16, 16, 'o');
        const sc = ['.mmmmmm.', 'mbbbllbm', 'obbbbbbo', '.obbbbo.', '..oooo..'];
        for (let r = 0; r < 4; r += 1) for (let k = 0; k < 2; k += 1) stamp(g, sc, (k * 8) + ((r % 2) * 4), r * 4);
        return rowsOf(g);
    };
    TL.sombrio = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if ((x + y) % 8 === 0) g[y][x] = 'd';
        for (const [x0, y0] of [[2, 1], [10, 9]]) for (let k = 0; k < 3; k += 1) for (let i = 0; i < 5; i += 1) g[(y0 + i) % 16][(x0 + k * 2 + i) % 16] = i === 4 ? 'a' : 'l';
        dots(g, 'm', [[14, 3], [5, 12], [6, 11]]);
        dots(g, 'c', [[14, 14], [4, 6]]);
        return rowsOf(g);
    };
    TL.aco = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 2; y < 14; y += 3) for (let x = 3; x < 13; x += 1) if (((x * 3) + y) % 7 < 3) g[y][x] = 'd';
        for (let i = 0; i < 16; i += 1) { g[0][i] = 'l'; g[i][0] = 'm'; g[15][i] = 'o'; g[i][15] = 'd'; }
        stamp(g, ['lh', 'mo'], 2, 2); stamp(g, ['lh', 'mo'], 12, 2); stamp(g, ['lh', 'mo'], 2, 12); stamp(g, ['lh', 'mo'], 12, 12);
        return rowsOf(g);
    };
    TL.fada = () => {
        const g = mkGrid(16, 16, 'b');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if (((x + y) & 1) === 0 && (((x >> 1) + (y >> 1)) & 3) === 0) g[y][x] = 'm';
        stamp(g, SP.plus, 1, 1); stamp(g, SP.plus, 9, 9);
        dots(g, 'a', [[11, 3], [12, 3], [4, 11], [5, 11], [12, 12]]);
        dots(g, 'h', [[13, 4], [8, 6], [2, 8]]);
        return rowsOf(g);
    };
    TL.pokebola = () => {
        const g = mkGrid(16, 16, 'd');
        for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) if (((x + y) & 1) === 0) g[y][x] = 'b';
        stamp(g, SP.ball8, 0, 0); stamp(g, SP.ball8, 8, 8);
        return rowsOf(g);
    };
    TL.normal = () => gen16((x, y) => {
        const lx = x & 7; const ly = y & 7; const light = (((x >> 3) + (y >> 3)) & 1) === 0;
        if (lx === 7 || ly === 7) return 'o';
        if (lx === 0 || ly === 0) return light ? 'm' : 'b';
        if (light && lx === 2 && ly === 2) return 'm';
        return light ? 'b' : 'd';
    });
    TL.estrelas = () => {
        const g = gen16((x, y) => ramp(0.3, ['d', 'b'], x, y)).map((r) => r.split(''));
        dots(g, 'h', [[3, 2], [11, 5], [7, 11], [14, 13]]);
        dots(g, 'l', [[8, 1], [1, 8], [12, 10], [5, 14], [15, 2]]);
        dots(g, 'a', [[10, 14], [2, 12]]);
        stamp(g, ['.l.', 'lhl', '.l.'], 3, 5);
        return rowsOf(g);
    };
    TL.aurora = () => gen16((x, y) => {
        const v1 = 0.5 + (0.5 * Math.sin((TAU * (x + y)) / 16 + (1.3 * Math.sin((TAU * x) / 16))));
        const v2 = 0.5 + (0.5 * Math.sin((TAU * (x - y)) / 16 + (1.1 * Math.sin((TAU * y) / 16))));
        if (v2 > 0.86) return ramp((v2 - 0.86) * 7, ['c', 'a'], x, y);
        return ramp(v1 * 0.85, ['d', 'b', 'm', 'l'], x, y);
    });
    TL.nebulosa = () => gen16((x, y) => {
        const v = 0.45 + (0.22 * Math.sin((TAU * x) / 16 + 1)) + (0.2 * Math.sin((TAU * y) / 16)) + (0.14 * Math.sin((TAU * (x + (2 * y))) / 16));
        if ((x * 5 + y * 11) % 37 === 0) return 'h';
        return ramp(v, ['d', 'b', 'c', 'm', 'a'], x, y);
    });
    TL.crepusculo = () => gen16((x, y) => {
        const v = 0.5 + (0.5 * Math.sin((TAU * y) / 16 + (0.35 * Math.sin((TAU * x) / 16))));
        return ramp(v * 0.8, ['d', 'b', 'c', 'm', 'a'], x, y);
    });
    TL.oceano = () => gen16((x, y) => {
        const v = 0.5 + (0.5 * Math.sin((TAU * (y + (2.5 * Math.sin((TAU * x) / 16)))) / 16));
        if (v > 0.97) return 'h';
        return ramp(v * 0.9, ['d', 'b', 'm', 'l'], x, y);
    });
    // fundo "Seu" sem tipo: ondas diagonais com dithering
    TL.custom = () => gen16((x, y) => {
        const v = 0.5 + (0.28 * Math.sin((TAU * (x + y)) / 16)) + (0.18 * Math.sin((TAU * (x - (2 * y))) / 16));
        if ((x * 3 + y * 7) % 29 === 0) return 'h';
        return ramp(v, ['d', 'b', 'm', 'l', 'a'], x, y);
    });

    // ---- detalhes esparsos (grade 56x56, escala própria para quebrar a repetição do tile) ----
    const DT = {
        agua: [['ripple', 6, 8], ['ripple', 36, 32], ['bubble', 28, 6], ['bubble', 12, 44], ['bubble', 48, 14]],
        fogo: [['lava', 8, 10], ['ember', 38, 6], ['lava', 30, 36], ['ember', 10, 40]],
        planta: [['bush', 6, 10], ['flower', 36, 8], ['flower', 22, 36], ['bush', 40, 40], ['flower', 8, 44]],
        eletrico: [['bolt', 8, 8], ['bolt', 38, 28], ['rivet', 24, 12], ['rivet', 10, 40]],
        gelo: [['crystal', 8, 10], ['crystal', 36, 34], ['spark', 28, 6], ['spark', 12, 44]],
        lutador: [['impact', 8, 8], ['impact', 36, 34], ['crack', 26, 8]],
        venenoso: [['bubble', 8, 8], ['blob', 30, 12], ['bubble', 40, 38], ['blob', 10, 40]],
        terra: [['pebble', 8, 10], ['crack', 30, 8], ['pebble', 36, 36], ['crack', 8, 42]],
        voador: [['cloud', 6, 8], ['cloud', 34, 30], ['spark', 40, 6]],
        psiquico: [['spark', 8, 8], ['shard', 34, 10], ['spark', 28, 38], ['shard', 8, 40]],
        inseto: [['beetle', 8, 10], ['beetle', 36, 34], ['blob', 30, 8]],
        pedra: [['boulder', 6, 8], ['pebble', 34, 14], ['boulder', 32, 38], ['pebble', 8, 42]],
        fantasma: [['ghost', 8, 8], ['spark', 36, 6], ['ghost', 34, 34], ['tomb', 10, 40]],
        dragao: [['egg', 8, 8], ['spark', 34, 12], ['egg', 36, 36]],
        sombrio: [['moon', 8, 8], ['eyes', 34, 14], ['eyes', 12, 42], ['moon', 40, 36]],
        aco: [['rivet', 8, 8], ['rivet', 34, 8], ['rivet', 20, 36], ['rivet', 44, 40]],
        fada: [['heart', 8, 8], ['plus', 34, 10], ['heart', 34, 36], ['plus', 10, 42]],
        pokebola: [['ball11', 8, 8], ['ball11', 34, 32]],
        normal: [['ball9', 8, 8], ['ball9', 34, 34]],
        estrelas: [['spark', 8, 8], ['spark', 36, 30], ['plus', 28, 6], ['plus', 10, 42]],
        aurora: [['spark', 8, 8], ['spark', 36, 34], ['plus', 26, 12]],
        nebulosa: [['spark', 8, 8], ['plus', 34, 14], ['spark', 30, 38], ['plus', 10, 38]],
        crepusculo: [['bird', 8, 8], ['bird', 30, 22], ['bird', 40, 8]],
        oceano: [['fish', 8, 10], ['bubble', 34, 14], ['fish', 32, 38], ['bubble', 12, 40]],
        custom: [['spark', 8, 8], ['plus', 34, 30], ['plus', 10, 40]],
    };
    function detailRows(key) {
        const g = mkGrid(56, 56, '.');
        for (const [s, x, y] of DT[key] || []) stamp(g, SP[s], x, y);
        return rowsOf(g);
    }

    // ---- faixa de horizonte (grade 32x16, repete na horizontal): silhueta de pixel no rodapé ----
    function horizonRows(shapes) {
        const W = 32; const H = 16; const hs = Array(W).fill(0);
        for (let x = 0; x < W; x += 1) {
            for (const [cx, hh, sl, kind] of shapes) {
                let dx = Math.abs(x - cx); dx = Math.min(dx, W - dx);
                let v;
                if (kind === 'rect') v = dx <= sl ? hh : 0;
                else if (kind === 'round') v = Math.round(hh - ((dx * dx) / sl));
                else v = Math.round(hh - (dx * sl));
                if (v > hs[x]) hs[x] = v;
            }
        }
        const g = mkGrid(W, H, '.');
        for (let x = 0; x < W; x += 1) {
            for (let y = H - hs[x]; y < H; y += 1) {
                const top = y - (H - hs[x]);
                g[y][x] = top === 0 ? 'm' : (top === 1 ? 'b' : (y === H - 1 ? 'o' : 'd'));
            }
        }
        return rowsOf(g);
    }
    const HZ = {
        planta: [[4, 13, 1.6, 't'], [11, 9, 1.4, 't'], [19, 14, 1.7, 't'], [27, 10, 1.5, 't']],
        agua: [[3, 4, 3, 'round'], [10, 5, 4, 'round'], [17, 4, 3, 'round'], [24, 6, 5, 'round'], [30, 3, 2, 'round']],
        pedra: [[5, 11, 2.4, 't'], [13, 7, 2, 't'], [22, 13, 2.8, 't'], [28, 6, 2, 't']],
        gelo: [[4, 10, 2.2, 't'], [11, 13, 2.8, 't'], [19, 8, 2, 't'], [26, 12, 2.6, 't']],
        fogo: [[3, 9, 2, 't'], [8, 13, 3, 't'], [14, 8, 2.2, 't'], [21, 14, 3.2, 't'], [27, 10, 2.4, 't']],
        terra: [[8, 7, 14, 'round'], [24, 5, 10, 'round'], [16, 12, 30, 'round']],
        fantasma: [[4, 10, 2, 'rect'], [11, 7, 1, 'rect'], [19, 11, 2, 'rect'], [27, 8, 1, 'rect']],
        eletrico: [[4, 14, 3, 't'], [12, 7, 2, 't'], [20, 14, 3, 't'], [28, 7, 2, 't']],
        dragao: [[3, 8, 2, 't'], [8, 12, 3, 't'], [13, 9, 2.4, 't'], [19, 14, 3.4, 't'], [25, 9, 2.4, 't'], [30, 11, 3, 't']],
        voador: [[5, 6, 6, 'round'], [14, 8, 8, 'round'], [24, 5, 5, 'round']],
        inseto: [[2, 7, 2.4, 't'], [6, 5, 2, 't'], [11, 8, 2.6, 't'], [16, 6, 2, 't'], [21, 9, 2.8, 't'], [26, 5, 2, 't'], [30, 7, 2.4, 't']],
        psiquico: [[4, 9, 1.6, 't'], [9, 13, 2.2, 't'], [16, 8, 1.4, 't'], [22, 12, 2, 't'], [28, 9, 1.6, 't']],
        fada: [[6, 6, 4, 'round'], [13, 9, 6, 'round'], [22, 7, 5, 'round'], [29, 5, 3, 'round']],
        sombrio: [[3, 12, 3, 't'], [9, 8, 2.4, 't'], [15, 14, 3.4, 't'], [22, 9, 2.4, 't'], [28, 13, 3.2, 't']],
        aco: [[3, 9, 2, 'rect'], [8, 13, 1, 'rect'], [12, 7, 2, 'rect'], [18, 12, 2, 'rect'], [24, 8, 1, 'rect'], [28, 11, 2, 'rect']],
        normal: [[4, 8, 3, 'rect'], [12, 11, 2, 'rect'], [20, 7, 3, 'rect'], [28, 10, 2, 'rect']],
        estrelas: [[6, 8, 0.9, 't'], [16, 11, 1, 't'], [26, 7, 0.8, 't']],
        aurora: [[5, 9, 1, 't'], [15, 12, 1.1, 't'], [25, 8, 0.9, 't']],
        nebulosa: [[8, 6, 12, 'round'], [22, 8, 14, 'round']],
        crepusculo: [[6, 7, 14, 'round'], [18, 9, 16, 'round'], [28, 5, 8, 'round']],
        lutador: [[3, 9, 2, 'rect'], [10, 12, 2, 'rect'], [18, 8, 2, 'rect'], [25, 13, 2, 'rect']],
        venenoso: [[4, 7, 5, 'round'], [11, 10, 7, 'round'], [19, 6, 4, 'round'], [26, 9, 6, 'round']],
        pokebola: [[6, 9, 6, 'round'], [16, 11, 8, 'round'], [26, 9, 6, 'round']],
        oceano: [[3, 5, 3, 'round'], [9, 4, 3, 'round'], [16, 6, 4, 'round'], [23, 4, 3, 'round'], [29, 5, 3, 'round']],
    };

    // ---- ícones pixel 12x12 (máscara: "#" cheio). Mesmos nomes do conjunto vetorial; o que falta continua vetorial ----
    const PXI_SRC = {
        x: `
            ............
            .##......##.
            ..##....##..
            ...##..##...
            ....####....
            .....##.....
            .....##.....
            ....####....
            ...##..##...
            ..##....##..
            .##......##.
            ............
        `,
        check: `
            ............
            ............
            ..........##
            .........##.
            ........##..
            ##.....##...
            .##...##....
            ..##.##.....
            ...###......
            ....#.......
            ............
            ............
        `,
        play: `
            ............
            ..##........
            ..####......
            ..######....
            ..########..
            ..##########
            ..##########
            ..########..
            ..######....
            ..####......
            ..##........
            ............
        `,
        pause: `
            ............
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ..###..###..
            ............
        `,
        alert: `
            ............
            .....##.....
            ....####....
            ....#..#....
            ...##..##...
            ...#.##.#...
            ..##.##.##..
            ..#..##..#..
            .##......##.
            .#...##...#.
            ############
            ............
        `,
        bell: `
            .....##.....
            ....####....
            ...######...
            ...######...
            ...######...
            ..########..
            ..########..
            .##########.
            ############
            ............
            .....##.....
            ............
        `,
        sparkles: `
            ............
            ....#.......
            ...###...#..
            ...###..###.
            .#######.#..
            #########...
            .#######....
            ...###......
            ...###......
            ....#.......
            ............
            ............
        `,
        star: `
            ............
            .....##.....
            .....##.....
            ....####....
            ############
            .##########.
            ..########..
            ..########..
            .####..####.
            .###....###.
            .##......##.
            ............
        `,
        gift: `
            ............
            ...##..##...
            ..#..##..#..
            ..#..##..#..
            ############
            #####..#####
            ############
            .####..####.
            .####..####.
            .####..####.
            .####..####.
            .##########.
        `,
        cart: `
            ##..........
            .#..........
            .#.#########
            .#..#######.
            .#..#######.
            .#...#####..
            .##########.
            ............
            ...##...##..
            ...##...##..
            ............
            ............
        `,
        pin: `
            ..########..
            ...######...
            ...######...
            ...######...
            ..########..
            .##########.
            .....##.....
            .....##.....
            .....##.....
            .....#......
            ............
            ............
        `,
        external: `
            .......#####
            ..........##
            .#####...#.#
            .#......#..#
            .#.....#...#
            .#....#.....
            .#.......#..
            .#.......#..
            .#.......#..
            .#.......#..
            .#########..
            ............
        `,
        maximize: `
            ............
            .###....###.
            .#........#.
            .#........#.
            ............
            ............
            ............
            ............
            .#........#.
            .#........#.
            .###....###.
            ............
        `,
        minimize: `
            ............
            ............
            ...#....#...
            ...#....#...
            .####..####.
            ............
            ............
            .####..####.
            ...#....#...
            ...#....#...
            ............
            ............
        `,
        split: `
            .##########.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .##########.
            ............
            ............
        `,
        grid: `
            ............
            .####.####..
            .####.####..
            .####.####..
            .####.####..
            ............
            .####.####..
            .####.####..
            .####.####..
            .####.####..
            ............
            ............
        `,
        panel: `
            .##########.
            .##########.
            .#........#.
            .##########.
            .#..#.....#.
            .#..#.....#.
            .#..#.....#.
            .#..#.....#.
            .##########.
            ............
            ............
            ............
        `,
        cards: `
            ............
            .###..###...
            .###..###...
            .###..###...
            ............
            .###..###...
            .###..###...
            .###..###...
            ............
            ............
            ............
            ............
        `,
        columns: `
            .##########.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .#..#..#..#.
            .##########.
            ............
            ............
        `,
        more: `
            ............
            ............
            ............
            ............
            ............
            .##..##..##.
            .##..##..##.
            ............
            ............
            ............
            ............
            ............
        `,
        leaf: `
            .........###
            .......#####
            .....#######
            ...#########
            ..#########.
            ..########..
            .#.######...
            .#..####....
            #....##.....
            #...........
            ............
            ............
        `,
        sun: `
            .....##.....
            .#...##...#.
            ..#......#..
            ....####....
            ...######...
            ##.######.##
            ##.######.##
            ...######...
            ....####....
            ..#......#..
            .#...##...#.
            .....##.....
        `,
        coffee: `
            ............
            ..#..#..#...
            .#..#..#....
            ............
            .########...
            .########.##
            .########..#
            .########.##
            ..######....
            ............
            .##########.
            ............
        `,
        tray: `
            ............
            ............
            ..#......#..
            ..#......#..
            .##......##.
            .#........#.
            .####..####.
            .#........#.
            .##########.
            ............
            ............
            ............
        `,
        download: `
            .....##.....
            .....##.....
            .....##.....
            .....##.....
            .##..##..##.
            ..##.##.##..
            ...#####....
            ....###.....
            .....#......
            ............
            .##########.
            ............
        `,
        heart: `
            ............
            ..###..###..
            .#####.#####
            ############
            ############
            ############
            .##########.
            ..########..
            ...######...
            ....####....
            .....##.....
            ............
        `,
        info: `
            ............
            .....##.....
            ............
            .....##.....
            .....##.....
            .....##.....
            .....##.....
            .....##.....
            .....##.....
            ............
            ............
            ............
        `,
        search: `
            ..####......
            .#....#.....
            #......#....
            #......#....
            #......#....
            #......#....
            .#....##....
            ..####.##...
            ........##..
            .........##.
            ..........##
            ............
        `,
        pokeball: `
            ...######...
            ..#......#..
            .#........#.
            .#........#.
            #..........#
            #####..#####
            #####..#####
            #..........#
            .#........#.
            .#........#.
            ..#......#..
            ...######...
        `,
        coins: `
            ...######...
            ..##....##..
            .##..##..##.
            ##...##...##
            #....##....#
            #....##....#
            #....##....#
            #....##....#
            ##...##...##
            .##..##..##.
            ..##....##..
            ...######...
        `,
        zap: `
            .......###..
            ......###...
            .....###....
            ....###.....
            ...#######..
            ..#######...
            .......##...
            ......##....
            .....##.....
            ....##......
            ...#........
            ............
        `,
        swords: `
            #..........#
            ##........##
            .##......##.
            ..##....##..
            ...##..##...
            ....####....
            ....####....
            ...##..##...
            ..##....##..
            .####..####.
            ##.#....#.##
            #..........#
        `,
        refresh: `
            ....####.#..
            ..##....###.
            .#.......##.
            .#..........
            .#..........
            ............
            ............
            ..........#.
            ..........#.
            .##.......#.
            .###....##..
            ..#.####....
        `,
        plug: `
            ..#......#..
            ..#......#..
            ..#......#..
            .##########.
            .##########.
            .##########.
            ..########..
            ...######...
            .....##.....
            .....##.....
            .....##.....
            ............
        `,
        clock: `
            ...######...
            ..#......#..
            .#...#....#.
            #....#.....#
            #....#.....#
            #....#.....#
            #....####..#
            #..........#
            .#........#.
            ..#......#..
            ...######...
            ............
        `,
        thumbs: `
            .....##.....
            ....###.....
            ....##......
            ....##......
            .##.#######.
            .##.########
            .##.########
            .##.########
            .##.#######.
            .##.######..
            ............
            ............
        `,
        tv: `
            ..#......#..
            ...#....#...
            ....#..#....
            .##########.
            .#........#.
            .#........#.
            .#........#.
            .#........#.
            .#........#.
            .##########.
            ............
            ............
        `,
        activity: `
            ............
            ............
            ....#.......
            ....##......
            ...#.#......
            ...#..#.....
            ###...#..###
            .......#.#..
            .......##...
            ........#...
            ............
            ............
        `,
        sliders: `
            ..#...#...#.
            ..#...#...#.
            ..#...#...#.
            .###..#...#.
            .###..#...#.
            ..#...#..###
            ..#...#..###
            ..#..###..#.
            ..#..###..#.
            ..#...#...#.
            ..#...#...#.
            ..#...#...#.
        `,
        link: `
            ............
            ..###..###..
            .#...##...#.
            #....##....#
            #...####...#
            #....##....#
            .#...##...#.
            ..###..###..
            ............
            ............
            ............
            ............
        `,
        gamepad: `
            ............
            ............
            .##########.
            #..........#
            #..#.....#.#
            #.###...#..#
            #..#.......#
            .#........#.
            ..###..###..
            ............
            ............
            ............
        `,
        package: `
            ...######...
            ..#.#..#.#..
            .#..#..#..#.
            #...#..#...#
            ############
            #...#..#...#
            #...#..#...#
            #...#..#...#
            ############
            ............
            ............
            ............
        `,
        crosshair: `
            .....##.....
            ...######...
            ..#..##..#..
            .#...##...#.
            .#........#.
            ##.#....#.##
            ##.#....#.##
            .#........#.
            .#...##...#.
            ..#..##..#..
            ...######...
            .....##.....
        `,
        keyboard: `
            ............
            ############
            #..........#
            #.#.#.#.#.##
            #..........#
            #.#.#.#.#.##
            #..........#
            #..######..#
            ############
            ............
            ............
            ............
        `,
        undo: `
            ............
            ...#........
            ..##........
            .#########..
            ..##.....##.
            ..........##
            ..........##
            .........##.
            ...######...
            ............
            ............
            ............
        `,
        volume: `
            ............
            ............
            .....#......
            ....##..#...
            ##.###...#..
            ##.###.#.#.#
            ##.###.#.#.#
            ##.###...#..
            ....##..#...
            .....#......
            ............
            ............
        `,
        mute: `
            ............
            ............
            .....#......
            ....##......
            ##.###..#..#
            ##.###...##.
            ##.###...##.
            ##.###..#..#
            ....##......
            .....#......
            ............
            ............
        `,
        eye: `
            ............
            ............
            ....####....
            ..##....##..
            .#..####..#.
            #..######..#
            #..######..#
            .#..####..#.
            ..##....##..
            ....####....
            ............
            ............
        `,
        trophy: `
            .##########.
            .#........#.
            ##.######.##
            #..#....#..#
            ##.#....#.##
            .#.#....#.#.
            ..##....##..
            ....#..#....
            .....##.....
            .....##.....
            ...######...
            ............
        `,
        trend: `
            ............
            ......######
            ...........#
            ........#..#
            .......##..#
            ..#...##...#
            .###.##.....
            ##.###......
            #..##.......
            ............
            ............
            ............
        `,
        copy: `
            ..#######...
            ..#.....#...
            .##.....#...
            .##.#######.
            .##.#.....#.
            .##.#.....#.
            ....#.....#.
            ....#.....#.
            ....#.....#.
            ....#######.
            ............
            ............
        `,
        save: `
            .#########..
            .#.#####.##.
            .#.#####..#.
            .#.#####..#.
            .#.......#.#
            .#.......#.#
            .#.#####.#.#
            .#.#...#.#.#
            .#.#####.#.#
            .##########.
            ............
            ............
        `,
        trash: `
            ....####....
            .##########.
            .##########.
            ............
            ..#.#..#.#..
            ..#.#..#.#..
            ..#.#..#.#..
            ..#.#..#.#..
            ..#.#..#.#..
            ..########..
            ............
            ............
        `,
        layout: `
            .##########.
            .#........#.
            .##########.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .#...#....#.
            .##########.
            ............
            ............
            ............
        `,
        globe: `
            ...######...
            ..#.#..#.#..
            .#..#..#..#.
            #...#..#...#
            ############
            #...#..#...#
            #...#..#...#
            .#..#..#..#.
            ..#.#..#.#..
            ...######...
            ............
            ............
        `,
        phone: `
            ...######...
            ..#......#..
            ..#.####.#..
            ..#.####.#..
            ..#.####.#..
            ..#.####.#..
            ..#.####.#..
            ..#......#..
            ..#..##..#..
            ...######...
            ............
            ............
        `,
        hud: `
            .##########.
            .#........#.
            .#.####...#.
            .#........#.
            .#.##.....#.
            .#........#.
            .##########.
            ....####....
            ...######...
            ............
            ............
            ............
        `,
        moon: `
            ....#####...
            ...###......
            ..###.......
            .###........
            .###........
            .###........
            .###........
            ..###.......
            ...###...###
            ....#######.
            .....#####..
            ............
        `,
        user: `
            ....####....
            ...######...
            ...######...
            ...######...
            ....####....
            ............
            ..########..
            .##########.
            .##########.
            .##########.
            ............
            ............
        `,
        filter: `
            ############
            .##########.
            ..########..
            ...######...
            ....####....
            ....####....
            ....####....
            ....####....
            ....####....
            ............
            ............
            ............
        `,
        chevron: `
            ............
            ............
            ............
            .##......##.
            ..##....##..
            ...##..##...
            ....####....
            .....##.....
            ............
            ............
            ............
            ............
        `,
        grip: `
            ............
            ...##..##...
            ...##..##...
            ............
            ...##..##...
            ...##..##...
            ............
            ...##..##...
            ...##..##...
            ............
            ............
            ............
        `,
        hospital: `
            .##########.
            .#...##...#.
            .#...##...#.
            .#.######.#.
            .#.######.#.
            .#...##...#.
            .#...##...#.
            .#........#.
            .#...##...#.
            .#...##...#.
            .##########.
            ............
        `,
        palette: `
            ...######...
            ..########..
            .##.#..#.##.
            ##..####..##
            #.#.####.#.#
            ############
            #.#.#####...
            ##..####....
            .#######....
            ..######....
            ...####.....
            ............
        `,
        eyeoff: `
            ##..........
            .##.........
            ..####.##...
            ..##....##..
            .#..###..##.
            #..#.###..##
            #..###.#..#.
            .##..###..#.
            ..##....##..
            ...##.####..
            .........##.
            ..........##
        `,
        heartpulse: `
            ............
            ..###..###..
            .#####.#####
            ######.#####
            #####...####
            ..###.#.###.
            .##.#.#.#...
            ..###...##..
            ...######...
            ....####....
            .....##.....
            ............
        `,
    };

    // ---- ícones pixel 16x16 coloridos (32 bits) para os elementos principais do jogo ----
    // Paleta própria (sem roxo Twitch / verde Kick). Quando data-fx="off", cai no SVG vetorial.
    const PXI_PAL = {
        o: '#0b101b', k: '#1e293b', s: '#64748b', l: '#cbd5e1', w: '#f8fafc',
        r: '#dc2626', R: '#ef4444', d: '#991b1b',
        y: '#facc15', Y: '#fef08a', p: '#fbbf24', m: '#f59e0b', a: '#d97706', b: '#92400e',
        c: '#38bdf8', C: '#0284c7', f: '#fed7aa', n: '#0f172a',
    };
    const PXI_COLOR = {
        pokeball: `
            .....oooooo.....
            ...ooRRRRRRoo...
            ..oRRwRRRRRRro..
            .oRRwwRRRRRRrro.
            .oRRRRRRRRRRrdo.
            oRRRRRRRRRRrrddo
            oRRRRRooooRRrddo
            oooooowwwwoooooo
            oooooowllwoooooo
            owwwwwwooowllldo
            owwwwwwwwwlllllo
            .owwwwwwwlllllo.
            .owwwwwwllllsso.
            ..olllllllllso..
            ...oolllllsoo...
            .....oooooo.....
        `,
        coins: `
            ....oooooooo....
            ..ooyYYYYyyooo..
            .oyYyyyyyyppaoo.
            .oyYppYYypppaao.
            oyyppYwwYpppaaao
            oyyppYwwYpppaaao
            oyyppYwwYpppaaao
            oyyppYwwYpppaaao
            oyyppYwwYpppaaao
            oyyppYyyYpppaaao
            .oypppppppaaaao.
            .ooyppppaaaaaoo.
            ..oobbaaaaaaoo..
            ...oobbbbbboo...
            ....oooooooo....
            ................
        `,
        zap: `
            ........oooo....
            .......oYYyo....
            ......oYYyyo....
            .....oYYyypo....
            ....oYYyyppo....
            ...oYYyyppao....
            ..oYYyyppppooo..
            ..oyyYYYYyppppo.
            ..oooooooYyyppo.
            .......oYyyppo..
            ......oYyyppo...
            .....oYyppao....
            ....oYyppao.....
            ...oYppao.......
            ...opao.........
            ...ooo..........
        `,
        swords: `
            .ooo........ooo.
            .owwo......owwo.
            .owwlo....olwwo.
            ..owwlo..olwwo..
            ...owwlo.olwo...
            ....owwllwwo....
            .....owllwo.....
            ....oopllpoo....
            ...oYppooppYo...
            ....oopoopoo....
            ...oBbo..obBo...
            ..oBbo....obBo..
            .oBbo......obBo.
            .opo........opo.
            ..o..........o..
            ................
        `.replace(/B/g, 'b'),
        sparkles: `
            .......oo.......
            .......oYo......
            ..oo..oYYYo.....
            ..oYo.oYwYo..oo.
            .oYwYoYwwwYo.oco
            ..oYo.oYwYo..oo.
            ..oo.oYwwwYo....
            .oooYYwwwwwYYoo.
            oYYYwwwwwwwwwYYo
            .oooYYwwwwwYYoo.
            .....oYwwwYo....
            ..oo..oYwYo..oo.
            ..oco.oYYYo.oYo.
            ..oo...oYo..oYo.
            .......oo....o..
            ................
        `,
        clock: `
            .....oooooo.....
            ......opao......
            ...oooolllooo...
            ..olllnnnnlllo..
            .ollnnnwwnnnllo.
            .olnnnnwwnnnnlo.
            olnnnnnwwnnnnnlo
            olnnnnnwwccnnnlo
            olnnnnnwwcccnnlo
            olnnnnnnnnnnnnlo
            .olnnnnnnnnnnlo.
            .ollnnnnnnnnllo.
            ..olssnnnnsslo..
            ...ooossssooo...
            .....oooooo.....
            ................
        `,
        hospital: `
            ...oooooooooo...
            ..owwwwwwwwwwl..
            .owwwwwwwwwwwlo.
            .owwwwrrrrwwwlo.
            .owwwwrRRrwwwlo.
            .owwwwrRRrwwwlo.
            .owrrrrRRrrrllo.
            .owrRRRRRRrrllo.
            .owrRRRRRRrrllo.
            .owrrrrRRrrrllo.
            .owwwwrRRrwwllo.
            .owwwwrRRrwwllo.
            .olwwwrrrrwlllo.
            ..ollllllllllo..
            ...oooooooooo...
            ................
        `,
        crosshair: `
            .......oo.......
            .....ooRRo......
            ...ooRRRRRroo...
            ..oRRooRRooRRo..
            ..oRo..oo..oRo..
            .oRRo......oRRo.
            .oRo...oo...oRo.
            oRRoo.oYYo.ooRRo
            oRRoo.oYYo.ooRRo
            .oRo...oo...oRo.
            .oRRo......oRRo.
            ..oRo..oo..oRo..
            ..oRRooRRooRRo..
            ...ooRRRRRroo...
            .....ooRRo......
            .......oo.......
        `,
        cart: `
            .ooo............
            .oRro...ooo.....
            ..oRro.oRWRo....
            ..oRrooRrrRo....
            ..ooccccccccoco.
            ...occcccccCCco.
            ...occwccccCCco.
            ...occcccccCCco.
            ....occcccCCco..
            ....oCCCCCCCo...
            ....ooooooooo...
            .....o....o.....
            ....opo..opo....
            ....oYo..oYo....
            .....o....o.....
            ................
        `.replace(/W/g, 'w'),
        user: `
            ....oooooooo....
            ...oRRRRRRRRo...
            ..oRRwwRRRRRro..
            ..oRRRRRRRRRro..
            .ooRRRRRRRRRRoo.
            ..oofffffffoo...
            ...offoffoffo...
            ...offfffffo....
            ....offfffo.....
            ...ooCCCCCo.....
            ..oCCccCccCCo...
            ..oCCcccccCCo...
            ..oCCCcccCCCo...
            ..oCCCCCCCCCoo..
            ...oooooooooo...
            ................
        `,
        trophy: `
            ..oooooooooooo..
            .oYyyyyyypppppo.
            ooyYyyyyypppaaoo
            ooyYyyyyypppaaoo
            ooyYyyyyypppaaoo
            .oooyyyyppaaaoo.
            ...ooyyppaaao...
            ....oopppaoo....
            .....oopaoo.....
            ......opao......
            ......opao......
            ....oopppaoo....
            ...oyyppppaaao..
            ...obbbbbbbbbo..
            ...ooooooooooo..
            ................
        `,
        gift: `
            ....oo....oo....
            ...oYYo..oYYo...
            ...oYyyooYyyo...
            ....ooYyyYoo....
            ..oooooooooooo..
            .oRRRRyYypRRRRo.
            .oRRRRyYypRRRRo.
            ..oooooooooooo..
            ..oRRryYypRRro..
            ..oRRryYypRRro..
            ..oRRryYypRRro..
            ..oRRryYypRRro..
            ..oRddyYypRddo..
            ..oooooooooooo..
            ................
            ................
        `,
        package: `
            ......oooo......
            ....oommmmoo....
            ..oommmmmmppoo..
            .ommmYYYYmmppao.
            ommmmmmmmmmppabo
            ooommmmmmmpppboo
            ommmooommmppbbbo
            ommmoYYommpbbbbo
            ommmoYYommpbbbbo
            ommmooommmppbbbo
            ommmmmmmmmppbbbo
            .ommmmmmmppbbbo.
            ..oommmppbbboo..
            ....ooppbboo....
            ......oooo......
            ................
        `,
    };

    // ---- conversão única: grade de letras -> data URI SVG (trechos horizontais iguais em linhas seguidas viram um <rect> só) ----
    function gridSvg(rows, pal, solid) {
        const w = rows[0].length; const h = rows.length; const rects = [];
        let open = new Map();
        rows.forEach((row, y) => {
            const next = new Map();
            let x = 0;
            while (x < w) {
                const ch = row[x];
                if (ch === '.' || (!solid && !pal[ch])) { x += 1; continue; }
                let n = 1;
                while (x + n < w && row[x + n] === ch) n += 1;
                const key = `${x},${n},${ch}`;
                const prev = open.get(key);
                if (prev) { prev.h += 1; next.set(key, prev); } else {
                    const r = { x, y, w: n, h: 1, ch };
                    rects.push(r); next.set(key, r);
                }
                x += n;
            }
            open = next;
        });
        const body = rects.map((r) => `<rect x='${r.x}' y='${r.y}' width='${r.w}' height='${r.h}' fill='${solid || pal[r.ch]}'/>`).join('');
        return `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' shape-rendering='crispEdges'>${body}</svg>`;
    }
    const svgUri = (svg) => `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/#/g, '%23')}")`;
    const CRESTS = {
        brasa: '.....x.... ....xx.... ...xxxx... ...xxxx.x. ..xxxxxxx. .xxx..xxx. .xx.xx.xx. .xx.xx.xx. ..xxxxxx.. ...xxxx...',
        folha: '.......xxx .....xxxxx ...xxxxxxx ..xxx.xxxx .xxx.xxxx. .xx.xxxx.. .x.xxxx... ..xxx..... .x........ x.........',
        gota: '....xx.... ....xx.... ...xxxx... ...xxxx... ..xxxxxx.. .xx.xxxxx. .xx.xxxxx. .xxx.xxxx. ..xxxxxx.. ...xxxx...',
        brilho: '....xx.... ....xx.... ....xx.... ...xxxx... xxxxxxxxxx xxxxxxxxxx ...xxxx... ....xx.... ....xx.... ....xx....',
        lua: '...xxxx... ..xxx..... .xxx...... .xx....... .xx....... .xxx.....x .xxxx...xx ..xxxxxxx. ...xxxxx.. ..........',
        raio: '.....xxx.. ....xxx... ...xxx.... ..xxx..... .xxxxxxxx. ..xxxxxx.. .....xx... ....xx.... ...xx..... ...x......',
        estrela: '....xx.... ....xx.... ...xxxx... xxxxxxxxxx .xxxxxxxx. ..xxxxxx.. ..xxxxxx.. ..xx..xx.. .xx....xx. ..........',
        cristal: '...xxxx... ..xxxxxx.. .xxx.xxx.. xxx.xxx.xx xxx.xx.xxx .xx.x.xxx. ..x.x.xx.. ...xxxx... ....xx.... ..........',
        escudo: '.xxxxxxxx. .xxxxxxxx. .xx....xx. .xx.xx.xx. .xx.xx.xx. .xx....xx. ..xx..xx.. ...xxxx... ....xx.... ..........',
        flor: '...x..x... ..xxxxxx.. ..xx..xx.. ...xxxx... ....xx.... .xx.xx.xx. ..xxxxxx.. ...xxxx... ....xx.... ....xx....',
        montanha: '....xx.... ...xxxx... ...x.xx... ..x.xxxx.. ..xxxxxx.. .xxxx.x.x. .xxx.xxx.x xxxxx.xxxx xxxxxxxxxx ..........',
        cometa: '.....xxx.. ....xxxxx. ...xx.xxx. ...xxxxxx. ..xxxxxx.. .x..xxx... ......x... ..xx...... .x........ x.........',
        anel: '...xxxx... ..xx..xx.. .xx....xx. xx......xx xx......xx xx......xx xx......xx .xx....xx. ..xx..xx.. ...xxxx...',
    };
    const THEME_MARKS = {
        marinho: ['gota', '#739cc5'], grafite: ['escudo', '#adb6bf'], oled: ['lua', '#868698'],
        contraste: ['cristal', '#c4dae9'], indigo: ['cometa', '#ac91ed'], floresta: ['folha', '#6bb88f'],
        cobre: ['montanha', '#c79573'], 'meia-noite': ['estrela', '#899bd7'], vulcao: ['brasa', '#d78076'],
        abissal: ['brilho', '#64b7bb'], eclipse: ['anel', '#be86b8'],
    };
    const CREST_DEFAULTS = { 1: 'brasa', 2: 'folha', 3: 'gota', 4: 'brilho' };
    const crestRows = (key) => CRESTS[key].split(' ');
    const crestMask = (key) => svgUri(gridSvg(crestRows(key), null, '#000'));
    function themeFrieze(key, color) {
        const rows = crestRows(key).map((row, y) => {
            const edge = y === 3 ? '.x.xxxxxx..' : y === 4 ? '...xxx.x...' : '...........';
            return edge + row + [...edge].reverse().join('');
        });
        return svgUri(gridSvg(rows, null, `${color}50`));
    }
    const GATE = ':root:not([data-fx="off"])';
    // --px-tile serve ao fundo e à amostra do menu; --px-det (detalhe esparso) e --px-hor (horizonte) só ao fundo ativo
    const pxTileCss = (selectors, rows, pal) => `${selectors.join(',')}{--px-tile:${svgUri(gridSvg(rows, pal))}}`;
    const pxDetCss = (sel, k, pal, hz) => `${GATE}${sel}{--px-det:${svgUri(gridSvg(detailRows(k), pal))};--px-hor:${hz ? svgUri(gridSvg(horizonRows(hz), pal)) : 'none'}}`;
    let pxBuilt = false;
    let pxCustomKey = '';
    let pxCustomEl = null;
    let pxDetEl = null;
    let pxTileEl = null;
    const pxDetDone = new Set();
    const pxTileDone = new Set();
    const pxEl = (id) => {
        const el = document.createElement('style');
        el.id = id;
        (document.head || root).appendChild(el);
        return el;
    };
    function loadCrests() {
        let saved;
        try { saved = JSON.parse(read('nexo.crestByAcc', '{}')); } catch { saved = {}; }
        for (const [acc, fallback] of Object.entries(CREST_DEFAULTS)) {
            const crest = Object.hasOwn(CRESTS, saved?.[acc]) ? saved[acc] : fallback;
            root.style.setProperty(`--account-crest-${acc}`, `var(--px-crest-${crest})`);
            accountCrests[acc] = crest;
        }
    }
    const accountCrests = {};
    const getAccountCrest = (acc) => accountCrests[acc];
    function setAccountCrest(acc, crest) {
        if (!Object.hasOwn(CREST_DEFAULTS, acc) || !Object.hasOwn(CRESTS, crest)) return;
        accountCrests[acc] = crest;
        root.style.setProperty(`--account-crest-${acc}`, `var(--px-crest-${crest})`);
        try { localStorage.setItem('nexo.crestByAcc', JSON.stringify(accountCrests)); } catch { /* ignore */ }
    }
    loadCrests();
    const crestTokens = Object.keys(CRESTS).map(key => `--px-crest-${key}:${crestMask(key)};`).join('');
    const themeTokens = Object.entries(THEME_MARKS).map(([theme, [key, color]]) => {
        const themeRoot = theme === 'marinho' ? ':root:not([data-theme])' : `:root[data-theme="${theme}"]`;
        return `${themeRoot}{--theme-mark:var(--px-crest-${key});--theme-frieze:${themeFrieze(key, color)}}`
            + `.theme-sw[data-theme-pick="${theme}"]{--theme-mark:var(--px-crest-${key})}`;
    }).join('');
    const pickerTokens = Object.keys(CRESTS).map(key => `[data-crest-pick="${key}"]{--account-crest:var(--px-crest-${key})}`).join('');
    pxEl('nexoIdentityArt').textContent = `:root{${crestTokens}}${themeTokens}${pickerTokens}`;
    // ícones: gerados uma vez, só se os efeitos não estiverem desligados. Os tiles das amostras do menu
    // vêm depois do primeiro quadro (um único setTimeout); o do fundo ativo sai na hora.
    function ensurePixel() {
        if (pxBuilt) return;
        pxBuilt = true;
        let css = '';
        for (const [name, src] of Object.entries(PXI_SRC)) {
            if (PXI_COLOR[name]) {
                css += `${GATE}[data-px] svg.ico[data-pxi="${name}"][data-pxc]{--pxc:${svgUri(gridSvg(PXI_COLOR[name].split(/\s+/).filter(Boolean), PXI_PAL))}}`;
            } else {
                css += `${GATE}[data-px] svg.ico[data-pxi="${name}"]{--pxm:${svgUri(gridSvg(src.split(/\s+/).filter(Boolean), null, '#000'))}}`;
            }
        }
        pxEl('nexoPixelIcons').textContent = css;
        root.dataset.px = '1';
        setTimeout(() => Object.keys(TL).forEach(pxSyncTile), 700);
    }
    function pxSyncTile(k) {
        if (k === 'custom' || !PXPAL[k] || pxTileDone.has(k)) return;
        pxTileDone.add(k);
        if (!pxTileEl) pxTileEl = pxEl('nexoPixelTiles');
        const themeSwatches = Object.keys(THEME_BACKDROPS)
            .filter((theme) => THEME_BACKDROPS[theme] === k)
            .map((theme) => `${GATE} .theme-sw[data-theme-pick="${theme}"]`);
        const selectors = [
            `${GATE}[data-bg="${k}"]`,
            `${GATE} .bg-sw[data-bg-pick="${k}"]`,
            `${GATE}[data-theme-backdrop="${k}"] .bg-sw[data-bg-pick="tema"]`,
            ...themeSwatches,
        ];
        pxTileEl.textContent += pxTileCss(selectors, TL[k](), dimPal(PXPAL[k]));
    }
    // detalhe e horizonte do fundo ativo, gerados na primeira vez que ele é escolhido
    function pxSyncDetail(k) {
        if (!PXPAL[k] || pxDetDone.has(k)) return;
        pxDetDone.add(k);
        if (!pxDetEl) pxDetEl = pxEl('nexoPixelDetail');
        pxDetEl.textContent += pxDetCss(`[data-bg="${k}"]`, k, dimPal(PXPAL[k]), HZ[k]);
    }
    // fundo "Seu": mesma arte do tipo escolhido (ou ondas), recolorida com as duas cores do usuário
    function pxSyncCustom(cus) {
        const themeKey = root.dataset.theme || 'marinho';
        const key = `${themeKey}|${cus.c1}|${cus.c2}|${cus.elem}`;
        if (key === pxCustomKey) return;
        pxCustomKey = key;
        if (!pxCustomEl) pxCustomEl = pxEl('nexoPixelCustom');
        const k = cus.elem && TL[cus.elem] ? cus.elem : 'custom';
        const pal = customPal(cus.c1, cus.c2);
        pxCustomEl.textContent = pxTileCss([`${GATE}[data-bg="custom"]`, `${GATE} .bg-sw[data-bg-pick="custom"]`], TL[k](), pal)
            + pxDetCss('[data-bg="custom"]', k, pal, HZ[cus.elem]);
    }
    const pxWanted = () => read('nexo.fx', 'on') !== 'off';
    function pxSync(cus, bd) {
        if (!pxWanted()) return;
        ensurePixel();
        pxSyncCustom(cus || readBgCustom());
        const k = bd || resolveBackdrop();
        pxSyncTile(k);
        pxSyncDetail(k);
    }

    // Fundo (gradiente, tipo de Pokémon ou cores próprias). Sempre escuro: a cor vira brilho.
    const BACKDROPS = ['tema', 'liso', 'abissal', 'eclipse', 'aurora', 'nebulosa', 'crepusculo', 'oceano', 'estrelas', 'normal', 'fogo', 'agua', 'planta', 'eletrico', 'gelo', 'lutador', 'venenoso', 'terra', 'voador', 'psiquico', 'inseto', 'pedra', 'fantasma', 'dragao', 'sombrio', 'aco', 'fada', 'pokebola', 'custom'];
    const THEME_BACKDROPS = {
        marinho: 'oceano', grafite: 'aco', oled: 'sombrio', contraste: 'gelo', indigo: 'nebulosa',
        floresta: 'planta', cobre: 'terra', 'meia-noite': 'estrelas', vulcao: 'fogo',
        abissal: 'abissal', eclipse: 'eclipse',
    };
    const BG_ELEMS = ['normal', 'fogo', 'agua', 'planta', 'eletrico', 'gelo', 'lutador', 'venenoso', 'terra', 'voador', 'psiquico', 'inseto', 'pedra', 'fantasma', 'dragao', 'sombrio', 'aco', 'fada', 'pokebola', 'estrelas'];
    const BG_INTS = ['sutil', 'medio', 'forte'];
    const HEX = /^#[0-9a-f]{6}$/i;
    function readBgCustom() {
        let c = null;
        try { c = JSON.parse(localStorage.getItem('nexo.backdropCustom') || 'null'); } catch { c = null; }
        return {
            c1: HEX.test(c?.c1 || '') ? c.c1 : '#8b5cf6',
            c2: HEX.test(c?.c2 || '') ? c.c2 : '#0ea5e9',
            elem: BG_ELEMS.includes(c?.elem) ? c.elem : '',
        };
    }
    function getBackdropPick() {
        const saved = read('nexo.backdrop', 'tema');
        return BACKDROPS.includes(saved) ? saved : 'tema';
    }
    const themeBackdrop = () => THEME_BACKDROPS[root.dataset.theme || 'marinho'] || 'liso';
    function resolveBackdrop() {
        const pick = getBackdropPick();
        return pick === 'tema' ? themeBackdrop() : pick;
    }
    function applyBackdrop() {
        const b = resolveBackdrop();
        root.dataset.themeBackdrop = themeBackdrop();
        const bi = read('nexo.backdropInt', 'medio');
        root.dataset.bgInt = BG_INTS.includes(bi) ? bi : 'medio';
        const cus = readBgCustom();
        root.style.setProperty('--bgc1', cus.c1);
        root.style.setProperty('--bgc2', cus.c2);
        if (b === 'liso') delete root.dataset.bg;
        else root.dataset.bg = b;
        if (b === 'custom') {
            root.style.setProperty('--bt1', cus.c1);
            root.style.setProperty('--bt2', cus.c2);
            if (cus.elem) root.dataset.bgElem = cus.elem;
            else delete root.dataset.bgElem;
        } else {
            root.style.removeProperty('--bt1');
            root.style.removeProperty('--bt2');
            delete root.dataset.bgElem;
        }
        pxSync(cus, b);
    }
    applyBackdrop();

    // Efeitos visuais: "on" (padrão), "lite" (camadas estáticas com brilho nas molduras) ou "off" (visual simples).
    // Todo CSS decorativo novo fica atrás de :root:not([data-fx="off"]) e as animações atrás de [data-fx="on"].
    const FX_MODES = ['on', 'lite', 'off'];
    function applyFx() {
        const f = read('nexo.fx', 'on');
        root.dataset.fx = FX_MODES.includes(f) ? f : 'on';
        pxSync();
    }
    applyFx();
    function applyFont() {
        const fn = read('nexo.font', 'pixel');
        const mode = FONT_MODES.includes(fn) ? fn : 'pixel';
        if (mode === 'pixel') delete root.dataset.font;
        else root.dataset.font = mode;
    }
    applyFont();
    function getFontScale() {
        const val = root.dataset.fontScale;
        return FONT_SCALES.includes(val) ? val : '100';
    }
    function applyFontScale() {
        const raw = read('nexo.fontScale', '100');
        const val = FONT_SCALES.includes(raw) ? raw : '100';
        if (val === '100') delete root.dataset.fontScale;
        else root.dataset.fontScale = val;
    }
    function getFontWeight() {
        const val = root.dataset.fontWeight;
        return FONT_WEIGHTS.includes(val) ? val : 'regular';
    }
    function applyFontWeight() {
        const raw = read('nexo.fontWeight', 'regular');
        const val = FONT_WEIGHTS.includes(raw) ? raw : 'regular';
        if (val === 'regular') delete root.dataset.fontWeight;
        else root.dataset.fontWeight = val;
    }
    function getUiDensity() {
        const val = root.dataset.uiDensity;
        return UI_DENSITIES.includes(val) ? val : 'normal';
    }
    function applyUiDensity() {
        const raw = read('nexo.uiDensity', 'normal');
        const val = UI_DENSITIES.includes(raw) ? raw : 'normal';
        if (val === 'normal') delete root.dataset.uiDensity;
        else root.dataset.uiDensity = val;
    }
    applyFontScale();
    applyFontWeight();
    applyUiDensity();
    // Janela oculta: as animações CSS param (só alterna um atributo, sem trabalho por quadro).
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) root.dataset.fxIdle = '1';
        else delete root.dataset.fxIdle;
    });

    // Cada conta tem a própria cor de destaque. Sem nada salvo, a conta 1 herda
    // a cor antiga do app e as outras pegam cores bem diferentes entre si.
    const ACC_DEFAULT = ['azul', 'esmeralda', 'laranja', 'violeta', 'rosa', 'ciano'];
    function readAccMap() {
        let m = null;
        try { m = JSON.parse(localStorage.getItem('nexo.accentByAcc') || 'null'); } catch { m = null; }
        const out = {};
        if (m && typeof m === 'object') {
            for (const k of ['1', '2', '3', '4']) if (ACCENTS.includes(m[k])) out[k] = m[k];
        }
        if (Object.keys(out).length === 4) return out;
        const first = out['1'] || (ACCENTS.includes(accent) ? accent : 'azul');
        out['1'] = first;
        const pool = ACC_DEFAULT.filter((a) => a !== first);
        for (const k of ['2', '3', '4']) if (!out[k]) out[k] = pool.shift();
        return out;
    }
    let accMap = readAccMap();
    function paintAccent(a) {
        root.dataset.accent = a || 'azul';
    }
    paintAccent(accMap['1']);

    const P = {
        play: '<path d="M6 4l14 8-14 8z"/>',
        pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
        x: '<path d="M18 6 6 18M6 6l12 12"/>',
        check: '<path d="M20 6 9 17l-5-5"/>',
        alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
        bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
        sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3z"/>',
        star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
        gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
        cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 2h3l2.7 12.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
        pin: '<path d="M12 17v5"/><path d="M9 10.8V5h6v5.8l3 3.2v2H6v-2z"/><path d="M8 5h8"/>',
        external: '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
        maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
        minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3m13-5v3a2 2 0 0 0 2 2h3M3 16h3a2 2 0 0 1 2 2v3m13-5h-3a2 2 0 0 0-2 2v3"/>',
        split: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
        grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
        panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
        cards: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
        columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
        more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
        leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
        coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path d="M6 2v2M10 2v2M14 2v2"/>',
        tray: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
        download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
        heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
        info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
        search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
        pokeball: '<circle cx="12" cy="12" r="10"/><path d="M2 12h7M15 12h7"/><circle cx="12" cy="12" r="3"/>',
        coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.3 18"/><path d="M7 6h1v4M16.7 13.9l.7.7-2.8 2.8"/>',
        zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
        swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5 18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
        refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M8 16H3v5"/>',
        plug: '<path d="M12 22v-5M9 8V2M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        thumbs: '<path d="M7 10v12"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z"/>',
        tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>',
        activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
        sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
        gamepad: '<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="2"/>',
        package: '<path d="M11 21.7a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7z"/><path d="M12 22V12M3.3 7 12 12l8.7-5"/>',
        crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4M6 12H2M12 6V2M12 22v-4"/>',
        palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2v-.5a2 2 0 0 1 2-2h1.5A4.5 4.5 0 0 0 22 13 10.5 10 0 0 0 12 2"/>',
        keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10"/>',
        undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
        volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
        mute: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
        eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12"/><circle cx="12" cy="12" r="3"/>',
        eyeoff: '<path d="M10.7 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20"/>',
        trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.2.6 2 2 2 3.8"/><path d="M18 2H6v7a6 6 0 0 0 12 0z"/>',
        heartpulse: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/><path d="M3.2 12H9l.5-1 2 4.5 2-7 1.5 3.5h5.3"/>',
        trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
        copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
        save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7M7 3v4a1 1 0 0 0 1 1h7"/>',
        trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
        layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
        globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
        hud: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M6 7h5"/>',
        moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9"/>',
        user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
        filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
        chevron: '<path d="m6 9 6 6 6-6"/>',
        grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
        hospital: '<path d="M12 6v4M14 14h-4M14 18h-4M14 8h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>',
        phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>',
    };

    const SVGNS = 'http://www.w3.org/2000/svg';
    function injectSprite() {
        if (document.getElementById('nexoIconSprite')) return;
        const holder = document.createElementNS(SVGNS, 'svg');
        holder.setAttribute('id', 'nexoIconSprite');
        holder.setAttribute('aria-hidden', 'true');
        holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
        holder.innerHTML = Object.entries(P).map(([name, body]) => (
            `<symbol id="i-${name}" viewBox="0 0 24 24" fill="var(--ico-fill, none)" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</symbol>`
        )).join('');
        document.body.prepend(holder);
    }

    function icon(name, cls = '') {
        if (!P[name]) return '';
        const pxAttr = PXI_COLOR[name] ? ` data-pxi="${name}" data-pxc="1"` : (PXI_SRC[name] ? ` data-pxi="${name}"` : '');
        return `<svg class="ico${cls ? ` ${cls}` : ''}"${pxAttr} aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
    }

    // <span data-icon="bell"></span> vira o ícone; em botão, entra antes do texto
    function hydrate(scope = document) {
        for (const el of scope.querySelectorAll('[data-icon]:not([data-icon-done])')) {
            el.setAttribute('data-icon-done', '');
            if (el.querySelector('svg.ico')) continue;
            el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
        }
    }

    function applyThemeDom(theme) {
        const t = THEMES.includes(theme) ? theme : 'marinho';
        if (t === 'marinho') delete root.dataset.theme;
        else root.dataset.theme = t;
        return t;
    }
    function setTheme(theme) {
        const t = applyThemeDom(theme);
        try { localStorage.setItem('nexo.theme', t); } catch { /* ignore */ }
        applyBackdrop();
        syncThemePref(t);
    }
    // O processo principal guarda o tema para pintar o fundo das janelas antes de o CSS carregar.
    let lastThemePref = '';
    function syncThemePref(t) {
        if (t === lastThemePref) return;
        lastThemePref = t;
        try { Promise.resolve(window.pokeHub?.setThemePref?.(t)).catch(() => {}); } catch { /* ignore */ }
    }
    function setBackdrop(b) {
        try { localStorage.setItem('nexo.backdrop', BACKDROPS.includes(b) ? b : 'tema'); } catch { /* ignore */ }
        applyBackdrop();
    }
    function setFx(v) {
        try { localStorage.setItem('nexo.fx', FX_MODES.includes(v) ? v : 'on'); } catch { /* ignore */ }
        applyFx();
    }
    function setFont(v) {
        try { localStorage.setItem('nexo.font', FONT_MODES.includes(v) ? v : 'pixel'); } catch { /* ignore */ }
        applyFont();
    }
    function setFontScale(v) {
        const val = FONT_SCALES.includes(String(v)) ? String(v) : '100';
        try { localStorage.setItem('nexo.fontScale', val); } catch { /* ignore */ }
        applyFontScale();
    }
    function setFontWeight(v) {
        const val = FONT_WEIGHTS.includes(String(v)) ? String(v) : 'regular';
        try { localStorage.setItem('nexo.fontWeight', val); } catch { /* ignore */ }
        applyFontWeight();
    }
    function setUiDensity(v) {
        const val = UI_DENSITIES.includes(v) ? v : 'normal';
        try { localStorage.setItem('nexo.uiDensity', val); } catch { /* ignore */ }
        applyUiDensity();
    }
    function setBackdropIntensity(v) {
        try { localStorage.setItem('nexo.backdropInt', BG_INTS.includes(v) ? v : 'medio'); } catch { /* ignore */ }
        applyBackdrop();
    }
    function setBackdropCustom(patch) {
        const next = { ...readBgCustom(), ...(patch || {}) };
        try { localStorage.setItem('nexo.backdropCustom', JSON.stringify(next)); } catch { /* ignore */ }
        applyBackdrop();
    }
    function setAccent(accent) {
        const a = ACCENTS.includes(accent) ? accent : 'azul';
        paintAccent(a);
        try { localStorage.setItem('nexo.accent', a); } catch { /* ignore */ }
    }
    const saveAccMap = () => { try { localStorage.setItem('nexo.accentByAcc', JSON.stringify(accMap)); } catch { /* ignore */ } };
    const accountAccent = (acc) => accMap[String(acc)] || 'azul';
    let accentNotifOnly = read('nexo.accentNotifOnly', '0') === '1';
    const readUiAccent = () => {
        const saved = read('nexo.uiAccent', '');
        return ACCENTS.includes(saved) || saved === 'custom' ? saved : (accMap['1'] || 'azul');
    };
    let uiAccent = readUiAccent();
    const validUiAccentHex = (color) => /^#[0-9a-f]{6}$/i.test(color);
    const readUiAccentCustom = () => {
        const saved = read('nexo.uiAccentCustom', '');
        return validUiAccentHex(saved) ? saved : '#22c6e3';
    };
    let uiAccentCustom = readUiAccentCustom();
    root.style.setProperty('--ui-accent-custom', uiAccentCustom);
    if (accentNotifOnly) paintAccent(uiAccent);
    const getAccentNotifOnly = () => accentNotifOnly;
    const getUiAccent = () => uiAccent;
    const accountUiAccent = (acc) => (accentNotifOnly ? uiAccent : accountAccent(acc));
    function setAccentNotifOnly(on, fallbackAcc = 1) {
        accentNotifOnly = Boolean(on);
        try { localStorage.setItem('nexo.accentNotifOnly', accentNotifOnly ? '1' : '0'); } catch { /* ignore */ }
        if (accentNotifOnly && !read('nexo.uiAccent', '')) {
            uiAccent = accountAccent(fallbackAcc);
            try { localStorage.setItem('nexo.uiAccent', uiAccent); } catch { /* ignore */ }
        }
        applyAccountAccent(fallbackAcc);
    }
    function setUiAccent(next) {
        uiAccent = ACCENTS.includes(next) || next === 'custom' ? next : 'azul';
        try { localStorage.setItem('nexo.uiAccent', uiAccent); } catch { /* ignore */ }
        if (accentNotifOnly) paintAccent(uiAccent);
    }
    function setUiAccentCustom(color) {
        if (!validUiAccentHex(color)) return;
        uiAccentCustom = color;
        root.style.setProperty('--ui-accent-custom', uiAccentCustom);
        try { localStorage.setItem('nexo.uiAccentCustom', color); } catch { /* ignore */ }
    }
    // Cor de identidade da conta em notificações e atividades: nunca repete entre contas, mesmo com "mesma cor para todas".
    // Passada 1 reserva a cor explícita de quem não colidiu ainda (evita roubar a escolha da Conta 3 quando 1 e 2 repetem);
    // Passada 2 preenche apenas as colisões com as próximas cores livres da paleta.
    function accountIdentity(acc) {
        const assigned = {};
        const used = new Set();
        const keys = ['1', '2', '3', '4'];
        for (const k of keys) {
            const c = accMap[k] || 'azul';
            if (!used.has(c)) {
                assigned[k] = c;
                used.add(c);
            }
        }
        const pool = ACC_DEFAULT.concat(ACCENTS);
        for (const k of keys) {
            if (assigned[k]) continue;
            const free = pool.find((x) => !used.has(x)) || accMap[k] || 'azul';
            assigned[k] = free;
            used.add(free);
        }
        return assigned[String(acc)] || accMap[String(acc)] || 'azul';
    }
    function setAccountAccent(acc, accent, all = false) {
        const a = ACCENTS.includes(accent) ? accent : 'azul';
        if (all) for (const k of Object.keys(accMap)) accMap[k] = a;
        else accMap[String(acc)] = a;
        saveAccMap();
        applyAccountAccent(acc);
    }
    function applyAccountAccent(acc) {
        const a = accountUiAccent(acc);
        if ((root.dataset.accent || 'azul') !== a) paintAccent(a);
    }

    window.nexoIcons = {
        icon, hydrate, setTheme, setAccent, THEMES, ACCENTS,
        getTheme: () => root.dataset.theme || 'marinho',
        getLayoutArt: () => root.dataset.layoutArt || 'theme',
        setLayoutArt: (value) => {
            const choice = applyLayoutArt(value);
            try { localStorage.setItem('nexo.layoutArt', choice); } catch { /* ignore */ }
        },
        getAccent: () => root.dataset.accent || 'azul',
        accountAccent, accountUiAccent, accountIdentity, setAccountAccent, applyAccountAccent,
        getAccountCrest, setAccountCrest,
        getAccentNotifOnly, setAccentNotifOnly, getUiAccent, setUiAccent,
        getUiAccentCustom: () => uiAccentCustom, setUiAccentCustom,
        BACKDROPS, setBackdrop, setBackdropCustom, setBackdropIntensity,
        FX_MODES, setFx, getFx: () => root.dataset.fx || 'on',
        FONT_MODES, setFont, getFont: () => root.dataset.font || 'pixel',
        FONT_SCALES, getFontScale, setFontScale,
        FONT_WEIGHTS, getFontWeight, setFontWeight,
        UI_DENSITIES, getUiDensity, setUiDensity,
        getBackdropIntensity: () => root.dataset.bgInt || 'medio',
        getBackdrop: () => root.dataset.bg || 'liso', getBackdropPick,
        getBackdropCustom: readBgCustom,
    };

    const ready = () => { injectSprite(); hydrate(); syncThemePref(root.dataset.theme || 'marinho'); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();

    // Outras janelas (pop-out e mini-HUD) acompanham a troca de tema e cores
    window.addEventListener('storage', (ev) => {
        if (ev.key === 'nexo.layoutArt') applyLayoutArt(ev.newValue);
        if (ev.key === 'nexo.uiAccentCustom') {
            uiAccentCustom = readUiAccentCustom();
            root.style.setProperty('--ui-accent-custom', uiAccentCustom);
        }
        if (ev.key === 'nexo.crestByAcc') loadCrests();
        if (ev.key === 'nexo.theme') {
            applyThemeDom(ev.newValue || 'marinho');
            applyBackdrop();
        }
        if (ev.key === 'nexo.accent' && !document.querySelector('.acc-tab, .popout-acc')) setAccent(ev.newValue || 'azul');
        if (ev.key === 'nexo.accentByAcc' || ev.key === 'nexo.accentNotifOnly' || ev.key === 'nexo.uiAccent') {
            accMap = readAccMap();
            accentNotifOnly = read('nexo.accentNotifOnly', '0') === '1';
            uiAccent = readUiAccent();
            if (!document.querySelector('.acc-tab, .popout-acc')) paintAccent(accountUiAccent('1'));
            window.dispatchEvent(new Event('nexo:accent-change'));
        }
        if (ev.key === 'nexo.fx') applyFx();
        if (ev.key === 'nexo.font') applyFont();
        if (ev.key === 'nexo.fontScale') applyFontScale();
        if (ev.key === 'nexo.fontWeight') applyFontWeight();
        if (ev.key === 'nexo.uiDensity') applyUiDensity();
        if (ev.key === 'nexo.backdrop' || ev.key === 'nexo.backdropCustom' || ev.key === 'nexo.backdropInt') applyBackdrop();
    });
})();
