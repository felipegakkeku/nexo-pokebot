import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const stylesCss = readFileSync(new URL('../src/electron/styles.css', import.meta.url), 'utf8');
const hubControlsCss = readFileSync(new URL('../src/electron/hub-controls.css', import.meta.url), 'utf8');
const pixelBackdropsCss = readFileSync(new URL('../src/electron/pixel-backdrops.css', import.meta.url), 'utf8');
const allCss = [
    ['src/electron/styles.css', stylesCss],
    ['src/electron/hub-controls.css', hubControlsCss],
    ['src/electron/pixel-backdrops.css', pixelBackdropsCss],
];

function extractKeyframesBlock(css, name) {
    const startRe = new RegExp(`@keyframes\\s+${name}\\s*\\{`);
    const match = startRe.exec(css);
    assert.ok(match, `@keyframes ${name} deve existir`);
    let depth = 0;
    let i = match.index + match[0].length - 1;
    for (; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(match.index, i + 1);
        }
    }
    assert.fail(`Bloco @keyframes ${name} nao fechado`);
}

function extractTransitions(css) {
    const results = [];
    const re = /transition\s*:([^;{}]+);/g;
    let m;
    while ((m = re.exec(css)) !== null) {
        results.push(m[1]);
    }
    return results;
}

test('nenhum transition anima width, box-shadow ou propriedades de offset nos CSS', () => {
    for (const [file, css] of allCss) {
        const transitions = extractTransitions(css);
        for (const decl of transitions) {
            assert.equal(/\bwidth\b/i.test(decl), false, `${file}: transition nao deve animar width (${decl.trim()})`);
            assert.equal(/\bbox-shadow\b/i.test(decl), false, `${file}: transition nao deve animar box-shadow (${decl.trim()})`);
            assert.equal(/\b(?:right|left|top|bottom)\b/i.test(decl), false, `${file}: transition nao deve animar offset (${decl.trim()})`);
        }
    }
});

test('keyframes shiny-flash, col-pulse e milestone-flash nao usam box-shadow nem filter', () => {
    for (const name of ['shiny-flash', 'col-pulse', 'milestone-flash']) {
        const block = extractKeyframesBlock(stylesCss, name);
        assert.equal(/\bbox-shadow\b/i.test(block), false, `@keyframes ${name} nao deve animar box-shadow`);
        assert.equal(/\bfilter\b/i.test(block), false, `@keyframes ${name} nao deve animar filter`);
        assert.ok(/\bopacity\b/i.test(block), `@keyframes ${name} deve animar opacity`);
    }
});

test('keyframes fx-header-edge usa transform/opacity sem clip-path', () => {
    const block = extractKeyframesBlock(stylesCss, 'fx-header-edge');
    assert.equal(/\bclip-path\b/i.test(block), false, '@keyframes fx-header-edge nao deve animar clip-path');
    assert.ok(/\btransform\b/i.test(block), '@keyframes fx-header-edge deve animar transform');
    assert.ok(/\bopacity\b/i.test(block), '@keyframes fx-header-edge deve animar opacity');
});

test('pseudo-elementos animados preservam prefers-reduced-motion e --fx-play', () => {
    assert.match(stylesCss, /\.flash-shiny::after\s*\{[\s\S]*?animation:\s*shiny-flash[\s\S]*?animation-play-state:\s*var\(--fx-play,\s*running\)/);
    assert.match(stylesCss, /\.dock-col\.pulse::after\s*\{[\s\S]*?animation:\s*col-pulse[\s\S]*?animation-play-state:\s*var\(--fx-play,\s*running\)/);
    assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*?\.toast-item\.reward\s+\.toast-icon::after\s*\{[\s\S]*?animation:\s*milestone-flash[\s\S]*?animation-play-state:\s*var\(--fx-play,\s*running\)/);
    assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.flash-shiny::after[\s\S]*?\.dock-col\.pulse::after[\s\S]*?animation:\s*none\s*!important/);
    assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*?fx-header-edge[\s\S]*?animation-play-state:\s*var\(--fx-play,\s*running\)/);
});

test('nenhum arquivo alterado ou criado contem travessao U+2014', () => {
    const testSelf = readFileSync(new URL(import.meta.url), 'utf8');
    for (const [file, content] of [...allCss, ['tests/gpu-animations.test.mjs', testSelf]]) {
        assert.equal(content.includes('\u2014'), false, `${file} nao deve conter U+2014`);
    }
});
