// SPDX-License-Identifier: AGPL-3.0-only
// Rebuild the Hub's native-resolution pixel art with: node scripts/render-theme-art.mjs
// All marks are integer pixels. PNG output uses 16-color indexed lossless compression (colorType=3).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';

const output = new URL('../src/electron/wallpapers/', import.meta.url);

const BAYER4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
];

function randomSource(seed) {
    return (limit) => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) % limit;
    };
}

function canvas(width, height, palette, seed) {
    const colors = palette.map((color) => Buffer.from(color, 'hex'));
    const stride = width + 1;
    const pixels = Buffer.alloc(stride * height);
    function dot(x, y, color) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
            pixels[iy * stride + ix + 1] = color;
        }
    }
    function getPixel(x, y) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
            return pixels[iy * stride + ix + 1];
        }
        return 0;
    }
    function box(x, y, w, h, color) {
        const x0 = Math.round(x);
        const y0 = Math.round(y);
        const x1 = Math.round(x + w);
        const y1 = Math.round(y + h);
        for (let row = Math.max(0, y0); row < Math.min(y1, height); row++) {
            const left = Math.max(0, x0);
            const right = Math.min(width, x1);
            if (left < right) pixels.fill(color, row * stride + left + 1, row * stride + right + 1);
        }
    }
    function line(x, y, endX, endY, color) {
        let cx = Math.round(x);
        let cy = Math.round(y);
        const tx = Math.round(endX);
        const ty = Math.round(endY);
        const dx = Math.abs(tx - cx);
        const dy = -Math.abs(ty - cy);
        const sx = cx < tx ? 1 : -1;
        const sy = cy < ty ? 1 : -1;
        let error = dx + dy;
        for (;;) {
            dot(cx, cy, color);
            if (cx === tx && cy === ty) break;
            const offset = error * 2;
            if (offset >= dy) { error += dy; cx += sx; }
            if (offset <= dx) { error += dx; cy += sy; }
        }
    }
    function poly(points, color) {
        const top = Math.max(0, Math.min(...points.map((point) => point[1])));
        const bottom = Math.min(height, Math.max(...points.map((point) => point[1])));
        for (let y = top; y < bottom; y++) {
            const scanY = y + 0.5;
            const hits = [];
            for (let i = 0; i < points.length; i++) {
                const [x1, y1] = points[i];
                const [x2, y2] = points[(i + 1) % points.length];
                if ((y1 <= scanY && scanY < y2) || (y2 <= scanY && scanY < y1)) {
                    hits.push(x1 + (scanY - y1) * (x2 - x1) / (y2 - y1));
                }
            }
            hits.sort((a, b) => a - b);
            for (let i = 0; i < hits.length; i += 2) {
                const x = Math.ceil(hits[i] - 0.5);
                box(x, y, Math.ceil(hits[i + 1] - 0.5) - x, 1, color);
            }
        }
    }
    function ellipse(cx, cy, rx, ry, color, inner = 0) {
        for (let y = -ry; y <= ry; y++) {
            for (let x = -rx; x <= rx; x++) {
                const d = (x * x) / (rx * rx) + (y * y) / (ry * ry);
                if (d <= 1 && d >= inner) dot(cx + x, cy + y, color);
            }
        }
    }
    return { width, height, dot, getPixel, box, line, poly, ellipse, rnd: randomSource(seed), pixels, colors };
}

function png(image, { transparentZero = false } = {}) {
    function chunk(name, data) {
        const type = Buffer.from(name);
        const head = Buffer.alloc(4);
        const tail = Buffer.alloc(4);
        head.writeUInt32BE(data.length);
        tail.writeUInt32BE(crc32(Buffer.concat([type, data])));
        return Buffer.concat([head, type, data, tail]);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(image.width, 0);
    header.writeUInt32BE(image.height, 4);
    header[8] = 8;
    header[9] = 3; // Indexed PNG. Each pixel is an exact palette entry.
    const chunks = [
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('PLTE', Buffer.concat(image.colors)),
    ];
    if (transparentZero) chunks.push(chunk('tRNS', Buffer.from([0])));
    chunks.push(
        chunk('IDAT', deflateSync(image.pixels, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    );
    return Buffer.concat(chunks);
}

function ditherPick(x, y, c1, c2, ratio) {
    const threshold = BAYER4[y & 3][x & 3] / 16;
    return ratio > threshold ? c2 : c1;
}

function ditherBand(art, x, y, w, h, c1, c2, ratioFn) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(art.width, Math.round(x + w));
    const y1 = Math.min(art.height, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
            const t = typeof ratioFn === 'function' ? ratioFn(px, py) : ratioFn;
            art.dot(px, py, ditherPick(px, py, c1, c2, t));
        }
    }
}

function ditherSky(art, y0, y1, stops) {
    const span = Math.max(1, y1 - y0);
    const segments = stops.length - 1;
    for (let y = Math.max(0, y0); y < Math.min(art.height, y1); y++) {
        const pos = ((y - y0) / span) * segments;
        const idx = Math.min(segments - 1, Math.floor(pos));
        const frac = pos - idx;
        const c1 = stops[idx];
        const c2 = stops[idx + 1];
        for (let x = 0; x < art.width; x++) {
            art.dot(x, y, ditherPick(x, y, c1, c2, frac));
        }
    }
}

function ditherGlow(art, cx, cy, rx, ry, stops) {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(art.width - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(art.height - 1, Math.ceil(cy + ry));
    const segments = stops.length - 1;
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const dx = (x - cx) / rx;
            const dy = (y - cy) / ry;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist >= 1) continue;
            const pos = dist * segments;
            const idx = Math.min(segments - 1, Math.floor(pos));
            const frac = pos - idx;
            const c1 = stops[idx];
            const c2 = stops[idx + 1];
            if (c1 === null && c2 === null) continue;
            const picked = ditherPick(x, y, c1 ?? art.getPixel(x, y), c2 ?? art.getPixel(x, y), frac);
            art.dot(x, y, picked);
        }
    }
}

function rimPoly(art, points, fill, rimColor, dx = 0, dy = -1) {
    art.poly(points, fill);
    for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        const ex = x2 - x1;
        const ey = y2 - y1;
        // Outward normal for clockwise screen-space polygon
        const nx = ey;
        const ny = -ex;
        if (nx * dx + ny * dy > 0) {
            art.line(x1, y1, x2, y2, rimColor);
        }
    }
}

function bevelBox(art, x, y, w, h, fill, hi, lo) {
    art.box(x, y, w, h, fill);
    if (w > 1 && h > 1) {
        art.box(x, y, w, 1, hi);
        art.box(x, y, 1, h, hi);
        art.box(x, y + h - 1, w, 1, lo);
        art.box(x + w - 1, y, 1, h, lo);
        art.dot(x + w - 1, y, fill);
        art.dot(x, y + h - 1, fill);
    }
}

function sparks(art, count, y0, y1, low = 8, high = 14) {
    for (let i = 0; i < count; i++) {
        const x = art.rnd(art.width);
        const y = y0 + art.rnd(Math.max(1, y1 - y0));
        art.dot(x, y, i % 9 === 0 ? high : low);
        if (i % 23 === 0) {
            art.box(x - 1, y, 3, 1, low);
            art.box(x, y - 1, 1, 3, low);
            art.dot(x, y, high);
        }
    }
}

function banks(art, points, color, floor = 180) {
    art.poly([[-1, floor], ...points, [art.width, floor]], color);
}

function pine(art, x, y, size, shade, light) {
    const top = y - size;
    art.box(x, top + 6, 2, size - 4, shade);
    for (let offset = 0; offset < 4; offset++) {
        const tip = top + Math.floor((offset * size) / 6);
        const reach = Math.max(2, Math.floor(size / 7) + offset * 2);
        const base = tip + Math.floor(size / 2.4);
        art.poly([[x, tip], [x - reach, base], [x - 1, base - 2], [x + reach + 1, base]], shade);
        art.line(x, tip + 2, x - reach + 2, base - 1, light);
    }
}

function mount(art, x, tip, left, right, floor, shade, face) {
    art.poly([[left, floor], [x - 14, tip + 18], [x - 5, tip + 12], [x, tip], [x + 15, tip + 20], [x + 22, tip + 24], [right, floor]], shade);
    art.poly([[x, tip], [x + 15, tip + 20], [x + 22, tip + 24], [right, floor], [x + 16, floor], [x + 9, tip + 32], [x + 4, tip + 38]], face);
}

function reflection(art, x, surface, span, count, color, glint) {
    for (let i = 0; i < count; i++) {
        const down = art.rnd(Math.max(1, 180 - surface));
        const y = surface + down;
        const spread = Math.max(4, Math.floor((span * (down + 15)) / (185 - surface)));
        const w = 2 + art.rnd(9 + (down >> 3));
        art.box(x + art.rnd(spread * 2) - spread, y, w, 1, i % 6 === 0 ? glint : color);
    }
}

function arch(art, x, base, size, shade, trim, dark = 0) {
    const crown = base - size;
    const half = Math.round(size * 0.28);
    art.poly([
        [x - half - 7, base], [x - half - 7, crown + 13], [x - half, crown + 5], [x - 8, crown],
        [x + 8, crown], [x + half, crown + 5], [x + half + 7, crown + 13], [x + half + 7, base],
    ], shade);
    art.poly([
        [x - half + 1, base], [x - half + 1, crown + 18], [x - 10, crown + 11], [x - 4, crown + 7],
        [x + 4, crown + 7], [x + 10, crown + 11], [x + half, crown + 18], [x + half, base],
    ], dark);
    art.line(x - half - 7, crown + 13, x - half - 7, base, trim);
    art.box(x - 8, crown, 17, 1, trim);
    art.box(x - half - 9, base - 6, 11, 2, trim);
    art.box(x + half, base - 6, 10, 2, trim);
}

function gear(art, x, y, radius, rim, face, axle, hi = rim) {
    const teeth = Math.max(8, Math.round(radius * 0.35));
    for (let tooth = 0; tooth < teeth; tooth++) {
        const angle = (Math.PI * 2 * tooth) / teeth;
        const tx = x + Math.round(Math.cos(angle) * radius);
        const ty = y + Math.round(Math.sin(angle) * radius);
        const size = Math.max(2, Math.round(radius / 5));
        art.box(tx - (size >> 1), ty - (size >> 1), size, size, tooth < teeth / 2 ? hi : rim);
    }
    art.ellipse(x, y, radius, radius, rim);
    art.ellipse(x, y, radius - 1, radius - 1, hi, 0.85);
    art.ellipse(x, y, radius - 3, radius - 3, face);
    for (let i = 0; i < 4; i++) {
        const sx = i & 1 ? 1 : -1;
        const sy = i & 2 ? 1 : -1;
        const end = Math.round(radius * 0.62);
        art.line(x + sx, y, x + sx * end, y + sy * end, rim);
        art.line(x, y + sy, x + sx * end, y + sy * end, hi);
    }
    const hub = Math.max(2, radius >> 2);
    art.ellipse(x, y, hub, hub, hi);
    art.ellipse(x, y, Math.max(1, hub - 1), Math.max(1, hub - 1), axle);
}

// ---------------------------------------------------------------------------
// 11 Theme Scenes (320x180, 16-color indexed with 4x4 Bayer dithering)
// ---------------------------------------------------------------------------

