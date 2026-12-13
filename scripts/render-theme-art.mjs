// SPDX-License-Identifier: AGPL-3.0-only
// Rebuild the Hub's native-resolution pixel art with: node scripts/render-theme-art.mjs
// All marks are integer pixels. PNG output uses no resampling, quantization, or anti-aliasing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';

const output = new URL('../src/electron/wallpapers/', import.meta.url);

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
        if (x >= 0 && x < width && y >= 0 && y < height) pixels[y * stride + x + 1] = color;
    }
    function box(x, y, w, h, color) {
        for (let row = Math.max(0, y); row < Math.min(y + h, height); row++) {
            const left = Math.max(0, x);
            const right = Math.min(width, x + w);
            if (left < right) pixels.fill(color, row * stride + left + 1, row * stride + right + 1);
        }
    }
    function line(x, y, endX, endY, color) {
        const dx = Math.abs(endX - x);
        const dy = -Math.abs(endY - y);
        const sx = x < endX ? 1 : -1;
        const sy = y < endY ? 1 : -1;
        let error = dx + dy;
        for (;;) {
            dot(x, y, color);
            if (x === endX && y === endY) break;
            const offset = error * 2;
            if (offset >= dy) { error += dy; x += sx; }
            if (offset <= dx) { error += dx; y += sy; }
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
                const d = x * x / (rx * rx) + y * y / (ry * ry);
                if (d <= 1 && d >= inner) dot(cx + x, cy + y, color);
            }
        }
    }
    return { width, height, dot, box, line, poly, ellipse, rnd: randomSource(seed), pixels, colors };
}