function marinho(art) {
    const { box, poly, line, ellipse, rnd } = art;
    ditherSky(art, 0, 110, [0, 1, 2, 3, 4, 5]);
    sparks(art, 72, 4, 88, 9, 14);
    // Moonlit halo + detailed crescent-lit full moon
    ditherGlow(art, 246, 38, 46, 46, [13, 10, 8, 6, 4, null]);
    ellipse(246, 38, 15, 15, 14);
    ellipse(243, 35, 12, 12, 13);
    ellipse(249, 41, 4, 3, 10);
    ellipse(240, 42, 3, 3, 11);
    // Distant misty islands
    rimPoly(art, [[-1, 110], [0, 101], [24, 92], [50, 93], [74, 99], [96, 86], [122, 92], [150, 90], [176, 100], [208, 93], [234, 102], [272, 95], [294, 96], [320, 84], [320, 110]], 3, 6);
    // Rolling dithered ocean
    ditherSky(art, 110, 180, [7, 6, 5, 4, 3, 2]);
    reflection(art, 244, 112, 64, 140, 11, 15);
    for (let row = 0; row < 6; row++) {
        const yBase = 114 + row * 11;
        for (let x = 0; x < 320; x++) {
            const crest = yBase + Math.round(Math.sin((x + row * 29) * 0.055) * 2.5);
            if ((x + row * 7) % 19 < 11) {
                art.dot(x, crest, row < 2 ? 9 : 11);
                if ((x + row) % 9 === 0) art.dot(x, crest - 1, 13);
            }
        }
    }
    // Diagonal volumetric lighthouse beam
    for (let y = 78; y < 126; y++) {
        for (let x = 62; x < 230; x++) {
            const progress = (x - 62) / 168;
            const halfW = 3 + progress * 22;
            const center = 98 + progress * 14;
            const dy = Math.abs(y - center);
            if (dy <= halfW) {
                const strength = (1 - progress) * (1 - dy / halfW) * 0.85;
                if (strength > 0.12) {
                    const bg = art.getPixel(x, y);
                    const c = strength > 0.55 ? 15 : strength > 0.3 ? 13 : 10;
                    art.dot(x, y, ditherPick(x, y, bg, c, Math.min(1, strength * 1.4)));
                }
            }
        }
    }
    // Layered rocky headland
    rimPoly(art, [[-1, 180], [0, 152], [20, 143], [42, 141], [46, 136], [72, 136], [82, 144], [99, 144], [110, 153], [124, 157], [132, 173], [166, 180]], 2, 5);
    rimPoly(art, [[-1, 180], [0, 166], [20, 155], [40, 154], [48, 147], [78, 147], [90, 152], [102, 152], [112, 161], [125, 180]], 0, 3);
    // Striped lighthouse tower
    poly([[46, 141], [51, 104], [61, 104], [66, 141]], 13);
    poly([[57, 104], [61, 104], [66, 141], [59, 141]], 9);
    for (const [y0, y1] of [[112, 119], [126, 133]]) {
        for (let y = y0; y < y1; y++) {
            for (let x = 47; x < 66; x++) {
                if (art.getPixel(x, y) === 13 || art.getPixel(x, y) === 9) {
                    art.dot(x, y, x < 58 ? 5 : 3);
                }
            }
        }
    }
    bevelBox(art, 48, 97, 16, 7, 6, 10, 2);
    box(52, 99, 8, 4, 15);
    poly([[46, 97], [56, 89], [66, 97]], 1);
    line(56, 86, 56, 89, 14);
    box(54, 121, 2, 4, 15);
    // Distant sailboat silhouette
    line(204, 109, 204, 126, 12);
    poly([[203, 110], [194, 122], [203, 122]], 13);
    poly([[206, 114], [215, 122], [206, 122]], 10);
    poly([[190, 123], [219, 123], [214, 127], [195, 127]], 1);
    for (let i = 0; i < 12; i++) box(192 + rnd(26), 128 + (i % 3), 2 + rnd(6), 1, 8);
}

function grafite(art) {
    const { box, poly, line, rnd } = art;
    ditherSky(art, 0, 136, [0, 1, 2, 3, 4]);
    sparks(art, 42, 6, 76, 7, 11);
    // Distant industrial mega-structures & cranes
    for (let x = 0; x < 320;) {
        const w = 12 + rnd(18);
        const y = 94 - rnd(44);
        bevelBox(art, x, y, w, 140 - y, 3, 6, 1);
        ditherBand(art, x + 2, y + 3, w - 4, 18, 3, 4, (px, py) => ((px + py) & 1) ? 0.4 : 0.15);
        for (let row = y + 6; row < 132; row += 7) {
            for (let col = x + 3; col < x + w - 3; col += 5) {
                if (rnd(4)) box(col, row, 2, 2, rnd(9) === 0 ? 15 : 8);
            }
        }
        if (rnd(3) === 0) {
            line(x + 4, y - 12, x + 4, y, 7);
            art.dot(x + 4, y - 13, 15);
        }
        x += w + 3;
    }
    // Crane boom on left
    line(36, 42, 118, 28, 7);
    line(36, 46, 118, 32, 5);
    for (let x = 42; x < 114; x += 10) line(x, 42 - Math.floor((x - 36) * 0.17), x + 5, 45 - Math.floor((x - 36) * 0.17), 6);
    line(96, 33, 96, 68, 8);
    box(94, 68, 5, 4, 15);
    // Armored steel deck & brushed metallic floor
    ditherBand(art, 0, 120, 320, 60, 1, 2, (px, py) => ((px * 0.25 + py) % 12) / 12);
    for (let x = -40; x < 330; x += 26) {
        line(x, 180, x + 116, 132, 4);
        line(x + 1, 180, x + 117, 132, 6);
    }
    // Foreground beveled armored bulkhead
    bevelBox(art, 10, 136, 132, 36, 4, 9, 1);
    bevelBox(art, 16, 142, 54, 24, 3, 7, 1);
    bevelBox(art, 76, 142, 60, 24, 3, 7, 1);
    for (let rx = 14; rx < 138; rx += 12) {
        art.dot(rx, 139, 12);
        art.dot(rx, 169, 10);
    }
    // Hazard stripes
    for (let hx = 18; hx < 132; hx += 8) {
        poly([[hx, 168], [hx + 4, 168], [hx + 7, 171], [hx + 3, 171]], 15);
    }
    // Radar / gantry dish on right
    box(238, 102, 10, 34, 6);
    box(240, 102, 3, 34, 10);
    box(230, 132, 26, 5, 2);
    poly([[218, 76], [276, 76], [272, 88], [265, 96], [256, 102], [240, 102], [226, 93]], 8);
    poly([[222, 77], [272, 77], [264, 86], [246, 92], [230, 88]], 12);
    art.ellipse(247, 77, 29, 5, 14, 0.72);
    line(248, 80, 262, 64, 14);
    box(260, 62, 4, 3, 15);
    line(280, 80, 314, 60, 7);
    line(283, 90, 320, 73, 5);
}

function oled(art) {
    // Strictly >92% pure #000000 (index 0). Total pixels = 57600, max non-zero < 4608.
    const { box, line, ellipse, dot, rnd } = art;
    // Sparse pinpoint starlight micro-accents
    for (let i = 0; i < 64; i++) {
        const sx = rnd(320);
        const sy = 6 + rnd(120);
        dot(sx, sy, i % 8 === 0 ? 14 : i % 3 === 0 ? 7 : 5);
    }
    // Razor-sharp minimal geometric horizon at y=134
    box(16, 134, 288, 1, 5);
    box(110, 134, 100, 1, 8);
    for (let tx = 24; tx <= 296; tx += 34) {
        dot(tx, 133, 7);
        dot(tx, 135, 5);
    }
    // Minimal ringed crescent planet on upper right (outline only, pure black interior)
    const cx = 238, cy = 76;
    ellipse(cx, cy, 44, 44, 5, 0.955);
    ellipse(cx, cy, 44, 44, 14, 0.985);
    // Mask left arc to keep crescent razor thin
    for (let y = cy - 46; y <= cy + 46; y++) {
        for (let x = cx - 46; x <= cx + 6; x++) {
            if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > 40 * 40) {
                dot(x, y, 0);
            }
        }
    }
    ellipse(cx + 2, cy + 12, 68, 12, 6, 0.88);
    ellipse(cx + 2, cy + 12, 68, 12, 12, 0.94);
    // Tiny shooting star
    line(82, 52, 102, 42, 5);
    line(92, 47, 103, 42, 9);
    box(103, 41, 2, 2, 14);
    // Minimal geometric prism on horizon left
    line(54, 134, 68, 114, 5);
    line(68, 114, 82, 134, 14);
    line(68, 114, 68, 134, 5);
}

function contraste(art) {
    const { box, poly, line, dot, rnd } = art;
    // Crisp dark architectural grid
    for (let y = 12; y < 180; y += 12) {
        for (let x = 8; x < 320; x += 16) dot(x, y, rnd(7) === 0 ? 4 : 2);
    }
    // Side framing rails
    for (const edge of [12, 307]) {
        line(edge, 0, edge, 179, 6);
        for (let y = 6; y < 176; y += 8) box(edge - 3, y, y % 16 === 6 ? 6 : 3, 1, y % 24 === 6 ? 13 : 8);
    }
    // Stepped chamfered architectural monoliths with bold #69717d (6) edges and #ffe14a (13) beacons
    for (let i = 0; i < 4; i++) {
        const shift = i * 15;
        const x = 182 + shift;
        const y = 38 + shift;
        poly([[x + 24, y], [x + 54, y], [x + 74, y + 20], [x + 74, y + 58],
            [x + 54, y + 78], [x + 24, y + 78], [x + 4, y + 58], [x + 4, y + 20]], 6);
        poly([[x + 26, y + 4], [x + 52, y + 4], [x + 69, y + 21], [x + 69, y + 56],
            [x + 52, y + 73], [x + 26, y + 73], [x + 8, y + 56], [x + 8, y + 21]], 1);
        ditherBand(art, x + 12, y + 8, 52, 14, 1, 3, (px, py) => (py - y) / 20);
        box(x + 24, y, 22, 2, 13);
        box(x + 4, y + 34, 2, 14, 13);
        dot(x + 69, y + 21, 15);
    }
    // Tactical reticle & signal beacon on left
    poly([[26, 128], [46, 108], [70, 108], [90, 128], [90, 152], [70, 172], [46, 172], [26, 152]], 6);
    poly([[32, 131], [48, 114], [68, 114], [84, 131], [84, 149], [68, 166], [48, 166], [32, 149]], 1);
    box(48, 139, 20, 2, 13);
    box(57, 130, 2, 20, 13);
    box(56, 138, 4, 4, 15);
    // Horizontal signal trace
    for (let x = 96; x < 182; x += 8) box(x, 140, 5, 1, x % 24 === 0 ? 13 : 6);
    box(24, 42, 92, 1, 6);
    box(24, 42, 18, 2, 13);
    box(24, 46, 56, 1, 4);
}

function indigo(art) {
    const { box, poly, line, ellipse, rnd } = art;
    ditherSky(art, 0, 124, [0, 1, 2, 3, 4, 6]);
    sparks(art, 68, 4, 96, 10, 15);
    // Mystic amethyst moon halo
    ditherGlow(art, 234, 54, 48, 48, [13, 10, 8, 5, 3, null]);
    ellipse(234, 54, 24, 24, 12);
    ellipse(231, 52, 21, 21, 10);
    ellipse(237, 56, 16, 16, 6);
    // Floating crystal shards
    for (const [x, y, w] of [[44, 54, 13], [88, 70, 9], [136, 48, 14], [182, 74, 10], [292, 50, 13]]) {
        poly([[x - w, y], [x, y - w], [x + w, y], [x + 4, y + 14], [x - 4, y + 11]], 7);
        poly([[x, y - w], [x + w, y], [x + 4, y + 14], [x + 1, y]], 11);
        line(x - w, y, x, y - w, 14);
        box(x - 2, y - 2, 4, 1, 15);
    }
    // Distant crystal ridge
    rimPoly(art, [[-1, 130], [28, 118], [54, 123], [76, 112], [104, 121], [132, 116], [162, 127], [190, 118], [216, 111], [254, 114], [284, 108], [320, 120], [320, 134], [-1, 134]], 2, 6);
    // Faceted amethyst crystal spires
    for (const [cx, base, h, w] of [[68, 152, 62, 14], [94, 156, 44, 10], [164, 150, 52, 12], [288, 154, 66, 15]]) {
        poly([[cx - w, base], [cx - w + 4, base - h + 14], [cx, base - h], [cx + w - 4, base - h + 16], [cx + w, base]], 6);
        poly([[cx, base - h], [cx + w - 4, base - h + 16], [cx + w, base], [cx + 2, base]], 11);
        line(cx - w + 4, base - h + 14, cx, base - h, 14);
        line(cx, base - h, cx + 1, base, 13);
    }
    // Mystic fog band
    ditherBand(art, 0, 126, 320, 26, 3, 5, (px, py) => (1 - Math.abs(py - 139) / 14) * 0.75);
    // Temple arch & terraced floor
    arch(art, 236, 146, 66, 8, 13, 3);
    arch(art, 236, 146, 44, 6, 11, 2);
    for (let y = 148; y < 180; y += 5) {
        const w = 52 + (y - 146) * 3;
        box(236 - (w >> 1), y, w, 5, 3);
        box(236 - (w >> 1), y, w, 1, 9);
    }
    for (let i = 0; i < 36; i++) {
        box(rnd(320), 142 + rnd(36), 3 + rnd(8), 1, i % 4 === 0 ? 11 : 6);
    }
    ditherGlow(art, 236, 104, 14, 14, [15, 13, 10, null]);
}

function floresta(art) {
    const { box, poly, line, ellipse, rnd } = art;
    ditherSky(art, 0, 126, [0, 1, 2, 4, 6, 7]);
    // Dappled golden-green sunbeams slanting through canopy
    for (const [bx, bw] of [[156, 34], [202, 22]]) {
        for (let y = 12; y < 156; y++) {
            const shift = Math.floor(y * 0.35);
            for (let x = bx + shift; x < bx + shift + bw; x++) {
                if (x >= 0 && x < 320) {
                    const edge = 1 - Math.abs(x - (bx + shift + bw / 2)) / (bw / 2);
                    const bg = art.getPixel(x, y);
                    art.dot(x, y, ditherPick(x, y, bg, 11, edge * 0.55));
                }
            }
        }
    }
    // Misty canopy glow
    ditherGlow(art, 174, 58, 56, 42, [13, 10, 7, 4, null]);
    // Multi-depth misty pine silhouettes
    for (let x = 0; x < 320; x += 11 + rnd(7)) pine(art, x, 108 + rnd(20), 26 + rnd(34), 6, 8);
    for (let x = -4; x < 320; x += 16 + rnd(16)) {
        const side = Math.abs(x - 170);
        pine(art, x, 134 + rnd(16), 24 + rnd(32) + (side >> 2), 4, 6);
    }
    // Forest floor
    rimPoly(art, [[-1, 180], [0, 130], [34, 132], [72, 140], [110, 145], [144, 151], [176, 144], [196, 138], [224, 141], [260, 138], [288, 128], [320, 125], [320, 180]], 2, 5);
    // Mossy stone ruins in clearing
    bevelBox(art, 154, 118, 12, 34, 5, 8, 2);
    bevelBox(art, 198, 122, 12, 30, 5, 8, 2);
    bevelBox(art, 150, 112, 64, 8, 6, 10, 2);
    for (let mx = 152; mx < 210; mx += 3) {
        box(mx, 111 + (mx % 2), 2, 2, 12);
    }
    // Winding stream / path
    poly([[180, 140], [198, 144], [180, 153], [186, 158], [220, 167], [244, 180], [120, 180], [139, 171], [154, 158], [149, 153], [157, 144]], 7);
    poly([[185, 144], [192, 145], [177, 153], [182, 160], [202, 167], [218, 180], [141, 180], [160, 164], [158, 152], [164, 146]], 10);
    // Glowing mushrooms & ferns
    for (const [x, y] of [[24, 156], [38, 164], [284, 154], [294, 166], [252, 144]]) {
        box(x, y, 2, 6, 8);
        ellipse(x, y, 5, 3, 12);
        box(x - 1, y - 2, 3, 1, 14);
    }
    // Firefly clusters with dithered halos
    for (const [fx, fy] of [[96, 88], [128, 118], [176, 94], [214, 108], [244, 82], [144, 142], [226, 146]]) {
        ditherGlow(art, fx, fy, 7, 7, [15, 13, 11, null]);
        art.dot(fx, fy, 15);
    }
    pine(art, 12, 166, 116, 0, 3);
    pine(art, 306, 168, 120, 0, 3);
}

function cobre(art) {
    const { box, poly, line, rnd } = art;
    ditherSky(art, 0, 142, [0, 1, 2, 3, 4]);
    // Copperplate masonry backdrop
    for (let y = 10; y < 126; y += 8) {
        for (let x = -(y % 2) * 8; x < 320; x += 16) {
            bevelBox(art, x, y, 15, 6, y > 76 && rnd(3) === 0 ? 5 : 3, 6, 1);
        }
    }
    // Ornate riveted brass & copper observatory arches
    arch(art, 146, 138, 92, 6, 12, 2);
    arch(art, 146, 138, 72, 5, 10, 1);
    for (let y = 52; y < 134; y += 12) {
        art.dot(118, y, 14);
        art.dot(174, y, 14);
    }
    // Left structural brass pipe & collar
    bevelBox(art, 28, 0, 24, 134, 6, 11, 2);
    box(31, 0, 4, 134, 13);
    bevelBox(art, 28, 38, 124, 12, 7, 12, 3);
    for (const x of [44, 88, 118, 138]) {
        bevelBox(art, x, 35, 5, 18, 8, 14, 3);
    }
    // Interlocking clockwork gears
    gear(art, 250, 74, 42, 8, 4, 14, 12);
    gear(art, 202, 110, 18, 9, 5, 15, 13);
    gear(art, 286, 118, 14, 8, 4, 14, 12);
    // Sloped brass catwalk
    box(0, 138, 320, 42, 1);
    poly([[0, 144], [320, 128], [320, 140], [0, 157]], 7);
    line(0, 144, 319, 128, 13);
    for (let x = 0; x < 320; x += 18) {
        const y = 145 - Math.floor(x / 20);
        box(x, y, 3, 4, 3);
        if (x % 36 === 0) poly([[x, y + 10], [x + 7, y + 10], [x + 56, 180], [x + 50, 180]], 6);
    }
    // Warm amber lantern glow
    ditherGlow(art, 98, 138, 38, 28, [15, 14, 12, 9, 5, null]);
    bevelBox(art, 92, 134, 12, 14, 8, 14, 3);
    box(95, 137, 6, 8, 15);
    sparks(art, 36, 68, 142, 12, 15);
}

function meiaNoite(art) {
    const { box, poly, line, ellipse, dot, rnd } = art;
    ditherSky(art, 0, 134, [0, 1, 2, 3, 4, 5]);
    sparks(art, 96, 3, 96, 8, 15);
    // Crescent moon + ornate astrolabe/star-chart rings
    ditherGlow(art, 238, 46, 46, 46, [12, 9, 6, 3, null]);
    ellipse(238, 46, 38, 38, 6, 0.94);
    ellipse(238, 46, 29, 29, 9, 0.92);
    for (let a = 0; a < 24; a++) {
        const ang = (Math.PI * 2 * a) / 24;
        const rx = 238 + Math.round(Math.cos(ang) * 34);
        const ry = 46 + Math.round(Math.sin(ang) * 34);
        dot(rx, ry, a % 3 === 0 ? 13 : 8);
    }
    // Crescent moon
    ellipse(238, 46, 16, 16, 14);
    ellipse(244, 42, 13, 13, 3);
    // Snowy mountain ridge silhouette (zero ocean/water motifs)
    mount(art, 68, 62, -30, 162, 136, 5, 3);
    mount(art, 154, 84, 60, 248, 138, 6, 3);
    mount(art, 266, 68, 160, 358, 140, 7, 4);
    poly([[242, 102], [255, 84], [266, 68], [281, 88], [292, 99], [278, 95], [270, 105], [263, 94], [252, 104]], 13);
    poly([[38, 98], [60, 74], [68, 62], [86, 84], [91, 92], [75, 89], [69, 93], [58, 87]], 11);
    // Celestial star-chart & constellation network on nocturnal sky ground
    ditherSky(art, 136, 180, [2, 1, 0]);
    const stars = [[36, 148], [64, 158], [92, 144], [124, 162], [156, 150], [188, 166], [224, 148], [260, 160], [292, 146]];
    for (let i = 0; i < stars.length - 1; i++) {
        line(stars[i][0], stars[i][1], stars[i + 1][0], stars[i + 1][1], 7);
    }
    for (const [sx, sy] of stars) {
        box(sx - 1, sy - 1, 3, 3, 11);
        dot(sx, sy, 15);
    }
    banks(art, [[0, 156], [26, 162], [46, 164], [60, 159], [88, 167], [112, 174], [148, 177], [176, 180], [320, 180]], 0);
    for (let i = 0; i < 22; i++) pine(art, rnd(98), 158 + rnd(22), 8 + rnd(24), 0, 2);
}

function vulcao(art) {
    const { box, poly, line, rnd } = art;
    ditherSky(art, 0, 118, [0, 1, 2, 4, 6, 8]);
    ditherGlow(art, 224, 72, 112, 66, [12, 9, 7, 5, 3, null]);
    // Rising ash plumes
    for (let i = 0; i < 28; i++) {
        const y = 10 + rnd(62);
        const x = 136 + rnd(136);
        ditherBand(art, x, y, 16 + rnd(34), 2 + rnd(4), 2, 5, 0.45);
    }
    // Distant jagged ridge
    rimPoly(art, [[-1, 130], [0, 114], [28, 108], [36, 95], [52, 98], [70, 112], [88, 109], [122, 93], [142, 104], [180, 118], [212, 111], [254, 116], [282, 102], [302, 109], [320, 95], [320, 130]], 4, 7);
    // Main obsidian caldera
    rimPoly(art, [[0, 180], [88, 160], [126, 139], [154, 108], [174, 101], [191, 78], [208, 68], [215, 56], [235, 56],
        [246, 70], [254, 98], [272, 115], [295, 156], [320, 166], [320, 180]], 1, 6);
    // Branching magma rivers & glowing cracks
    poly([[215, 57], [217, 79], [202, 108], [204, 112], [190, 130], [178, 131], [165, 148], [152, 161], [137, 175],
        [108, 180], [78, 180], [118, 166], [142, 152], [155, 133], [169, 129], [186, 103], [202, 86]], 10);
    poly([[218, 60], [217, 76], [205, 107], [193, 118], [181, 130], [171, 133], [155, 149], [154, 155],
        [129, 172], [116, 174], [134, 163], [150, 151], [169, 132], [179, 130], [193, 116], [203, 104], [214, 78]], 14);
    box(215, 56, 20, 3, 15);
    line(234, 62, 250, 98, 11);
    line(250, 98, 269, 115, 10);
    line(243, 93, 249, 112, 12);
    line(249, 112, 259, 122, 14);
    // Foreground basalt silhouette
    rimPoly(art, [[-1, 180], [0, 143], [18, 139], [28, 145], [56, 149], [68, 164], [104, 168], [132, 180]], 0, 4);
    sparks(art, 86, 14, 166, 12, 15);
}

function abissal(art) {
    const { box, poly, line, ellipse, rnd } = art;
    ditherSky(art, 0, 180, [5, 4, 3, 2, 1, 0]);
    // Volumetric deep-sea light shafts from above
    for (const dx of [32, 108, 232]) {
        for (let y = 0; y < 120; y++) {
            const xStart = dx + Math.floor(y * 0.42);
            const w = 26 - Math.floor(y * 0.12);
            for (let x = xStart; x < xStart + w; x++) {
                if (x >= 0 && x < 320) {
                    const bg = art.getPixel(x, y);
                    art.dot(x, y, ditherPick(x, y, bg, 7, (1 - y / 120) * 0.45));
                }
            }
        }
    }
    // Trench rock walls
    rimPoly(art, [[-1, 180], [0, 66], [23, 82], [31, 95], [45, 97], [56, 120], [76, 127], [89, 152], [104, 155], [126, 180]], 2, 6);
    rimPoly(art, [[185, 180], [213, 155], [228, 148], [237, 124], [253, 116], [265, 96], [284, 91], [293, 78], [320, 59], [320, 180]], 2, 6);
    banks(art, [[0, 92], [16, 102], [24, 120], [44, 128], [48, 140], [71, 143], [77, 155], [106, 170], [111, 180],
        [204, 180], [227, 164], [239, 152], [252, 147], [267, 131], [282, 123], [288, 111], [320, 86]], 0);
    // Hydrothermal vents at trench floor
    for (const vx of [136, 168]) {
        poly([[vx - 8, 180], [vx - 4, 162], [vx + 4, 162], [vx + 8, 180]], 1);
        box(vx - 3, 160, 6, 2, 12);
        for (let b = 0; b < 9; b++) {
            const bx = vx - 3 + rnd(7);
            const by = 128 + rnd(30);
            art.dot(bx, by, b % 3 === 0 ? 14 : 9);
        }
    }
    // Coral plumes
    for (let i = 0; i < 36; i++) {
        const side = i % 2;
        const x = side ? rnd(76) : 250 + rnd(70);
        const y = 148 + rnd(32);
        line(x, y, x + (i % 3 - 1) * 4, y - 5 - rnd(14), 7 + rnd(5));
        ellipse(x, y - 7, 2, 3, i % 4 === 0 ? 14 : 11);
    }
    // Glowing jade bioluminescent jellyfish
    for (const [cx, cy, r] of [[204, 68, 15], [168, 104, 9], [254, 38, 7], [108, 48, 6]]) {
        ditherGlow(art, cx, cy, r + 10, r + 8, [13, 10, 6, null]);
        ellipse(cx, cy, r, Math.max(3, r >> 1), 12);
        box(cx - r, cy, r * 2 + 1, 1, 14);
        box(cx - r - 1, cy + 1, r * 2 + 3, 7, 1);
        box(cx - r + 1, cy + 1, r * 2 - 1, 2, 13);
        for (let x = -r + 2; x <= r - 2; x += 4) {
            const h = 5 + rnd(r);
            line(cx + x, cy + 2, cx + x - 3, cy + 6 + h, 10);
            art.dot(cx + x - 3, cy + 6 + h, 15);
        }
    }
    sparks(art, 110, 10, 174, 8, 15);
}