function png(image) {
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
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('PLTE', Buffer.concat(image.colors)),
        chunk('IDAT', deflateSync(image.pixels, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

function sparks(art, count, y0, y1, low = 4, high = 6) {
    for (let i = 0; i < count; i++) {
        const x = art.rnd(320);
        const y = y0 + art.rnd(y1 - y0);
        art.dot(x, y, i % 13 === 0 ? high : low);
        if (i % 21 === 0) {
            art.box(x - 1, y, 3, 1, low);
            art.box(x, y - 1, 1, 3, low);
            art.dot(x, y, high);
        }
    }
}

function banks(art, points, color, floor = 180) {
    art.poly([[-1, floor], ...points, [320, floor]], color);
}

function pine(art, x, y, size, shade, light) {
    const top = y - size;
    art.box(x, top + 9, 2, size - 5, shade);
    for (let offset = 0; offset < 3; offset++) {
        const tip = top + Math.floor(offset * size / 5);
        const reach = Math.floor(size / 6) + offset * 2;
        const base = tip + Math.floor(size / 2);
        art.poly([[x, tip], [x - reach, base], [x - 2, base - 2], [x + reach + 1, base]], shade);
        art.line(x, tip + 3, x - reach + 3, base - 1, light);
    }
}

function mount(art, x, tip, left, right, floor, shade, face) {
    art.poly([[left, floor], [x - 11, tip + 16], [x - 4, tip + 12], [x, tip], [x + 14, tip + 19], [x + 19, tip + 22], [right, floor]], shade);
    art.poly([[x, tip], [x + 14, tip + 19], [x + 19, tip + 22], [right, floor], [x + 18, floor], [x + 10, tip + 31], [x + 5, tip + 37]], face);
}

function reflection(art, x, surface, span, count, color, glint) {
    for (let i = 0; i < count; i++) {
        const down = art.rnd(180 - surface);
        const y = surface + down;
        const spread = Math.max(4, Math.floor(span * (down + 15) / (185 - surface)));
        const w = 2 + art.rnd(9 + (down >> 3));
        art.box(x + art.rnd(spread * 2) - spread, y, w, 1, i % 8 === 0 ? glint : color);
    }
}

function arch(art, x, base, size, shade, trim, dark = 0) {
    const crown = base - size;
    const half = Math.round(size * 0.28);
    art.poly([[x - half - 7, base], [x - half - 7, crown + 13], [x - half, crown + 5], [x - 8, crown],
        [x + 8, crown], [x + half, crown + 5], [x + half + 7, crown + 13], [x + half + 7, base]], shade);
    art.poly([[x - half + 1, base], [x - half + 1, crown + 18], [x - 10, crown + 11], [x - 4, crown + 7],
        [x + 4, crown + 7], [x + 10, crown + 11], [x + half, crown + 18], [x + half, base]], dark);
    art.line(x - half - 7, crown + 13, x - half - 7, base, trim);
    art.box(x - 8, crown, 17, 1, trim);
    art.box(x - half - 9, base - 6, 11, 2, trim);
    art.box(x + half, base - 6, 10, 2, trim);
}

function marinho(art) {
    const { box, poly, line, rnd } = art;
    box(0, 55, 320, 125, 1);
    box(0, 84, 320, 96, 2);
    sparks(art, 49, 6, 76);
    art.ellipse(245, 38, 19, 19, 3);
    art.ellipse(247, 37, 12, 12, 5);
    art.ellipse(242, 34, 9, 10, 1);
    banks(art, [[0, 103], [22, 91], [47, 91], [70, 97], [92, 84], [114, 90], [144, 89], [174, 98], [204, 92], [230, 101], [269, 94], [289, 95], [320, 82]], 3);
    box(0, 112, 320, 68, 2);
    reflection(art, 239, 112, 56, 115, 3, 4);
    for (let i = 0; i < 35; i++) box(rnd(320), 118 + rnd(60), 3 + rnd(14), 1, 1);
    banks(art, [[0, 154], [18, 145], [39, 143], [39, 139], [71, 139], [78, 145], [95, 145], [105, 153], [120, 156], [126, 171], [165, 180], [320, 180]], 1);
    banks(art, [[0, 168], [18, 157], [39, 156], [45, 149], [77, 149], [88, 153], [99, 153], [110, 161], [123, 180], [320, 180]], 0);
    box(52, 108, 7, 35, 3);
    poly([[47, 143], [51, 109], [60, 109], [65, 143]], 4);
    poly([[55, 109], [60, 109], [65, 143], [57, 143]], 3);
    box(49, 102, 14, 7, 5);
    box(53, 104, 6, 4, 7);
    poly([[47, 101], [56, 94], [65, 101]], 0);
    box(48, 102, 16, 1, 4);
    box(53, 118, 2, 4, 2);
    box(54, 130, 2, 4, 2);
    for (let i = 0; i < 5; i++) {
        box(68 + i * 6, 103 + (i >> 1), 4, 1, 5 - (i >> 2));
    }
    line(204, 109, 204, 126, 5);
    poly([[203, 110], [195, 121], [203, 121]], 4);
    poly([[206, 114], [214, 121], [206, 121]], 3);
    poly([[191, 123], [218, 123], [213, 127], [196, 127]], 0);
}

function grafite(art) {
    const { box, poly, line, rnd } = art;
    box(0, 55, 320, 125, 1);
    box(0, 94, 320, 86, 2);
    sparks(art, 31, 7, 88, 3, 5);
    for (let x = 0; x < 320;) {
        const w = 9 + rnd(16);
        const y = 95 - rnd(37);
        box(x, y, w, 142 - y, 3);
        box(x + 1, y, w - 2, 1, 4);
        for (let row = y + 5; row < 133; row += 7) {
            for (let col = x + 2; col < x + w - 2; col += 5) {
                if (rnd(4)) box(col, row, 2, 2, rnd(7) === 0 ? 6 : 4);
            }
        }
        if (rnd(3) === 0) line(x + 3, y - 8, x + 3, y, 4);
        x += w + 3;
    }
    poly([[0, 142], [320, 111], [320, 180], [0, 180]], 1);
    for (let x = -45; x < 330; x += 24) {
        line(x, 180, x + 122, 133 - (x >> 4), 2);
    }
    for (let y = 140; y < 180; y += 6) box(0, y, 320, 1, 2);
    box(239, 104, 8, 32, 4);
    box(232, 132, 23, 4, 0);
    poly([[221, 78], [273, 78], [271, 87], [266, 95], [258, 100], [242, 102], [229, 94]], 5);
    poly([[221, 78], [273, 78], [267, 85], [248, 91], [232, 88], [226, 84]], 6);
    art.ellipse(247, 79, 26, 5, 5, 0.64);
    line(249, 81, 260, 67, 7);
    box(259, 66, 3, 2, 7);
    line(278, 82, 308, 63, 4);
    line(281, 91, 320, 75, 3);
}

function oled(art) {
    const { box, poly, line, ellipse, rnd } = art;
    sparks(art, 101, 4, 176, 2, 5);
    const cx = 238, cy = 89;
    ellipse(cx, cy, 70, 70, 1);
    ellipse(cx - 6, cy + 2, 64, 64, 0);
    ellipse(cx, cy, 71, 71, 2, 0.97);
    for (let y = 43; y < 130; y += 4) box(275 + rnd(14), y, 7 + rnd(9), 1, 2 + rnd(2));
    ellipse(cx + 4, cy + 25, 101, 20, 3, 0.90);
    // The near side of the ring crosses the disc; its far side vanishes behind it.
    poly([[158, 102], [174, 102], [183, 110], [200, 115], [193, 115], [169, 110]], 0);
    line(138, 127, 175, 119, 2);
    line(90, 58, 111, 48, 3);
    line(100, 53, 112, 48, 4);
    box(112, 47, 2, 2, 6);
    for (let i = 0; i < 4; i++) box(103 + i * 4, 57 - i * 3, 1, 1, 3);
    ellipse(43, 147, 12, 12, 2);
    ellipse(40, 146, 10, 10, 0);
}

function contraste(art) {
    const { box, poly, line, rnd } = art;
    for (let y = 11; y < 180; y += 10) {
        for (let x = 4; x < 320; x += 11) art.dot(x, y, 1 + Number(rnd(8) === 0));
    }
    for (const edge of [12, 307]) {
        line(edge, 0, edge, 179, 2);
        for (let y = 5; y < 178; y += 7) box(edge - 3, y, y % 3 ? 2 : 5, 1, 4);
    }
    for (let i = 0; i < 4; i++) {
        const shift = i * 14;
        const x = 187 + shift;
        poly([[x + 24, 45 + shift], [x + 53, 45 + shift], [x + 72, 64 + shift], [x + 72, 102 + shift],
            [x + 54, 120 + shift], [x + 24, 120 + shift], [x + 4, 100 + shift], [x + 4, 65 + shift]], 2 + (i & 1));
        poly([[x + 25, 50 + shift], [x + 51, 50 + shift], [x + 67, 67 + shift], [x + 67, 99 + shift],
            [x + 51, 115 + shift], [x + 26, 115 + shift], [x + 9, 98 + shift], [x + 9, 67 + shift]], 0);
        box(x + 24, 45 + shift, 18, 2, 5);
        box(x + 4, 81 + shift, 2, 12, 5);
    }
    poly([[28, 132], [45, 115], [67, 115], [85, 132], [85, 155], [68, 171], [44, 171], [28, 155]], 2);
    poly([[35, 135], [48, 122], [64, 122], [77, 136], [77, 151], [65, 164], [48, 164], [35, 151]], 1);
    box(49, 142, 16, 2, 5);
    box(56, 135, 2, 16, 5);
    for (let x = 91; x < 183; x += 9) box(x, 143, 4, 1, 3);
}

function indigo(art) {
    const { box, poly, line, ellipse, rnd } = art;
    box(0, 58, 320, 122, 1);
    box(0, 85, 320, 95, 2);
    sparks(art, 52, 5, 95, 4, 6);
    ellipse(233, 57, 42, 42, 3);
    ellipse(233, 57, 39, 39, 2);
    ellipse(240, 59, 29, 29, 4, 0.94);
    for (const [x, y, w] of [[46, 56, 14], [84, 72, 9], [135, 51, 14], [181, 77, 10], [292, 52, 14]]) {
        poly([[x - w, y], [x, y - w], [x + w, y], [x + 4, y + 14], [x - 4, y + 10]], 3);
        poly([[x, y - w], [x + w, y], [x + 4, y + 14], [x + 2, y]], 4);
        box(x - 2, y - 2, 5, 1, 5);
    }
    banks(art, [[0, 130], [32, 121], [56, 124], [73, 117], [102, 123], [126, 121], [160, 129], [185, 125], [207, 117], [251, 116], [263, 120], [300, 118], [320, 125]], 1);
    arch(art, 241, 143, 65, 4, 6, 2);
    arch(art, 241, 143, 45, 3, 5, 2);
    for (let y = 148; y < 178; y += 5) {
        const w = 48 + (y - 146) * 3;
        box(241 - (w >> 1), y, w, 5, 2);
        box(241 - (w >> 1), y, w, 1, 4);
    }
    for (let i = 0; i < 32; i++) {
        const x = rnd(320), y = 138 + rnd(42);
        box(x, y, 2 + rnd(6), 1, 3);
    }
    box(240, 101, 3, 3, 7);
    line(241, 94, 241, 113, 6);
    line(235, 102, 247, 102, 6);
}

function floresta(art) {
    const { box, poly, line, ellipse, rnd } = art;
    box(0, 52, 320, 128, 1);
    box(0, 91, 320, 89, 2);
    ellipse(174, 62, 54, 44, 3);
    ellipse(174, 65, 43, 35, 2);
    ellipse(177, 56, 20, 20, 4);
    for (let x = 0; x < 320; x += 10 + rnd(8)) pine(art, x, 105 + rnd(21), 24 + rnd(36), 3, 2);
    for (let x = -6; x < 320; x += 19 + rnd(19)) {
        const side = Math.abs(x - 170);
        pine(art, x, 132 + rnd(16), 23 + rnd(32) + (side >> 2), 2, 3);
    }
    banks(art, [[0, 130], [33, 132], [71, 140], [110, 145], [143, 151], [175, 145], [195, 139], [223, 141], [260, 138], [288, 128], [320, 125]], 1);
    poly([[178, 137], [200, 142], [180, 152], [185, 157], [222, 166], [248, 180], [117, 180], [137, 171], [152, 158], [147, 153], [155, 143]], 3);
    poly([[184, 142], [192, 143], [176, 152], [181, 160], [202, 167], [222, 180], [139, 180], [159, 164], [157, 152], [163, 146]], 4);
    for (let i = 0; i < 69; i++) {
        const side = i & 1;
        const x = (side ? 213 : 3) + rnd(side ? 110 : 128);
        const y = 122 + rnd(58);
        line(x, y, x + (side ? 3 : -2), y - 3 - rnd(4), i % 6 === 0 ? 4 : 2);
    }
    for (const [x, y] of [[17, 157], [30, 164], [287, 155], [293, 168], [255, 143]]) {
        box(x, y, 2, 6, 4);
        ellipse(x, y, 5, 3, 5);
        box(x - 1, y - 2, 2, 1, 6);
    }
    sparks(art, 52, 45, 165, 5, 7);
    pine(art, 13, 165, 115, 0, 2);
    pine(art, 304, 168, 118, 0, 2);
}

function gear(art, x, y, radius, rim, face, axle) {
    for (let tooth = 0; tooth < 12; tooth++) {
        const angle = Math.PI * tooth / 6;
        const tx = x + Math.round(Math.cos(angle) * radius);
        const ty = y + Math.round(Math.sin(angle) * radius);
        const size = Math.max(2, Math.round(radius / 5));
        art.box(tx - (size >> 1), ty - (size >> 1), size, size, rim);
    }
    art.ellipse(x, y, radius, radius, rim);
    art.ellipse(x, y, radius - 3, radius - 3, face);
    for (let i = 0; i < 4; i++) {
        const sx = i & 1 ? 1 : -1;
        const sy = i & 2 ? 1 : -1;
        const end = Math.round(radius * 0.6);
        art.line(x + sx, y, x + sx * end, y + sy * end, rim);
        art.line(x, y + sy, x + sx * end, y + sy * end, rim);
    }
    const hub = Math.max(2, radius >> 2);
    art.ellipse(x, y, hub, hub, rim);
    art.ellipse(x, y, hub - 1, hub - 1, axle);
}

function cobre(art) {
    const { box, poly, ellipse, line, rnd } = art;
    box(0, 32, 320, 148, 1);
    box(0, 91, 320, 89, 2);
    for (let y = 8; y < 121; y += 7) {
        for (let x = -(y % 2) * 8; x < 320; x += 16) {
            box(x, y, 15, 5, y > 75 && rnd(3) === 0 ? 3 : 2);
            if (rnd(4) === 0) box(x + 2, y + 1, 6 + rnd(7), 1, 3);
        }
    }
    box(29, 0, 24, 127, 3);
    box(31, 0, 4, 127, 4);
    box(47, 0, 5, 127, 2);
    box(29, 39, 123, 12, 3);
    box(30, 40, 122, 2, 5);
    for (const x of [45, 89, 118, 138]) {
        box(x, 36, 4, 17, 4);
        box(x + 1, 38, 2, 1, 6);
    }
    box(16, 87, 50, 7, 4);
    box(19, 88, 44, 2, 5);
    gear(art, 249, 77, 40, 4, 2, 5);
    gear(art, 205, 111, 16, 5, 3, 6);
    box(0, 140, 320, 40, 1);
    poly([[0, 144], [320, 128], [320, 139], [0, 157]], 4);
    line(0, 144, 319, 128, 5);
    for (let x = 0; x < 320; x += 18) {
        const y = 145 - Math.floor(x / 20);
        box(x, y, 3, 4, 2);
        if (x % 36 === 0) poly([[x, y + 10], [x + 7, y + 10], [x + 56, 180], [x + 50, 180]], 3);
    }
    ellipse(98, 148, 22, 9, 5);
    ellipse(98, 149, 19, 5, 6);
    for (let i = 0; i < 41; i++) {
        const up = rnd(62);
        const x = 93 - (up >> 2) + rnd(10 + (up >> 1));
        const y = 144 - up;
        box(x, y, 1, i % 7 === 0 ? 3 : 1, i % 5 === 0 ? 7 : 5 + rnd(2));
    }
}

function meiaNoite(art) {
    const { box, poly, ellipse, rnd } = art;
    box(0, 65, 320, 115, 1);
    box(0, 97, 320, 83, 2);
    sparks(art, 87, 3, 88, 4, 7);
    ellipse(239, 44, 35, 35, 2);
    ellipse(239, 44, 28, 28, 3, 0.94);
    ellipse(239, 44, 18, 18, 6);
    ellipse(244, 41, 15, 15, 5);
    for (const [x, y, r] of [[233, 34, 5], [248, 42, 3], [234, 53, 3], [242, 50, 6]]) ellipse(x, y, r, r - 1, 4);
    mount(art, 69, 64, -32, 161, 136, 3, 2);
    mount(art, 154, 86, 61, 247, 139, 3, 2);
    mount(art, 266, 70, 161, 359, 142, 4, 2);
    poly([[243, 103], [255, 86], [265, 71], [280, 89], [290, 100], [277, 96], [270, 106], [263, 95], [253, 105]], 5);
    poly([[39, 100], [61, 77], [68, 65], [86, 85], [90, 93], [75, 90], [70, 94], [59, 88]], 4);
    box(0, 143, 320, 37, 1);
    reflection(art, 267, 143, 78, 83, 3, 4);
    banks(art, [[0, 145], [25, 152], [40, 155], [51, 151], [76, 159], [89, 167], [134, 174], [158, 180], [320, 180]], 0);
    for (let i = 0; i < 20; i++) pine(art, rnd(95), 155 + rnd(26), 7 + rnd(27), 0, 1);
}

function vulcao(art) {
    const { box, poly, ellipse, line, rnd } = art;
    box(0, 47, 320, 133, 1);
    box(0, 83, 320, 97, 2);
    ellipse(224, 83, 109, 63, 3);
    ellipse(224, 83, 106, 58, 2);
    for (let i = 0; i < 20; i++) {
        const y = 14 + rnd(65);
        const x = 126 + rnd(144);
        box(x, y, 12 + rnd(32), 1 + rnd(3), i % 3 ? 3 : 4);
    }
    banks(art, [[0, 114], [28, 109], [35, 96], [51, 99], [69, 113], [87, 110], [121, 94], [140, 105], [178, 119], [211, 112], [253, 117], [282, 103], [301, 110], [320, 96]], 3);
    poly([[89, 161], [127, 140], [154, 110], [174, 103], [191, 80], [208, 70], [215, 58], [235, 58],
        [245, 71], [252, 100], [270, 116], [293, 157], [322, 168], [320, 180], [0, 180]], 1);
    poly([[215, 59], [217, 80], [202, 109], [204, 112], [190, 130], [178, 131], [165, 148], [152, 161], [137, 175],
        [108, 180], [78, 180], [118, 166], [142, 152], [155, 133], [169, 129], [186, 103], [202, 87]], 4);
    poly([[218, 62], [217, 77], [205, 108], [193, 118], [181, 130], [171, 133], [155, 149], [154, 155],
        [129, 172], [116, 174], [134, 163], [150, 151], [169, 132], [179, 130], [193, 116], [203, 104], [214, 79]], 6);
    box(216, 58, 19, 2, 7);
    line(234, 63, 249, 99, 3);
    line(249, 99, 268, 115, 3);
    line(243, 94, 248, 112, 4);
    line(248, 112, 257, 121, 5);
    banks(art, [[0, 143], [18, 139], [28, 145], [56, 149], [68, 164], [104, 168], [132, 180], [320, 180]], 0);
    sparks(art, 78, 20, 164, 5, 7);
}

function abissal(art) {
    const { box, poly, line, ellipse, rnd } = art;
    box(0, 0, 320, 70, 2);
    box(0, 70, 320, 110, 1);
    for (const dx of [30, 105, 231]) {
        poly([[dx, 0], [dx + 38, 0], [dx + 87, 122], [dx + 69, 100], [dx + 50, 93]], 2);
        poly([[dx + 13, 0], [dx + 29, 0], [dx + 67, 85], [dx + 56, 78]], 3);
    }
    banks(art, [[0, 66], [23, 82], [31, 95], [45, 97], [56, 120], [76, 127], [89, 152], [104, 155], [126, 180],
        [185, 180], [213, 155], [228, 148], [237, 124], [253, 116], [265, 96], [284, 91], [293, 78], [320, 59]], 2);
    banks(art, [[0, 92], [16, 102], [24, 120], [44, 128], [48, 140], [71, 143], [77, 155], [106, 170], [111, 180],
        [204, 180], [227, 164], [239, 152], [252, 147], [267, 131], [282, 123], [288, 111], [320, 86]], 0);
    for (let i = 0; i < 33; i++) {
        const side = i % 2;
        const x = side ? rnd(77) : 252 + rnd(68);
        const y = 150 + rnd(32);
        line(x, y, x + (i % 3 - 1) * 4, y - 5 - rnd(13), 3 + rnd(3));
        ellipse(x, y - 7, 2, 3, i % 4 === 0 ? 6 : 4);
    }
    for (const [cx, cy, r] of [[205, 69, 15], [170, 106, 9], [253, 37, 7], [109, 47, 6]]) {
        ellipse(cx, cy - 2, r + 4, Math.max(4, r >> 1), 2);
        ellipse(cx, cy, r, Math.max(3, r >> 1), 4);
        box(cx - r, cy, r * 2 + 1, 1, 5);
        box(cx - r - 1, cy + 1, r * 2 + 3, 8, 1);
        box(cx - r + 1, cy + 1, r * 2 - 1, 2, 5);
        for (let x = -r + 2; x <= r - 2; x += 4) {
            const h = 4 + rnd(r);
            line(cx + x, cy + 2, cx + x - 3, cy + 5 + h, 4);
            art.dot(cx + x - 3, cy + 5 + h, 6);
        }
    }
    sparks(art, 105, 13, 173, 3, 6);
}

function eclipse(art) {
    const { box, poly, line, ellipse, rnd } = art;
    box(0, 57, 320, 123, 1);
    box(0, 92, 320, 88, 2);
    sparks(art, 64, 5, 102, 4, 6);
    ellipse(214, 69, 43, 43, 2);
    ellipse(214, 69, 36, 36, 3);
    ellipse(214, 69, 32, 32, 5);
    ellipse(214, 69, 29, 29, 6);
    ellipse(211, 68, 28, 28, 0);
    box(236, 70, 9, 1, 7);
    box(240, 67, 1, 7, 7);
    for (let i = 0; i < 20; i++) {
        const x = rnd(320), y = 86 + rnd(40);
        box(x, y, 6 + rnd(32), 1, 3);
    }
    banks(art, [[0, 122], [29, 112], [59, 115], [89, 110], [119, 118], [141, 113], [177, 124], [201, 119], [229, 122], [251, 117], [275, 115], [300, 119], [320, 107]], 3);
    banks(art, [[0, 152], [44, 150], [56, 144], [87, 147], [111, 140], [141, 149], [170, 141], [194, 149], [218, 143], [244, 147], [273, 137], [290, 136], [320, 143]], 1);
    arch(art, 77, 155, 62, 2, 5, 1);
    arch(art, 265, 151, 31, 2, 4, 1);
    poly([[41, 156], [41, 136], [49, 128], [49, 155]], 3);
    poly([[101, 152], [101, 115], [111, 109], [109, 153]], 3);
    for (const [x, y] of [[49, 155], [59, 142], [98, 135], [105, 151], [253, 136], [274, 142]]) line(x, y, x + 5, y - 1, 5);
    for (let i = 0; i < 42; i++) {
        const x = rnd(320), y = 153 + rnd(26);
        box(x, y, 3 + rnd(13), 1, i % 7 ? 2 : 4);
    }
    for (let i = 0; i < 7; i++) {
        const y = 128 + i * 7;
        box(200 - i * 8, y, 23 + 16 * i, 2, 3);
        box(199 - i * 8, y, 3, 1, 5);
    }
}

const themes = [
    ['marinho', ['07111c', '0d1d2b', '122c3e', '1b4251', '296472', '47959c', '75bbb7', 'd7ac70'], marinho],
    ['grafite', ['0a0c11', '11171e', '19232b', '29353e', '374b52', '52666d', '90a2a2', 'db9d56'], grafite],
    ['oled', ['000000', '080a17', '111931', '223655', '305270', '507489', '82aeb6', 'abc9d5'], oled],
    ['contraste', ['000000', '101015', '222632', '373f50', '566479', '9daabb', 'bcc8d9', 'e6e9f2'], contraste],
    ['indigo', ['0b0a18', '151329', '211c3b', '312a50', '483b73', '6f58a1', 'a487c2', 'e5bbed'], indigo],
    ['floresta', ['07100c', '0c1a14', '142820', '1c3e2c', '2d5c3e', '4a7960', '78a36a', 'c4cb80'], floresta],
    ['cobre', ['140e10', '211618', '2d2221', '473129', '644134', '8f5c43', 'bd8258', 'eeb472'], cobre],
    ['meia-noite', ['080c18', '0f162b', '192541', '263957', '3d547e', '566f99', '91a5bf', 'c4d4e2'], meiaNoite],
    ['vulcao', ['150a0c', '241216', '371b20', '532b2c', '753b35', 'a7563e', 'd58449', 'fabb6f'], vulcao],
    ['abissal', ['040f15', '09202a', '103440', '184b55', '276b72', '409792', '70c0ad', 'a0dec5'], abissal],
    ['eclipse', ['100b1b', '20132b', '321d3b', '4a2a50', '694064', 'a26175', 'ce8586', 'edaba0'], eclipse],
];

const layoutMarks = {
    marinho: { glyph: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], row: 12, rise: -3, mode: 'wave' },
    grafite: { glyph: ['###..', '##...', '#....', '...##', '..###'], row: 10, rise: 0, mode: 'track' },
    oled: { glyph: ['..#..', '.....', '#...#', '.....', '..#..'], row: 13, rise: 0, mode: 'dots' },
    contraste: { glyph: ['#.#.#', '.#.#.', '#.#.#', '.#.#.', '#.#.#'], row: 11, rise: 3, mode: 'box' },
    indigo: { glyph: ['#....', '.#...', '..#..', '...#.', '....#'], row: 11, rise: -4, mode: 'wave' },
    floresta: { glyph: ['...##', '.##..', '#...#', '..##.', '##...'], row: 10, rise: -4, mode: 'dots' },
    cobre: { glyph: ['#..#.', '.##.#', '.##..', '#..##', '.#...'], row: 11, rise: 2, mode: 'track' },
    'meia-noite': { glyph: ['..#..', '.#.#.', '#...#', '.#.#.', '..#..'], row: 11, rise: -2, mode: 'box' },
    vulcao: { glyph: ['...##', '..##.', '.##..', '##...', '#....'], row: 12, rise: -5, mode: 'track' },
    abissal: { glyph: ['#...#', '.....', '..#..', '.....', '#...#'], row: 9, rise: 7, mode: 'wave' },
    eclipse: { glyph: ['.+.+.', '#...#', '#...#', '.....', '..#..'], row: 12, rise: 3, mode: 'dots' },
};

function stamp(art, pattern, x, y, tint, speck, scale = 1) {
    pattern.forEach((row, i) => {
        [...row].forEach((pixel, j) => {
            if (pixel !== '.') art.box(x + j * scale, y + i * scale, scale, scale, pixel === '+' ? speck : tint);
        });
    });
}

const topMotifs = {
    marinho({ box, poly, line }, x) {
        for (let i = 0; i < 5; i++) box(x - 23 + i * 4, 15 + i, 38 - i * 5, 1, 2 + (i % 2));
        poly([[x - 19, 16], [x - 17, 7], [x - 13, 7], [x - 11, 16]], 4);
        box(x - 17, 6, 5, 1, 6);
        line(x - 12, 6, x + 10, 10, 3);
        poly([[x + 6, 14], [x + 11, 6], [x + 11, 14]], 5);
        poly([[x + 4, 15], [x + 19, 15], [x + 16, 18], [x + 7, 18]], 3);
    },
    grafite({ box, poly, line }, x) {
        poly([[x - 24, 9], [x - 19, 5], [x + 19, 5], [x + 24, 9], [x + 24, 15], [x + 18, 19], [x - 18, 19], [x - 24, 15]], 3);
        box(x - 18, 7, 37, 10, 1);
        for (let i = -15; i < 19; i += 8) {
            line(x + i, 9, x + i + 5, 15, 4);
            line(x + i + 1, 9, x + i + 6, 15, 2);
        }
        box(x - 22, 11, 2, 2, 6);
        box(x + 21, 11, 2, 2, 6);
    },
    oled({ box, line, ellipse, dot }, x) {
        ellipse(x + 7, 11, 9, 8, 3, 0.85);
        ellipse(x + 7, 13, 17, 3, 4, 0.80);
        line(x - 24, 11, x - 17, 6, 3);
        box(x - 17, 5, 2, 2, 5);
        for (const [dx, y] of [[-27, 7], [-22, 16], [-11, 8], [-7, 18], [24, 10]]) dot(x + dx, y, 4);
    },
    contraste({ box, poly, line }, x) {
        for (const dx of [-17, 0, 17]) {
            const a = x + dx;
            poly([[a - 4, 4], [a + 4, 4], [a + 8, 8], [a + 8, 15], [a + 4, 19], [a - 4, 19], [a - 8, 15], [a - 8, 8]], 3);
            box(a - 4, 6, 9, 11, 1);
            line(a - 3, 11, a + 3, 11, 5);
            line(a, 8, a, 14, 5);
        }
    },
    indigo(art, x) {
        const { box, poly } = art;
        for (const dx of [-19, 0, 19]) {
            const a = x + dx;
            const y = dx === 0 ? 4 : 7;
            poly([[a, y], [a + 6, y + 6], [a, y + 12], [a - 6, y + 6]], 4);
            poly([[a, y], [a + 6, y + 6], [a, y + 12], [a + 1, y + 6]], 5);
            box(a - 1, y + 5, 3, 1, 6);
        }
        box(x - 9, 18, 19, 2, 3);
    },
    floresta(art, x) {
        const { box, dot } = art;
        for (const [dx, size] of [[-21, 14], [-9, 17], [5, 12], [16, 15]]) pine(art, x + dx, 18, size, 3, 4);
        box(x - 25, 18, 48, 2, 2);
        dot(x - 15, 6, 6);
        dot(x + 24, 11, 6);
        dot(x + 9, 5, 5);
    },
    cobre(art, x) {
        const { box, line } = art;
        box(x - 25, 9, 46, 4, 3);
        line(x - 25, 9, x + 20, 9, 6);
        for (const dx of [-23, -9, 22]) box(x + dx, 8, 3, 6, 4);
        gear(art, x + 8, 11, 7, 5, 2, 7);
        gear(art, x - 3, 16, 4, 4, 2, 6);
    },
    'meia-noite'(art, x) {
        const { box, poly, ellipse } = art;
        ellipse(x + 14, 8, 5, 5, 5);
        ellipse(x + 16, 6, 4, 4, 3);
        poly([[x - 27, 19], [x - 11, 6], [x - 1, 18], [x + 6, 11], [x + 18, 19]], 3);
        poly([[x - 18, 12], [x - 11, 6], [x - 6, 12], [x - 11, 10]], 5);
        box(x - 27, 19, 46, 1, 4);
    },
    vulcao({ poly, line, dot }, x) {
        poly([[x - 25, 20], [x - 15, 15], [x - 7, 15], [x + 1, 6], [x + 11, 6], [x + 19, 16], [x + 26, 20]], 3);
        line(x + 6, 7, x + 6, 11, 6);
        line(x + 6, 11, x - 9, 19, 5);
        line(x + 11, 8, x + 16, 14, 4);
        for (const [dx, y] of [[-6, 5], [-12, 9], [5, 3], [10, 4], [18, 7], [23, 10]]) dot(x + dx, y, 5);
    },
    abissal({ ellipse, box, line }, x) {
        for (const [dx, y, r] of [[-16, 10, 4], [1, 8, 7], [21, 12, 4]]) {
            ellipse(x + dx, y, r, 3, 4);
            box(x + dx - r, y + 1, r * 2 + 1, 2, 2);
            for (let i = -r + 2; i < r; i += 3) line(x + dx + i, y + 2, x + dx + i - 2, y + 6 + (i & 1), 5);
        }
    },
    eclipse({ box, ellipse, poly }, x) {
        ellipse(x + 7, 11, 8, 8, 5);
        ellipse(x + 6, 10, 7, 7, 0);
        poly([[x - 22, 17], [x - 22, 11], [x - 17, 7], [x - 12, 11], [x - 12, 17], [x - 16, 17],
            [x - 16, 12], [x - 18, 12], [x - 18, 17]], 4);
        box(x - 24, 17, 14, 1, 3);
        box(x + 14, 12, 3, 1, 7);
        box(x + 15, 11, 1, 3, 7);
    },
};

function topStrip(art, name) {
    const { box, rnd } = art;
    box(0, 0, 128, 1, 3);
    box(0, 1, 128, 1, 1);
    box(0, 21, 128, 1, 1);
    box(0, 22, 128, 1, 4);
    for (const x of [32, 96]) {
        topMotifs[name](art, x);
        for (let i = 0; i < 5; i++) art.dot(x - 24 + rnd(49), 3 + rnd(17), 2 + rnd(2));
    }
}

function layoutStrip(art, name) {
    const { box, line } = art;
    const { glyph, row, rise, mode } = layoutMarks[name];
    box(0, 2, 128, 1, 1);
    box(0, row, 128, 1, mode === 'dots' ? 1 : 3);
    box(0, row + 3, 128, 1, 1);
    box(0, 20, 128, 1, 3);
    for (const center of [16, 48, 80, 112]) {
        box(center - 7, row - 4, 15, 9, 1);
        if (mode === 'box') {
            box(center - 6, row - 4, 13, 9, 4);
            box(center - 5, row - 3, 11, 7, 2);
        }
        stamp(art, glyph, center - 2, row - 2, 5, 6);
        for (const side of [-1, 1]) {
            const x = center + side * 9;
            const y = row + rise;
            if (mode === 'track') {
                box(x - 2, y - 2, 5, 4, 3);
                line(x - 2, y - 2, x + 2, y - 2, 5);
                art.dot(x, y + 2, 4);
            } else if (mode === 'dots') {
                box(x, row, 2, 1, 5);
                art.dot(x + side * 2, y + 1, 4);
                art.dot(x + side * 4, y, 3);
            } else if (mode === 'wave') {
                line(x, row, x + side * 4, y, 3);
                box(x + side * 4, y, 1, 1, 5);
            } else {
                line(x, y, x + side * 4, y, 4);
                art.dot(x + side * 2, row, 5);
            }
        }
    }
}

function renderThemeArt() {
    for (const directory of ['scenes', 'top', 'layout']) mkdirSync(new URL(directory, output), { recursive: true });
    themes.forEach(([name, palette, renderScene], index) => {
        const seed = 1823 + index * 12317;
        const scene = canvas(320, 180, palette, seed);
        const top = canvas(128, 24, palette, seed);
        const layout = canvas(128, 24, palette, seed);
        renderScene(scene);
        topStrip(top, name);
        layoutStrip(layout, name);
        for (const [directory, art] of [['scenes', scene], ['top', top], ['layout', layout]]) {
            writeFileSync(new URL(directory + '/' + name + '.png', output), png(art));
        }
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) renderThemeArt();

export { canvas, png, sparks, banks, pine, mount, reflection, arch };