function eclipse(art) {
    const { box, poly, line, ellipse, rnd } = art;
    ditherSky(art, 0, 124, [0, 1, 2, 4, 6, 8]);
    sparks(art, 74, 4, 100, 9, 14);
    // Multi-ring rose (#d67c94 = 10) + gold (#d6a85d = 13) solar eclipse corona flares
    ditherGlow(art, 212, 66, 62, 62, [15, 13, 10, 8, 5, 2, null]);
    ellipse(212, 66, 36, 36, 9);
    ellipse(212, 66, 32, 32, 10);
    ellipse(212, 66, 29, 29, 13);
    ellipse(210, 65, 27, 27, 0);
    // Corona flare spikes
    line(170, 66, 254, 66, 10);
    line(212, 24, 212, 108, 10);
    box(234, 68, 11, 1, 15);
    box(239, 64, 1, 9, 15);
    for (let i = 0; i < 22; i++) {
        box(rnd(320), 86 + rnd(36), 8 + rnd(32), 1, i % 3 === 0 ? 10 : 6);
    }
    // Distant mountain silhouette
    rimPoly(art, [[-1, 130], [0, 120], [29, 110], [59, 113], [89, 108], [119, 116], [141, 111], [177, 122], [201, 117], [229, 120], [251, 115], [275, 113], [300, 117], [320, 105], [320, 130]], 4, 7);
    // Foreground dusk plateau
    rimPoly(art, [[-1, 180], [0, 150], [44, 148], [56, 142], [87, 145], [111, 138], [141, 147], [170, 139], [194, 147], [218, 141], [244, 145], [273, 135], [290, 134], [320, 141], [320, 180]], 1, 5);
    // Ancient stepped temple arches & obelisks
    arch(art, 76, 154, 64, 4, 10, 1);
    arch(art, 268, 150, 34, 4, 13, 1);
    poly([[40, 154], [40, 134], [49, 126], [49, 154]], 6);
    poly([[100, 152], [100, 113], [110, 107], [109, 152]], 6);
    for (let i = 0; i < 7; i++) {
        const y = 128 + i * 7;
        box(200 - i * 8, y, 24 + 16 * i, 3, 5);
        box(200 - i * 8, y, 24 + 16 * i, 1, 13);
    }
    for (let i = 0; i < 40; i++) {
        box(rnd(320), 154 + rnd(24), 4 + rnd(12), 1, i % 6 === 0 ? 10 : 3);
    }
}

// ---------------------------------------------------------------------------
// 5 Independent Scenes (320x180, 16-color dithered pixel art)
// ---------------------------------------------------------------------------

function auroraScene(art) {
    const { line, rnd } = art;
    ditherSky(art, 0, 136, [0, 1, 2, 3, 4]);
    sparks(art, 84, 4, 92, 9, 15);
    // Flowing multi-ribbon dithered aurora curtains
    for (let x = 0; x < 320; x++) {
        const wave = Math.round(Math.sin(x * 0.031) * 14 + Math.cos(x * 0.017) * 8);
        const top = 22 + wave;
        const height = 42 + (x % 9);
        for (let y = top; y < top + height; y++) {
            const t = (y - top) / height;
            const c = t < 0.25 ? ditherPick(x, y, 4, 8, t * 4)
                : t < 0.6 ? ditherPick(x, y, 8, 12, (t - 0.25) / 0.35)
                : ditherPick(x, y, 12, 14, (1 - t) * 2.5);
            if ((x + (y >> 2)) % 3 !== 0 || t > 0.3) art.dot(x, y, c);
        }
    }
    // Snow-dusted alpine peaks + pines
    rimPoly(art, [[-1, 180], [0, 140], [34, 124], [70, 134], [112, 114], [156, 132], [204, 118], [248, 135], [290, 122], [320, 136], [320, 180]], 0, 6);
    for (let i = 0; i < 28; i++) pine(art, rnd(320), 150 + rnd(30), 12 + rnd(28), 0, 3);
    // Subtle aurora reflection on icy lake foreground
    ditherBand(art, 40, 158, 240, 22, 0, 5, (px, py) => ((px % 11 === 0) ? 0.6 : 0.2));
    line(112, 114, 124, 126, 10);
}

function nebulosaScene(art) {
    const { box, ellipse, rnd } = art;
    ditherSky(art, 0, 180, [0, 1, 2, 1, 0]);
    sparks(art, 130, 4, 174, 8, 15);
    // Layered dithered cosmic gas clouds
    ditherGlow(art, 110, 86, 94, 52, [8, 6, 4, 2, null]);
    ditherGlow(art, 208, 92, 98, 54, [9, 6, 4, 2, null]);
    ditherGlow(art, 160, 88, 64, 34, [13, 11, 9, 6, null]);
    ditherGlow(art, 164, 88, 24, 16, [15, 14, 12, null]);
    for (let i = 0; i < 64; i++) {
        const x = 34 + rnd(252);
        const y = 44 + rnd(88);
        box(x, y, 2 + rnd(9), 1, i % 5 === 0 ? 13 : 7);
    }
    ellipse(164, 88, 5, 5, 15);
}

function crepusculoScene(art) {
    const { box, ellipse, line, rnd } = art;
    ditherSky(art, 0, 136, [0, 2, 4, 6, 8, 10, 12]);
    sparks(art, 36, 4, 58, 9, 14);
    ditherGlow(art, 214, 114, 48, 44, [15, 14, 12, 10, 8, null]);
    ellipse(214, 114, 16, 16, 14);
    ellipse(214, 114, 10, 10, 15);
    // Mountain ridges + twilight water
    rimPoly(art, [[-1, 134], [48, 120], [96, 130], [148, 122], [198, 131], [254, 119], [320, 128], [320, 136], [-1, 136]], 3, 7);
    ditherSky(art, 136, 180, [10, 8, 5, 3, 1]);
    reflection(art, 214, 136, 56, 80, 12, 15);
    rimPoly(art, [[-1, 180], [0, 152], [62, 144], [128, 156], [188, 145], [260, 152], [320, 146], [320, 180]], 0, 4);
    for (const [bx, by] of [[78, 64], [92, 72], [108, 60], [134, 54]]) {
        line(bx - 4, by, bx, by - 2, 0);
        line(bx, by - 2, bx + 4, by, 0);
    }
    for (let i = 0; i < 16; i++) box(rnd(320), 138 + rnd(8), 4 + rnd(10), 1, 13);
}

function oceanoScene(art) {
    const { box, ellipse, rnd } = art;
    ditherSky(art, 0, 94, [0, 1, 2, 4, 6]);
    sparks(art, 68, 4, 82, 9, 15);
    ditherGlow(art, 86, 46, 32, 32, [14, 11, 8, 5, null]);
    ellipse(86, 46, 14, 14, 14);
    ellipse(90, 44, 11, 11, 15);
    ditherSky(art, 94, 180, [7, 6, 4, 3, 2, 1]);
    reflection(art, 86, 94, 58, 110, 11, 15);
    for (let row = 0; row < 6; row++) {
        const yBase = 102 + row * 13;
        const pts = [];
        for (let x = 0; x <= 320; x += 16) {
            pts.push([x, yBase + Math.round(Math.sin((x + row * 35) * 0.05) * 3.5)]);
        }
        rimPoly(art, [[-1, 180], ...pts, [320, 180]], row % 2 === 0 ? 2 : 4, row < 2 ? 10 : 12);
    }
    for (let i = 0; i < 36; i++) box(rnd(320), 104 + rnd(72), 3 + rnd(10), 1, i % 5 === 0 ? 13 : 7);
}

function estrelasScene(art) {
    const { box, line, dot, rnd } = art;
    ditherSky(art, 0, 180, [0, 1, 2, 1, 0]);
    // Milky Way diagonal dithered dust band
    for (let i = 0; i < 420; i++) {
        const t = rnd(320);
        const bandY = Math.round(148 - t * 0.36 + (rnd(48) - 24));
        const y = Math.max(2, Math.min(177, bandY));
        dot(t, y, i % 6 === 0 ? 6 : i % 3 === 0 ? 4 : 2);
    }
    sparks(art, 136, 4, 174, 8, 15);
    const constellations = [
        [[48, 42], [72, 32], [96, 48], [116, 34]],
        [[188, 56], [214, 44], [238, 62], [262, 48], [282, 70]],
        [[86, 128], [114, 114], [142, 124], [164, 108]],
    ];
    for (const c of constellations) {
        for (let i = 0; i < c.length - 1; i++) line(c[i][0], c[i][1], c[i + 1][0], c[i + 1][1], 7);
        for (const [sx, sy] of c) {
            ditherGlow(art, sx, sy, 5, 5, [15, 11, 7, null]);
            dot(sx, sy, 15);
        }
    }
}

// ---------------------------------------------------------------------------
// Top Strips (384x24) - Asymmetric Scenic Panoramas with 1px Pixel Bevels
// ---------------------------------------------------------------------------

const topPanoramas = {
    marinho(art) {
        const { box, poly, line, dot, ellipse } = art;
        // Calm distant sea horizon across the middle/right
        ditherBand(art, 0, 16, 384, 6, 3, 5, (x, y) => (y - 16) / 6);
        for (let x = 80; x < 384; x += 14) {
            if (x > 135 && x < 285 && x % 28 !== 0) continue; // open breathing space
            box(x, 17 + (x % 3), 5 + (x % 4), 1, 7);
        }
        // Left landmark: coastal cliff + lighthouse + sweeping beam
        poly([[0, 22], [0, 14], [28, 12], [58, 15], [76, 22]], 3);
        poly([[34, 15], [37, 4], [43, 4], [46, 15]], 13);
        box(37, 8, 6, 2, 5);
        box(37, 12, 6, 1, 6);
        box(37, 3, 6, 1, 15);
        line(43, 4, 125, 11, 12);
        ditherBand(art, 44, 4, 72, 6, 2, 10, (x, y) => Math.max(0, 1 - Math.abs(y - (4 + (x - 44) * 0.08)) / 3) * 0.65);
        // Right distant sailboat + moon glint
        ellipse(344, 7, 3, 3, 14);
        poly([[312, 15], [320, 5], [320, 15]], 12);
        poly([[309, 16], [327, 16], [323, 19], [313, 19]], 5);
        dot(344, 17, 15);
        box(341, 19, 6, 1, 12);
    },
    grafite(art) {
        const { box, poly, line, dot } = art;
        // Left landmark: riveted steel gantry + diagonal truss
        bevelBox(art, 12, 4, 86, 16, 3, 9, 1);
        for (let x = 18; x < 92; x += 12) {
            line(x, 6, x + 8, 17, 10);
            line(x + 1, 6, x + 9, 17, 5);
            dot(x, 6, 13);
            dot(x, 17, 13);
        }
        box(94, 6, 3, 3, 15);
        // Calm middle steel rail with sparse rivets
        box(98, 11, 200, 3, 2);
        box(98, 11, 200, 1, 5);
        for (let x = 128; x < 288; x += 40) { dot(x, 12, 8); }
        // Right secondary bulkhead plate + precision gauge
        bevelBox(art, 298, 6, 72, 12, 2, 8, 1);
        poly([[306, 8], [322, 8], [326, 12], [322, 16], [306, 16]], 4);
        box(334, 9, 26, 6, 1);
        box(336, 11, 10, 2, 11);
        box(350, 11, 6, 2, 15);
    },
    oled(art) {
        const { box, line, ellipse, dot } = art;
        // Left delicate ringed planet + 1px orbit arc
        ellipse(44, 11, 7, 6, 5, 0.82);
        ellipse(44, 12, 14, 3, 13, 0.84);
        dot(41, 9, 11);
        // Calm pure-black breathing zone in middle with 3 dim stars
        dot(148, 7, 4);
        dot(212, 15, 5);
        dot(258, 9, 4);
        // Right minimal satellite + signal tick
        line(330, 12, 344, 7, 5);
        box(344, 6, 3, 2, 14);
        box(352, 11, 16, 1, 4);
        dot(368, 11, 10);
    },
    contraste(art) {
        const { box, poly, line, dot } = art;
        // Left chamfered tactical HUD bracket + #ffe14a signal bars
        poly([[12, 4], [88, 4], [96, 12], [88, 19], [12, 19]], 2);
        bevelBox(art, 16, 6, 68, 11, 1, 6, 1);
        for (let i = 0; i < 5; i++) {
            const h = 3 + (i % 3) * 2;
            box(22 + i * 7, 15 - h, 4, h, i < 4 ? 13 : 15);
        }
        line(64, 11, 76, 11, 13);
        line(70, 8, 70, 14, 13);
        // Middle quiet tactical rail
        box(98, 11, 190, 2, 2);
        for (let x = 112; x < 280; x += 24) box(x, 10, 1, 4, 5);
        // Right hazard chevron + reticle
        for (let i = 0; i < 3; i++) {
            const cx = 304 + i * 12;
            line(cx, 6, cx + 6, 11, 13);
            line(cx + 6, 12, cx, 17, 13);
        }
        bevelBox(art, 346, 7, 22, 9, 1, 13, 6);
        dot(357, 11, 15);
    },
    indigo(art) {
        const { box, poly, dot } = art;
        // Left cluster of faceted crystal spires
        ditherGlow(art, 52, 12, 40, 10, [6, 3, 1, null]);
        for (const [cx, topY, w] of [[24, 8, 5], [40, 4, 7], [58, 6, 6], [76, 10, 4]]) {
            poly([[cx, topY], [cx + w, 20], [cx - w, 20]], 8);
            poly([[cx, topY], [cx + w, 20], [cx + 1, 20]], 12);
            dot(cx, topY + 2, 15);
        }
        // Calm twilight middle with sparse floating shards
        for (const [sx, sy] of [[150, 9], [228, 14], [274, 8]]) {
            dot(sx, sy, 10);
            dot(sx, sy + 1, 6);
        }
        // Right twin small monolith crystals
        for (const [cx, topY] of [[332, 7], [348, 10]]) {
            poly([[cx, topY], [cx + 5, 19], [cx - 5, 19]], 8);
            poly([[cx, topY], [cx + 5, 19], [cx + 1, 19]], 13);
        }
        box(322, 19, 36, 2, 5);
    },
    floresta(art) {
        const { box, dot } = art;
        // Left layered ancient pine grove on mossy bank
        for (const [px, sz] of [[18, 16], [34, 18], [52, 14], [68, 17], [86, 13]]) {
            pine(art, px, 19, sz, 5, 9);
        }
        box(0, 19, 104, 2, 3);
        // Calm mossy middle horizon
        ditherBand(art, 104, 17, 200, 4, 2, 4, (x) => 0.3 + 0.2 * Math.sin(x * 0.08));
        dot(142, 8, 14);
        dot(246, 11, 12);
        // Right distant pine ridge + fireflies
        for (const [px, sz] of [[318, 13], [336, 16], [356, 12]]) {
            pine(art, px, 19, sz, 4, 8);
        }
        box(304, 19, 80, 2, 3);
        dot(328, 6, 15);
        dot(364, 9, 14);
    },
    cobre(art) {
        const { box, line, dot } = art;
        // Left interlocking brass clockwork gears + pipe flange
        bevelBox(art, 8, 10, 98, 4, 6, 13, 2);
        gear(art, 34, 12, 8, 11, 3, 15, 14);
        gear(art, 50, 14, 5, 9, 3, 14, 12);
        gear(art, 66, 10, 6, 10, 3, 15, 13);
        // Calm copper conduit across middle
        box(106, 11, 186, 2, 5);
        line(106, 11, 292, 11, 11);
        for (let x = 136; x < 280; x += 48) bevelBox(art, x, 9, 4, 6, 7, 13, 3);
        // Right pressure valve + escapement wheel
        bevelBox(art, 294, 9, 76, 6, 6, 12, 2);
        gear(art, 342, 12, 7, 10, 3, 15, 13);
        dot(308, 12, 14);
        dot(320, 12, 14);
    },
    'meia-noite'(art) {
        const { dot, line, ellipse, poly } = art;
        // Left crescent moon + soft halo + alpine ridge
        ditherGlow(art, 38, 10, 14, 9, [4, 2, 1, null]);
        ellipse(38, 10, 6, 6, 13);
        ellipse(41, 8, 5, 5, 0);
        poly([[0, 21], [24, 14], [48, 18], [76, 12], [102, 21]], 3);
        line(76, 12, 84, 15, 11);
        // Calm night middle with sparse twinkling stars
        dot(144, 6, 12);
        dot(196, 13, 9);
        dot(248, 8, 14);
        // Right connected constellation + distant peak
        const pts = [[306, 14], [322, 7], [340, 13], [358, 6]];
        for (let i = 0; i < pts.length - 1; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 7);
        for (const [sx, sy] of pts) dot(sx, sy, 15);
        poly([[318, 21], [344, 15], [372, 21]], 2);
    },
    vulcao(art) {
        const { poly, line, dot } = art;
        // Left jagged volcano peak + glowing crater + lava vein
        ditherGlow(art, 56, 6, 28, 10, [6, 3, 1, null]);
        poly([[8, 21], [32, 13], [48, 5], [64, 5], [84, 15], [104, 21]], 4);
        line(51, 6, 61, 6, 15);
        line(56, 7, 46, 15, 13);
        line(46, 15, 34, 20, 11);
        line(62, 8, 72, 16, 12);
        for (const [ex, ey] of [[42, 4], [55, 3], [69, 4], [82, 8]]) dot(ex, ey, 14);
        // Calm dark basalt middle
        poly([[104, 21], [160, 18], [230, 19], [294, 21]], 2);
        dot(186, 9, 10);
        // Right cracked basalt outcrop
        poly([[298, 21], [324, 12], [350, 14], [376, 21]], 4);
        line(324, 12, 330, 19, 12);
        dot(326, 14, 15);
    },
    abissal(art) {
        const { ellipse, box, line, dot } = art;
        // Left bioluminescent jellyfish + glow
        ditherGlow(art, 46, 10, 22, 9, [5, 2, 1, null]);
        ellipse(46, 9, 10, 4, 11);
        box(36, 10, 21, 2, 4);
        for (let i = -7; i <= 7; i += 3) line(46 + i, 12, 44 + i, 19 + (i & 1), 13);
        // Calm deep trench middle with sparse plankton motes
        for (const [mx, my] of [[132, 14], [188, 8], [242, 15], [278, 10]]) dot(mx, my, 9);
        // Right smaller drifting medusa + glowing coral tips
        ellipse(336, 10, 6, 3, 10);
        for (let i = -4; i <= 4; i += 3) line(336 + i, 12, 335 + i, 18, 12);
        line(310, 21, 307, 15, 8);
        dot(307, 14, 14);
        line(364, 21, 367, 16, 8);
        dot(367, 15, 14);
    },
    eclipse(art) {
        const { box, ellipse, poly, dot } = art;
        // Left solar eclipse corona + flare
        ditherGlow(art, 52, 11, 24, 10, [7, 4, 1, null]);
        ellipse(52, 11, 8, 8, 10);
        ellipse(52, 11, 6, 6, 13);
        ellipse(51, 10, 5, 5, 0);
        box(38, 11, 4, 1, 15);
        box(62, 11, 4, 1, 15);
        // Calm dusk middle
        dot(164, 8, 12);
        dot(238, 14, 10);
        // Right ruined temple colonnade silhouette
        for (const cx of [310, 324, 338, 352]) {
            box(cx, 9, 4, 11, 6);
            box(cx - 1, 8, 6, 1, 12);
        }
        poly([[306, 8], [331, 4], [358, 8]], 5);
        box(304, 20, 58, 1, 8);
    },
};

function topStrip(art, name) {
    const { box } = art;
    const w = art.width;
    if (name !== 'oled') {
        ditherSky(art, 2, 21, [0, 1, 2, 1]);
    }
    box(0, 0, w, 1, name === 'oled' ? 5 : 6);
    box(0, 1, w, 1, name === 'oled' ? 0 : 2);
    box(0, 22, w, 1, name === 'oled' ? 0 : 2);
    box(0, 23, w, 1, name === 'oled' ? 5 : 8);
    topPanoramas[name](art);
}

// ---------------------------------------------------------------------------
// Layout Strips (256x24) - Varied Horizontal Micro-Ornamented Rails
// ---------------------------------------------------------------------------

function layoutStrip(art, name) {
    const { box, line, dot } = art;
    const w = art.width;
    if (name !== 'oled') {
        ditherSky(art, 0, 24, [0, 1, 0]);
    }
    box(0, 2, w, 1, name === 'oled' ? 5 : 4);
    box(0, 21, w, 1, name === 'oled' ? 5 : 6);

    if (name === 'marinho') {
        for (let x = 0; x < w; x++) {
            const amp = (x % 64 < 32) ? 3 : 2;
            const y = 12 + Math.round(Math.sin(x * Math.PI / 12) * amp);
            dot(x, y, 8);
            dot(x, y + 1, 5);
            if (x % 24 === 6) { box(x - 1, y - 1, 3, 1, 13); dot(x, y - 2, 14); }
            if (x % 48 === 30) { dot(x, 16, 11); }
        }
    } else if (name === 'grafite') {
        bevelBox(art, 0, 8, w, 8, 3, 8, 1);
        for (let x = 6; x < w; x += 24) {
            dot(x, 11, 12);
            dot(x + 1, 11, 14);
            box(x + 10, 9, 3, 6, 5);
            if (x % 48 === 6) box(x + 10, 11, 3, 2, 15);
        }
    } else if (name === 'oled') {
        box(0, 12, w, 1, 5);
        for (let x = 8; x < w; x += 16) {
            const major = x % 64 === 8;
            box(x, major ? 9 : 10, 1, major ? 7 : 5, major ? 14 : 7);
        }
    } else if (name === 'contraste') {
        box(0, 10, w, 4, 2);
        box(0, 10, w, 1, 6);
        box(0, 13, w, 1, 6);
        for (let x = 8; x < w; x += 24) {
            const wide = x % 48 === 8;
            box(x, 8, wide ? 8 : 5, 8, 6);
            box(x + 1, 9, wide ? 6 : 3, 6, 1);
            box(x + 2, 11, wide ? 4 : 1, 2, 13);
        }
    } else if (name === 'indigo') {
        box(0, 12, w, 1, 6);
        for (let x = 12; x < w; x += 24) {
            const tall = x % 48 === 12 ? 5 : 4;
            art.poly([[x, 12 - tall], [x + tall, 12], [x, 12 + tall], [x - tall, 12]], 8);
            art.poly([[x, 12 - tall], [x + tall, 12], [x, 12 + tall], [x + 1, 12]], 12);
            if (x % 48 === 12) dot(x, 11, 15);
        }
    } else if (name === 'floresta') {
        for (let x = 0; x < w; x++) {
            const y = 12 + Math.round(Math.sin(x * Math.PI / 16) * 2);
            dot(x, y, 6);
            if (x % 16 === 4) {
                box(x, y - 3, 3, 2, 10);
                dot(x + 1, y - 4, x % 32 === 4 ? 14 : 12);
            } else if (x % 16 === 12) {
                box(x, y + 2, 3, 2, 9);
            }
        }
    } else if (name === 'cobre') {
        bevelBox(art, 0, 9, w, 6, 5, 12, 2);
        for (let x = 10; x < w; x += 24) {
            box(x - 2, 10, 5, 4, 8);
            dot(x, 12, x % 48 === 10 ? 15 : 13);
            line(x + 5, 11, x + 15, 11, 13);
        }
    } else if (name === 'meia-noite') {
        box(0, 12, w, 1, 6);
        for (let x = 0; x < w; x += 4) {
            const h = x % 32 === 0 ? 6 : x % 16 === 0 ? 4 : x % 8 === 0 ? 3 : 1;
            line(x, 12 - h, x, 12 + h, x % 32 === 0 ? 13 : 8);
            if (x % 64 === 32) dot(x, 12, 15);
        }
    } else if (name === 'vulcao') {
        bevelBox(art, 0, 9, w, 6, 3, 6, 1);
        for (let x = 8; x < w; x += 24) {
            line(x, 9, x + 4, 12, 12);
            line(x + 4, 12, x + 1, 15, 10);
            dot(x + 4, 12, x % 48 === 8 ? 15 : 13);
            dot(x + 13, 11, 12);
        }
    } else if (name === 'abissal') {
        box(0, 14, w, 1, 4);
        for (let x = 10; x < w; x += 24) {
            const tall = x % 48 === 10 ? 7 : 5;
            line(x, 14, x - 2, 14 - tall, 9);
            line(x, 14, x + 3, 15 - tall, 10);
            dot(x - 2, 13 - tall, 14);
            dot(x + 3, 14 - tall, 13);
            dot(x + 11, 11, 12);
        }
    } else if (name === 'eclipse') {
        box(0, 12, w, 1, 5);
        for (let i = 0; i < 12; i++) {
            const cx = 10 + i * 21;
            art.ellipse(cx, 12, 4, 4, 10);
            if (i % 3 === 0) art.ellipse(cx - 1, 12, 3, 3, 0);
            else if (i % 3 === 1) art.ellipse(cx + 1, 12, 3, 3, 13);
            else dot(cx, 12, 15);
        }
    }
}

// ---------------------------------------------------------------------------
// Tall Vertical Grade-Column Artworks (160x220) - Upper 40% Calm, Lower 60% Rich
// ---------------------------------------------------------------------------

function slotTallArt(art, name) {
    const { box, poly, line, ellipse, dot } = art;
    const w = art.width;
    const h = art.height;

    if (name === 'oled') {
        // Minimal >94% pure #000000 with ultra-thin starlight hairline + distant ringed world
        line(132, 18, 132, 206, 3);
        box(129, 100, 7, 1, 5);
        dot(132, 100, 14);
        ellipse(64, 168, 16, 15, 5, 0.85);
        ellipse(64, 171, 32, 6, 13, 0.84);
        for (const [sx, sy] of [[28, 36], [96, 52], [44, 118], [110, 142], [24, 192]]) dot(sx, sy, 8);
        dot(96, 52, 14);
        return;
    }

    // Calm dark upper 40% (y=0..88) with subtle dithered sky
    ditherSky(art, 0, 96, [0, 1, 0, 1]);
    ditherSky(art, 96, h, [1, 2, 3, 4]);

    if (name === 'marinho') {
        sparks(art, 14, 12, 80, 6, 12);
        // Moon + sweeping lighthouse beam
        ellipse(34, 96, 11, 11, 14);
        ditherGlow(art, 34, 96, 26, 20, [11, 6, 3, null]);
        // Rocky cliff + tall lighthouse on right
        poly([[92, 220], [100, 176], [122, 168], [160, 172], [160, 220]], 3);
        poly([[114, 170], [120, 96], [134, 96], [140, 170]], 13);
        for (let y = 108; y < 166; y += 14) box(118, y, 18, 5, 5);
        box(118, 86, 18, 10, 15);
        poly([[115, 86], [127, 76], [139, 86]], 7);
        // Sweeping beam leftwards
        ditherBand(art, 12, 82, 106, 32, 2, 13, (x, y) => {
            const targetY = 91 + (118 - x) * 0.14;
            return Math.max(0, 1 - Math.abs(y - targetY) / 14) * 0.7;
        });
        // Waves + reflection in lower ocean (y=170..220)
        ditherBand(art, 0, 170, w, 50, 2, 5, (x, y) => (y - 170) / 50);
        for (let y = 176; y < 218; y += 6) {
            for (let x = (y % 12 === 0 ? 4 : 12); x < 104; x += 22) {
                box(x, y, 10, 1, 10);
                dot(x + 4, y - 1, 13);
            }
        }
    } else if (name === 'grafite') {
        // Vertical industrial tower + cross-braced truss + amber beacon
        bevelBox(art, 42, 88, 76, 132, 3, 8, 1);
        for (let y = 96; y < 210; y += 22) {
            bevelBox(art, 48, y, 64, 16, 2, 9, 1);
            line(50, y + 2, 110, y + 14, 6);
            line(110, y + 2, 50, y + 14, 6);
            dot(50, y + 2, 12);
            dot(110, y + 2, 12);
        }
        box(74, 72, 12, 16, 4);
        box(77, 68, 6, 4, 15);
        ditherGlow(art, 80, 70, 16, 12, [15, 9, 4, null]);
        // Heavy bolted base
        bevelBox(art, 14, 196, 132, 24, 4, 10, 1);
        for (let x = 22; x < 142; x += 16) dot(x, 204, 13);
    } else if (name === 'contraste') {
        // Bold vertical geometric frame + #ffe14a tactical signal
        bevelBox(art, 14, 92, 132, 116, 1, 6, 1);
        poly([[14, 92], [38, 92], [14, 116]], 13);
        poly([[146, 208], [122, 208], [146, 184]], 13);
        bevelBox(art, 26, 104, 108, 92, 0, 13, 4);
        // Signal bars & reticle
        for (let i = 0; i < 6; i++) {
            const bh = 12 + i * 9;
            box(36 + i * 15, 184 - bh, 9, bh, i < 5 ? 13 : 15);
        }
        line(52, 126, 108, 126, 13);
        line(80, 108, 80, 144, 13);
        ellipse(80, 126, 14, 14, 15, 0.85);
    } else if (name === 'indigo') {
        // Towering crystal spires rising in lower 60%
        ditherGlow(art, 80, 148, 64, 54, [8, 4, 2, null]);
        const spires = [[26, 132, 18], [58, 96, 22], [92, 86, 24], [124, 118, 20], [144, 146, 14]];
        for (const [cx, topY, hw] of spires) {
            poly([[cx, topY], [cx + hw, 220], [cx - hw, 220]], 7);
            poly([[cx, topY], [cx + hw, 220], [cx + 2, 220]], 11);
            line(cx, topY, cx + hw - 2, 218, 14);
            dot(cx, topY + 2, 15);
        }
        sparks(art, 18, 60, 170, 10, 15);
    } else if (name === 'floresta') {
        // Ancient mossy arch + tall pines + fireflies
        ditherGlow(art, 80, 168, 52, 40, [6, 3, 1, null]);
        for (const [px, py, sz] of [[24, 216, 86], [136, 216, 92], [44, 220, 62], [116, 220, 66]]) {
            pine(art, px, py, sz, 4, 9);
        }
        arch(art, 80, 218, 104, 5, 11, 1);
        box(0, 210, w, 10, 3);
        for (const [fx, fy] of [[52, 138], [96, 154], [74, 182], [118, 124], [38, 164]]) {
            ditherGlow(art, fx, fy, 6, 6, [14, 8, null]);
            dot(fx, fy, 15);
        }
    } else if (name === 'cobre') {
        // Vertical clockwork brass arch + interlocking gears
        arch(art, 80, 220, 124, 5, 13, 1);
        gear(art, 80, 146, 26, 11, 3, 15, 14);
        gear(art, 52, 182, 16, 10, 3, 14, 13);
        gear(art, 108, 182, 14, 9, 3, 14, 12);
        bevelBox(art, 18, 204, 124, 16, 6, 13, 2);
        for (let x = 26; x < 138; x += 14) dot(x, 210, 15);
    } else if (name === 'meia-noite') {
        sparks(art, 24, 10, 120, 8, 15);
        // Crescent moon + vertical astrolabe rings + snowy peak
        ditherGlow(art, 80, 116, 44, 44, [5, 3, 1, null]);
        ellipse(80, 116, 34, 34, 8, 0.92);
        ellipse(80, 116, 22, 22, 10, 0.88);
        line(80, 78, 80, 154, 6);
        line(42, 116, 118, 116, 6);
        ellipse(116, 94, 12, 12, 14);
        ellipse(121, 90, 10, 10, 0);
        // Snowy mountain peak at bottom
        mount(art, 80, 142, 0, 160, 220, 4, 10);
        mount(art, 32, 166, -10, 88, 220, 3, 8);
    } else if (name === 'vulcao') {
        // Towering obsidian volcano + flowing lava + embers
        ditherGlow(art, 80, 106, 56, 36, [9, 5, 2, null]);
        poly([[0, 220], [38, 152], [64, 104], [96, 104], [122, 152], [160, 220]], 3);
        poly([[68, 104], [92, 104], [88, 114], [72, 114]], 15);
        // Flowing lava veins
        line(78, 112, 64, 154, 14);
        line(64, 154, 44, 218, 12);
        line(84, 112, 98, 164, 13);
        line(98, 164, 114, 218, 11);
        for (let i = 0; i < 22; i++) {
            const ex = 40 + art.rnd(80);
            const ey = 64 + art.rnd(90);
            dot(ex, ey, i % 3 === 0 ? 15 : 13);
        }
    } else if (name === 'abissal') {
        // Deep vertical trench walls + rising bioluminescent jellyfish
        poly([[0, 96], [26, 138], [40, 220], [0, 220]], 2);
        poly([[160, 96], [134, 138], [120, 220], [160, 220]], 2);
        ditherGlow(art, 80, 132, 34, 28, [8, 4, 2, null]);
        ellipse(80, 126, 22, 11, 12);
        box(58, 128, 45, 4, 5);
        for (let dx = -16; dx <= 16; dx += 6) {
            line(80 + dx, 132, 76 + dx, 186 + (dx & 3), 13);
        }
        // Glowing trench coral at bottom
        for (const [cx, cy] of [[48, 206], [82, 212], [110, 204]]) {
            line(cx, 220, cx - 4, cy, 9);
            line(cx, 220, cx + 4, cy + 2, 10);
            dot(cx - 4, cy - 1, 15);
            dot(cx + 4, cy + 1, 14);
        }
    } else if (name === 'eclipse') {
        // Vertical solar eclipse + ruined temple columns
        ditherGlow(art, 80, 114, 46, 42, [9, 5, 2, null]);
        ellipse(80, 114, 20, 20, 10);
        ellipse(80, 114, 16, 16, 13);
        ellipse(78, 112, 14, 14, 0);
        box(52, 114, 8, 1, 15);
        box(100, 114, 8, 1, 15);
        // Twin temple columns
        for (const cx of [32, 114]) {
            bevelBox(art, cx, 144, 14, 72, 5, 11, 2);
            box(cx - 3, 140, 20, 4, 8);
            box(cx - 3, 214, 20, 6, 7);
        }
        box(16, 218, 128, 2, 9);
    }
}

// ---------------------------------------------------------------------------
// Wide Panoramic Grade-Summary / Rows Artworks (320x96)
// Upper 35% (y=0..34) Dark/Quiet, Lower 65% (y=34..96) Rich Panorama
// ---------------------------------------------------------------------------

function slotWideArt(art, name) {
    const { box, poly, line, ellipse, dot } = art;
    const w = art.width;
    const h = art.height;

    if (name === 'oled') {
        // Minimal >93% pure #000000 with razor horizon + ringed planet silhouette
        box(0, 68, w, 1, 4);
        ellipse(256, 62, 18, 16, 5, 0.85);
        ellipse(256, 65, 36, 7, 13, 0.84);
        for (const [sx, sy] of [[42, 18], [118, 44], [192, 24], [296, 38], [84, 78]]) dot(sx, sy, 8);
        dot(192, 24, 14);
        return;
    }

    ditherSky(art, 0, 36, [0, 1, 0]);
    ditherSky(art, 36, h, [1, 2, 3, 4]);

    if (name === 'marinho') {
        ellipse(246, 44, 9, 9, 14);
        ditherGlow(art, 246, 44, 24, 14, [10, 5, 2, null]);
        // Left cliff + lighthouse
        poly([[0, 96], [0, 62], [44, 58], [72, 96]], 3);
        poly([[28, 60], [31, 36], [39, 36], [42, 60]], 13);
        box(31, 45, 8, 3, 5);
        box(31, 33, 8, 3, 15);
        ditherBand(art, 40, 33, 88, 14, 2, 12, (x, y) => Math.max(0, 1 - Math.abs(y - (35 + (x - 40) * 0.08)) / 6) * 0.65);
        // Sea & sailboat
        ditherBand(art, 0, 64, w, 32, 3, 6, (x, y) => (y - 64) / 32);
        poly([[178, 63], [188, 42], [188, 63]], 12);
        poly([[174, 64], [198, 64], [192, 69], [178, 69]], 5);
        for (let y = 70; y < 94; y += 5) box(236 - (y - 70), y, 20 + (y - 70) * 2, 1, 13);
    } else if (name === 'grafite') {
        // Wide industrial steel bridge / gantry truss
        bevelBox(art, 0, 44, w, 16, 3, 9, 1);
        for (let x = 8; x < w; x += 28) {
            line(x, 46, x + 20, 58, 7);
            line(x + 20, 46, x, 58, 7);
            dot(x, 46, 13);
            if (x % 56 === 8) box(x + 8, 40, 4, 4, 15);
        }
        for (const px of [44, 156, 268]) bevelBox(art, px, 60, 18, 36, 4, 10, 1);
        bevelBox(art, 0, 82, w, 14, 2, 6, 1);
    } else if (name === 'contraste') {
        // Wide tactical horizon with chamfered HUD bunkers & #ffe14a bars
        bevelBox(art, 14, 40, 292, 48, 1, 6, 1);
        poly([[14, 40], [34, 40], [14, 60]], 13);
        poly([[306, 88], [286, 88], [306, 68]], 13);
        for (let i = 0; i < 10; i++) {
            const bh = 8 + ((i * 7) % 24);
            box(36 + i * 24, 80 - bh, 12, bh, i % 3 === 0 ? 15 : 13);
        }
        line(24, 48, 296, 48, 6);
    } else if (name === 'indigo') {
        // Wide crystal canyon panorama
        ditherGlow(art, 160, 62, 110, 28, [7, 4, 1, null]);
        for (const [cx, topY, hw] of [[24, 42, 16], [62, 36, 18], [104, 52, 14], [216, 48, 15], [258, 36, 18], [296, 44, 16]]) {
            poly([[cx, topY], [cx + hw, 96], [cx - hw, 96]], 7);
            poly([[cx, topY], [cx + hw, 96], [cx + 2, 96]], 11);
            dot(cx, topY + 2, 15);
        }
        sparks(art, 20, 24, 82, 10, 15);
    } else if (name === 'floresta') {
        // Wide pine forest ridge + mossy brook
        for (const [px, sz] of [[22, 52], [48, 58], [78, 46], [110, 42], [214, 44], [248, 56], [282, 50], [306, 46]]) {
            pine(art, px, 72, sz, 4, 9);
        }
        ditherBand(art, 0, 72, w, 24, 2, 5, (x, y) => (y - 72) / 24);
        for (const [fx, fy] of [[96, 52], [142, 46], [176, 58], [228, 48]]) {
            ditherGlow(art, fx, fy, 5, 5, [14, 8, null]);
            dot(fx, fy, 15);
        }
    } else if (name === 'cobre') {
        // Wide brass clockwork viaduct
        bevelBox(art, 0, 52, w, 8, 6, 13, 2);
        for (const ax of [52, 160, 268]) arch(art, ax, 96, 44, 5, 12, 1);
        gear(art, 106, 66, 16, 11, 3, 15, 14);
        gear(art, 214, 66, 16, 11, 3, 15, 14);
    } else if (name === 'meia-noite') {
        sparks(art, 22, 8, 44, 8, 15);
        ellipse(264, 40, 8, 8, 14);
        ellipse(267, 37, 6, 6, 0);
        mount(art, 58, 38, 0, 120, 74, 3, 9);
        mount(art, 152, 44, 88, 224, 74, 4, 10);
        mount(art, 246, 50, 188, 320, 74, 3, 8);
        ditherBand(art, 0, 74, w, 22, 1, 3, (x, y) => (y - 74) / 22);
        for (let y = 76; y < 94; y += 4) box(256 - (y - 76), y, 16 + (y - 76), 1, 13);
    } else if (name === 'vulcao') {
        // Wide volcanic caldera ridge + twin vents + lava rivers
        ditherGlow(art, 96, 42, 48, 22, [9, 5, 2, null]);
        ditherGlow(art, 236, 46, 42, 20, [8, 4, 1, null]);
        poly([[0, 96], [48, 60], [84, 38], [108, 38], [148, 68], [204, 62], [228, 42], [248, 42], [286, 68], [320, 96]], 3);
        line(88, 39, 104, 39, 15);
        line(96, 40, 76, 94, 13);
        line(238, 43, 254, 94, 12);
        sparks(art, 20, 26, 68, 12, 15);
    } else if (name === 'abissal') {
        // Wide trench floor + glowing coral + drifting jellyfish
        banks(art, [[0, 70], [64, 64], [140, 76], [220, 66], [320, 72]], 2, h);
        for (const [jx, jy, r] of [[78, 48, 12], [228, 52, 9]]) {
            ditherGlow(art, jx, jy, r * 2, r + 6, [7, 3, 1, null]);
            ellipse(jx, jy, r, Math.round(r * 0.45), 11);
            for (let i = -r + 3; i < r; i += 4) line(jx + i, jy + 3, jx + i - 2, jy + 16, 13);
        }
        for (let cx = 24; cx < 300; cx += 38) {
            line(cx, 84, cx - 3, 68, 9);
            dot(cx - 3, 67, 15);
        }
    } else if (name === 'eclipse') {
        // Wide ruined temple colonnade against low rose-gold eclipse
        ditherGlow(art, 160, 52, 64, 28, [9, 5, 2, null]);
        ellipse(160, 52, 16, 16, 10);
        ellipse(160, 52, 13, 13, 13);
        ellipse(158, 50, 11, 11, 0);
        for (const cx of [28, 60, 92, 224, 256, 288]) {
            bevelBox(art, cx, 56, 10, 36, 5, 11, 2);
        }
        box(16, 92, 288, 4, 7);
    }
}

// ---------------------------------------------------------------------------
// Transparent Card Corner Ornaments (24x24, palette index 0 = transparent)
// ---------------------------------------------------------------------------

function ornamentArt(art, name) {
    const { box, poly, line, ellipse, dot } = art;

    if (name === 'marinho') {
        // Anchor / wave flourish corner
        line(2, 2, 18, 2, 11);
        line(2, 2, 2, 18, 11);
        line(3, 3, 14, 3, 7);
        line(3, 3, 3, 14, 7);
        // Anchor / wave curl at corner
        box(5, 5, 5, 1, 15);
        box(7, 4, 1, 7, 15);
        line(4, 9, 7, 12, 13);
        line(7, 12, 10, 9, 13);
        dot(18, 2, 14);
        dot(2, 18, 14);
    } else if (name === 'grafite') {
        // Riveted steel corner bracket
        poly([[1, 1], [19, 1], [19, 5], [5, 5], [5, 19], [1, 19]], 4);
        line(1, 1, 19, 1, 11);
        line(1, 1, 1, 19, 11);
        line(5, 5, 19, 5, 2);
        line(5, 5, 5, 19, 2);
        dot(3, 3, 15);
        dot(14, 3, 12);
        dot(3, 14, 12);
    } else if (name === 'oled') {
        // Razor minimal hairline corner
        line(2, 2, 16, 2, 7);
        line(2, 2, 2, 16, 7);
        dot(2, 2, 15);
        box(5, 5, 3, 1, 12);
        box(5, 5, 1, 3, 12);
    } else if (name === 'contraste') {
        // Bold #ffe14a tactical chevron corner
        poly([[1, 1], [18, 1], [15, 5], [5, 5], [5, 15], [1, 18]], 6);
        line(2, 2, 16, 2, 13);
        line(2, 2, 2, 16, 13);
        line(3, 3, 14, 3, 13);
        line(3, 3, 3, 14, 13);
        box(7, 7, 3, 3, 15);
    } else if (name === 'indigo') {
        // Faceted crystal corner
        line(2, 2, 18, 2, 9);
        line(2, 2, 2, 18, 9);
        poly([[5, 2], [9, 6], [5, 10], [1, 6]], 8);
        poly([[5, 2], [9, 6], [5, 10], [5, 6]], 12);
        dot(5, 5, 15);
        dot(15, 2, 13);
        dot(2, 15, 13);
    } else if (name === 'floresta') {
        // Vine & leaf corner
        line(2, 3, 17, 2, 6);
        line(3, 2, 2, 17, 6);
        box(6, 1, 3, 2, 10);
        box(12, 2, 3, 2, 11);
        box(1, 6, 2, 3, 10);
        box(2, 12, 2, 3, 11);
        dot(4, 4, 14);
        dot(17, 2, 13);
    } else if (name === 'cobre') {
        // Engraved brass filigree corner
        poly([[1, 1], [18, 1], [18, 4], [4, 4], [4, 18], [1, 18]], 7);
        line(1, 1, 18, 1, 14);
        line(1, 1, 1, 18, 14);
        ellipse(6, 6, 3, 3, 13, 0.5);
        dot(6, 6, 15);
        dot(15, 2, 15);
        dot(2, 15, 15);
    } else if (name === 'meia-noite') {
        // Crescent & star corner
        line(2, 2, 16, 2, 8);
        line(2, 2, 2, 16, 8);
        ellipse(6, 6, 4, 4, 13);
        ellipse(8, 5, 3, 3, 0);
        dot(14, 4, 15);
        dot(4, 14, 15);
    } else if (name === 'vulcao') {
        // Obsidian ember crack corner
        poly([[1, 1], [17, 1], [14, 5], [5, 5], [5, 14], [1, 17]], 4);
        line(2, 2, 8, 8, 12);
        line(8, 8, 11, 6, 14);
        dot(8, 8, 15);
        dot(15, 2, 13);
        dot(2, 15, 13);
    } else if (name === 'abissal') {
        // Bioluminescent coral corner
        line(2, 2, 16, 2, 8);
        line(2, 2, 2, 16, 8);
        line(4, 4, 10, 6, 10);
        line(4, 4, 6, 10, 10);
        dot(10, 6, 14);
        dot(6, 10, 14);
        dot(16, 2, 15);
        dot(2, 16, 15);
    } else if (name === 'eclipse') {
        // Rose-gold eclipse arc corner
        line(2, 2, 17, 2, 10);
        line(2, 2, 2, 17, 10);
        ellipse(6, 6, 4, 4, 13, 0.6);
        dot(3, 3, 15);
        dot(15, 2, 14);
        dot(2, 15, 14);
    }
}

// ---------------------------------------------------------------------------
// Seamless Tiles: cards/ (64x64) and settings/ (96x96)
// ---------------------------------------------------------------------------

function wrapDot(art, x, y, color) {
    const wx = ((x % art.width) + art.width) % art.width;
    const wy = ((y % art.height) + art.height) % art.height;
    art.dot(wx, wy, color);
}

function cardTile(art, name) {
    const w = art.width;
    const h = art.height;
    const { rnd } = art;
    if (name === 'oled') {
        // Near-black minimal micro-grid
        for (let y = 0; y < h; y += 16) {
            for (let x = 0; x < w; x += 16) {
                wrapDot(art, x, y, 1);
                if (x === y) wrapDot(art, x, y, 3);
            }
        }
        return;
    }
    if (name === 'marinho') {
        for (let y = 0; y < h; y += 16) {
            for (let x = 0; x < w; x++) {
                const wy = y + Math.round(Math.sin((x * Math.PI * 2) / 32) * 2);
                wrapDot(art, x, wy, x % 4 === 0 ? 3 : 1);
                if (x % 32 === 8) wrapDot(art, x, wy - 1, 5);
            }
        }
    } else if (name === 'grafite') {
        for (let y = 0; y < h; y += 32) {
            for (let x = 0; x < w; x++) wrapDot(art, x, y, x % 2 === 0 ? 2 : 1);
        }
        for (let x = 0; x < w; x += 32) {
            for (let y = 0; y < h; y++) wrapDot(art, x, y, y % 2 === 0 ? 2 : 1);
        }
        for (const ox of [4, 28, 36, 60]) {
            for (const oy of [4, 28, 36, 60]) {
                wrapDot(art, ox, oy, 5);
                wrapDot(art, ox + 1, oy, 3);
            }
        }
    } else if (name === 'contraste') {
        for (let y = 0; y < h; y += 16) {
            for (let x = 0; x < w; x += 16) {
                wrapDot(art, x, y, 4);
                wrapDot(art, x + 1, y, 2);
                wrapDot(art, x, y + 1, 2);
            }
        }
        wrapDot(art, 32, 32, 13);
    } else if (name === 'indigo') {
        for (let y = 0; y < h; y += 16) {
            for (let x = 0; x < w; x += 16) {
                const off = (y / 16) % 2 === 0 ? 0 : 8;
                wrapDot(art, x + off, y, 4);
                wrapDot(art, x + off + 1, y + 1, 2);
                wrapDot(art, x + off - 1, y + 1, 2);
                wrapDot(art, x + off, y + 2, 3);
                wrapDot(art, x + off + 1, y + 3, 2);
                wrapDot(art, x + off - 1, y + 3, 2);
            }
        }
    } else if (name === 'floresta') {
        for (let y = 0; y < h; y += 8) {
            for (let x = 0; x < w; x += 8) {
                const shift = (y / 8) % 2 === 0 ? 0 : 4;
                wrapDot(art, x + shift, y, 2);
                wrapDot(art, x + shift + 1, y + 1, 1);
            }
        }
        for (let i = 0; i < 18; i++) wrapDot(art, rnd(w), rnd(h), i % 6 === 0 ? 6 : 3);
    } else if (name === 'cobre') {
        for (let i = 0; i < w; i += 8) {
            wrapDot(art, i, i, 2);
            wrapDot(art, i, (i + 32) % h, 2);
        }
        for (let y = 8; y < h; y += 32) {
            for (let x = 8; x < w; x += 32) {
                wrapDot(art, x, y, 5);
                wrapDot(art, x + 1, y, 3);
                wrapDot(art, x, y + 1, 3);
            }
        }
    } else if (name === 'meia-noite') {
        for (let y = 0; y < h; y += 16) {
            for (let x = 0; x < w; x += 16) wrapDot(art, x, y, 1);
        }
        for (const [sx, sy] of [[12, 14], [44, 28], [26, 52]]) {
            wrapDot(art, sx, sy, 6);
            wrapDot(art, sx + 1, sy, 2);
            wrapDot(art, sx - 1, sy, 2);
            wrapDot(art, sx, sy + 1, 2);
            wrapDot(art, sx, sy - 1, 2);
        }
    } else if (name === 'vulcao') {
        for (let t = 0; t < 20; t++) {
            wrapDot(art, 8 + t, 12 + (t >> 1), t % 5 === 0 ? 6 : 3);
            wrapDot(art, 38 + t, 46 - (t >> 1), t % 5 === 0 ? 6 : 3);
        }
        for (let i = 0; i < 24; i++) wrapDot(art, rnd(w), rnd(h), 1);
        wrapDot(art, 18, 17, 10);
        wrapDot(art, 48, 41, 10);
    } else if (name === 'abissal') {
        for (let i = 0; i < 48; i++) wrapDot(art, rnd(w), rnd(h), i % 7 === 0 ? 4 : 1);
        wrapDot(art, 14, 22, 8);
        wrapDot(art, 46, 54, 8);
    } else if (name === 'eclipse') {
        for (let a = 0; a < 24; a++) {
            const ang = (Math.PI * 2 * a) / 24;
            wrapDot(art, 32 + Math.round(Math.cos(ang) * 18), 32 + Math.round(Math.sin(ang) * 18), a % 4 === 0 ? 5 : 2);
        }
        for (let i = 0; i < 16; i++) wrapDot(art, rnd(w), rnd(h), 1);
    }
}

function settingsTile(art, name) {
    const w = art.width;
    const h = art.height;
    const { rnd } = art;
    if (name === 'oled') {
        for (let y = 0; y < h; y += 24) {
            for (let x = 0; x < w; x += 24) wrapDot(art, x, y, 1);
        }
        return;
    }
    for (let y = 0; y < h; y += 24) {
        for (let x = 0; x < w; x += 3) wrapDot(art, x, y, 1);
    }
    for (let x = 0; x < w; x += 24) {
        for (let y = 0; y < h; y += 3) wrapDot(art, x, y, 1);
    }
    for (let i = 0; i < 24; i++) wrapDot(art, rnd(w), rnd(h), 1);
    if (name === 'marinho') {
        for (let x = 0; x < w; x += 4) {
            wrapDot(art, x, 12 + Math.round(Math.sin(x * Math.PI / 12)), 3);
            wrapDot(art, x, 60 + Math.round(Math.sin(x * Math.PI / 12)), 3);
        }
    } else if (name === 'grafite') {
        for (let y = 12; y < h; y += 48) {
            for (let x = 12; x < w; x += 48) {
                wrapDot(art, x, y, 5);
                wrapDot(art, x + 1, y, 3);
            }
        }
    } else if (name === 'contraste') {
        for (let y = 0; y < h; y += 48) {
            for (let x = 0; x < w; x += 48) {
                wrapDot(art, x, y, 6);
                wrapDot(art, x + 1, y + 1, 13);
            }
        }
    } else if (name === 'indigo') {
        for (let y = 12; y < h; y += 24) {
            for (let x = 12; x < w; x += 24) {
                wrapDot(art, x, y, 4);
                wrapDot(art, x, y + 1, 3);
            }
        }
    } else if (name === 'floresta') {
        for (let i = 0; i < 18; i++) wrapDot(art, rnd(w), rnd(h), 4);
    } else if (name === 'cobre') {
        for (let y = 24; y < h; y += 48) {
            for (let x = 24; x < w; x += 48) {
                wrapDot(art, x, y, 5);
                wrapDot(art, x + 2, y + 2, 4);
            }
        }
    } else if (name === 'meia-noite') {
        for (const [sx, sy] of [[18, 22], [66, 40], [42, 78]]) {
            wrapDot(art, sx, sy, 6);
            wrapDot(art, sx + 1, sy, 3);
        }
    } else if (name === 'vulcao') {
        for (let i = 0; i < 14; i++) wrapDot(art, rnd(w), rnd(h), 5);
    } else if (name === 'abissal') {
        for (const [sx, sy] of [[20, 30], [70, 18], [50, 72], [84, 82]]) wrapDot(art, sx, sy, 5);
    } else if (name === 'eclipse') {
        for (let y = 0; y < h; y += 32) {
            for (let x = 0; x < w; x += 32) wrapDot(art, x + 16, y + 16, 4);
        }
    }
}

// ---------------------------------------------------------------------------
// 16-Color Palettes (exact 16 hex colors per palette)
// ---------------------------------------------------------------------------

const themes = [
    ['marinho', ['07131b', '091821', '0c1e27', '102632', '132e3b', '173a46', '1b4651', '225967', '2a6c7d', '3785a1', '4b9fc9', '6ab3d7', '7ec4e2', 'a8d9ee', 'd6eef7', 'f2d08a'], marinho],
    ['grafite', ['0b0d10', '101215', '151719', '1c1f23', '23272c', '2d3339', '394047', '485059', '58626b', '707b85', '8b959e', 'a1abb3', 'b7c0c7', 'ced5db', 'e3e8ec', 'd99b38'], grafite],
    ['oled', ['000000', '050505', '0a0a0b', '111113', '19191c', '242424', '333337', '48484d', '636369', '85858c', '9f9fa6', 'b8b8c0', 'ccccd3', 'dadae0', 'e4e4e7', 'ffffff'], oled],
    ['contraste', ['000000', '0d0d0d', '181a1f', '262a30', '3b414a', '515863', '69717d', '818a96', '9aa3af', 'bcc3cc', 'dfe4ea', '8c781d', 'c7ab2e', 'ffe14a', 'fff099', 'ffffff'], contraste],
    ['indigo', ['0a0717', '0f0b20', '151027', '1f1836', '2a2045', '382955', '473365', '59407f', '6c4e99', '7f5cb5', '916ad1', 'a37ae8', 'b58aff', 'cba9ff', 'e4d1ff', 'f6eeff'], indigo],
    ['floresta', ['08100a', '0c150d', '111b11', '182617', '1f311e', '293d27', '344a31', '415e3a', '4f7344', '638949', '779e4f', '8db354', 'a3c85a', 'c2da78', 'e2e896', 'f7f5c6'], floresta],
    ['cobre', ['100b09', '150f0d', '1b1411', '281c17', '36251d', '462f24', '583a2c', '6b4633', '7f523a', '945e3f', 'aa6a44', 'be7649', 'd1824e', 'e39e67', 'f2ba82', 'fce0b6'], cobre],
    ['meia-noite', ['060915', '0b0f1e', '101628', '171f35', '1f2942', '2a3550', '35415d', '445273', '546489', '6778a0', '7b8db8', '90a1c8', 'a6b5d8', 'c1cde8', 'dce4f7', 'f2f6ff'], meiaNoite],
    ['vulcao', ['100708', '180b0d', '201012', '2f1717', '3f1e1c', '542721', '693127', '803a2a', '98432d', 'b04c2f', 'c85532', 'dc5f34', 'f06a36', 'f89452', 'ffbe73', 'ffe8ad'], vulcao],
    ['abissal', ['020a0a', '041010', '071615', '0b2321', '0f312e', '13423c', '18534b', '1f675c', '267c6d', '2e907c', '37a48c', '40b498', '49c4a5', '72dabf', '9af0d8', 'd2fbf0'], abissal],
    ['eclipse', ['0d0711', '130b16', '19101c', '251728', '311e34', '3f2741', '4e304f', '663d5e', '7f4b6d', 'ab6380', 'd67c94', 'e89fb1', 'b58245', 'd6a85d', 'f3d9a8', 'fff2d6'], eclipse],
];

const independentScenes = [
    ['aurora', ['050b14', '08111c', '0b1724', '0e1f2d', '122836', '173840', '1c484b', '24625a', '2d7d69', '3b9a78', '4cb888', '6bce98', '8be2a8', 'b2edc0', 'd8f7d6', 'f2fff0'], auroraScene],
    ['nebulosa', ['0b0615', '10081f', '150b2a', '1b0d34', '21103f', '2d1554', '3a1b69', '522386', '6a2ca3', '843cbb', '9e4cd4', 'b967e3', 'd482f2', 'e6acf8', 'f7d6ff', 'ffffff'], nebulosaScene],
    ['crepusculo', ['120610', '1b0816', '240a1c', '2f0c21', '3b0f26', '501428', '661a2a', '7f242c', '992e2e', 'b2422e', 'cc562e', 'de753a', 'f09446', 'f8b568', 'ffd68a', 'fff0c2'], crepusculoScene],
    ['oceano', ['040c16', '061220', '08192b', '0b2136', '0e2a42', '123651', '164261', '1c5374', '226487', '2d7b9d', '3992b3', '51abc6', '6ac4d9', '9bd9e7', 'cceef5', 'eefaff'], oceanoScene],
    ['estrelas', ['04060d', '070a14', '0a0f1c', '0f1627', '141d33', '1c2843', '243354', '32446b', '415682', '576e9b', '6d86b5', '89a1cc', 'a6bce3', 'cad7f1', 'edf2ff', 'ffffff'], estrelasScene],
];

function renderThemeArt() {
    for (const directory of ['scenes', 'top', 'layout', 'cards', 'settings', 'slots-tall', 'slots-wide', 'ornaments']) {
        mkdirSync(new URL(directory, output), { recursive: true });
    }
    themes.forEach(([name, palette, renderScene], index) => {
        const seed = 1823 + index * 12317;
        const scene = canvas(320, 180, palette, seed);
        const top = canvas(384, 24, palette, seed);
        const layout = canvas(256, 24, palette, seed);
        const card = canvas(64, 64, palette, seed + 101);
        const settings = canvas(96, 96, palette, seed + 211);
        const slotTall = canvas(160, 220, palette, seed + 307);
        const slotWide = canvas(320, 96, palette, seed + 409);
        const ornament = canvas(24, 24, palette, seed + 503);
        renderScene(scene);
        topStrip(top, name);
        layoutStrip(layout, name);
        cardTile(card, name);
        settingsTile(settings, name);
        slotTallArt(slotTall, name);
        slotWideArt(slotWide, name);
        ornamentArt(ornament, name);
        for (const [directory, art, opts] of [
            ['scenes', scene, {}],
            ['top', top, {}],
            ['layout', layout, {}],
            ['cards', card, {}],
            ['settings', settings, {}],
            ['slots-tall', slotTall, {}],
            ['slots-wide', slotWide, {}],
            ['ornaments', ornament, { transparentZero: true }],
        ]) {
            writeFileSync(new URL(directory + '/' + name + '.png', output), png(art, opts));
        }
    });
    independentScenes.forEach(([name, palette, renderScene], index) => {
        const seed = 9103 + index * 7919;
        const scene = canvas(320, 180, palette, seed);
        renderScene(scene);
        writeFileSync(new URL('scenes/' + name + '.png', output), png(scene));
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) renderThemeArt();

export {
    BAYER4,
    canvas,
    png,
    ditherBand,
    ditherGlow,
    ditherSky,
    rimPoly,
    bevelBox,
    sparks,
    banks,
    pine,
    mount,
    reflection,
    arch,
};
