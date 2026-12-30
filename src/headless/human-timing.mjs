// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Ritmo humano para as automacoes: distribuicao assimetrica (estilo reacao humana, nao uniforme nem fixa),
// deriva suave de cadencia por sessao/conta e pausas naturais entre telas diferentes.
// Nunca reduz abaixo dos pisos de espera do jogo (screen-rules / server-guard).

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const safeRand = (rand = Math.random) => {
    const raw = typeof rand === 'function' ? Number(rand()) : Math.random();
    if (!Number.isFinite(raw)) return 0.5;
    return clamp(raw, 0, 0.9999999);
};

/**
 * Amostra em [0, 1] com curva parecida com tempo de reacao humano:
 * corpo concentrado perto do centro-baixo (Irwin-Hall de 3 amostras com leve assimetria a direita)
 * e cauda ocasional (pequena distracao/leitura).
 * @param {() => number} [rand=Math.random]
 * @param {{ skew?: number, tailChance?: number }} [opts]
 * @returns {number}
 */
export function sampleHumanUnit(rand = Math.random, { skew = 1.35, tailChance = 0.1 } = {}) {
    if (tailChance > 0 && safeRand(rand) < tailChance) {
        const tail = Math.sqrt(safeRand(rand));
        return clamp(0.68 + 0.32 * tail, 0, 1);
    }
    const bell = (safeRand(rand) + safeRand(rand) + safeRand(rand)) / 3;
    return clamp(bell ** skew, 0, 1);
}

/**
 * Sorteia um intervalo em ms entre minMs e maxMs com distribuicao humana e deriva de ritmo opcional.
 * Sempre respeita floorMs e ceilingMs.
 */
export function humanRange(
    minMs,
    maxMs,
    {
        rand = Math.random,
        tempo = 1,
        floorMs = null,
        ceilingMs = Infinity,
        skew = 1.35,
        tailChance = 0.1,
    } = {},
) {
    const lo = Math.max(0, Number(minMs) || 0);
    const hi = Math.max(lo, Number(maxMs) || lo);
    const effFloor = floorMs != null ? Math.max(0, Number(floorMs) || 0) : lo;
    const effCeil = Number.isFinite(ceilingMs) ? Math.max(effFloor, ceilingMs) : Infinity;
    if (hi <= lo) return Math.round(clamp(lo, effFloor, effCeil));

    const unit = sampleHumanUnit(rand, { skew, tailChance });
    const raw = lo + (hi - lo) * unit;
    const safeTempo = Number.isFinite(Number(tempo)) && Number(tempo) > 0 ? Number(tempo) : 1;
    // A deriva de ritmo desloca suavemente a faixa sem nunca cruzar o piso de seguranca.
    const drifted = safeTempo === 1 ? raw : lo + (raw - lo) * safeTempo;
    const maxAllowed = Math.min(effCeil, safeTempo > 1 ? Math.max(hi, Math.round(hi * Math.min(1.35, safeTempo))) : hi);
    return Math.round(clamp(drifted, effFloor, Math.max(effFloor, maxAllowed)));
}

/**
 * Converte um intervalo fixo em um intervalo natural ao redor de baseMs, com pausas ocasionais mais longas.
 */
export function humanSpread(
    baseMs,
    {
        minFactor = 0.85,
        maxFactor = 1.35,
        floorMs = 0,
        ceilingMs = Infinity,
        rand = Math.random,
        tempo = 1,
        pauseChance = 0,
        pauseMaxFactor = 1.75,
        skew = 1.3,
        tailChance = 0.08,
    } = {},
) {
    const base = Math.max(0, Number(baseMs) || 0);
    if (base <= 0) return 0;
    const isPause = pauseChance > 0 && safeRand(rand) < pauseChance;
    const loF = isPause ? Math.max(minFactor, maxFactor * 0.95) : minFactor;
    const hiF = isPause ? Math.max(loF, pauseMaxFactor) : Math.max(loF, maxFactor);
    const min = Math.max(floorMs, base * loF);
    const max = Math.min(ceilingMs, Math.max(min, base * hiF));
    return humanRange(min, max, {
        rand,
        tempo,
        floorMs: Math.max(floorMs, min),
        ceilingMs,
        skew,
        tailChance: isPause ? 0 : tailChance,
    });
}

/** Agrupa tipos de comando pela tela do jogo, para diferenciar cliques na mesma tela de troca de tela. */
export function screenGroupOf(type) {
    const t = String(type || '');
    if (!t) return 'other';
    if (t === 'shop.buy') return 'shop';
    if (t === 'passe.resgatar') return 'pass';
    if (t.startsWith('prey.')) return 'prey';
    if (t.startsWith('chocadeira.') || t.startsWith('ovoShiny.')) return 'hatchery';
    if (t.startsWith('sacrificio.')) return 'sacrifice';
    if (t.startsWith('pvp.')) return 'pvp';
    if (t.startsWith('ginasio.')) return 'gym';
    if (t.startsWith('boss.')) return 'boss';
    if (t.startsWith('torre.')) return 'tower';
    if (t.startsWith('market.') || t.startsWith('leilao.')) return 'market';
    if (t.startsWith('team.') || t.startsWith('colecao.') || t.startsWith('pokemon.') || t.startsWith('xpshare')) return 'team';
    if (t.startsWith('casa.') || t.startsWith('bicicleta.')) return 'gear';
    if (t.startsWith('raid.') || t.startsWith('showdown.') || t.startsWith('campeonato.')) return 'events';
    if (t === 'auto.set') return 'auto';
    if (t.startsWith('hunt.') || t.startsWith('centro.') || t.startsWith('outland.') || t.startsWith('safari.') || t.startsWith('mistico.')) return 'hunt';
    return 'other';
}

const STARTUP_WINDOWS = Object.freeze({
    tick: [650, 1_900],
    tower: [1_200, 3_600],
    guide: [1_500, 4_400],
    topcatch: [2_100, 5_200],
    sniper: [3_200, 7_800],
    vote: [4_500, 11_500],
    advisor: [16_000, 34_000],
});

/** Rodadas vazias a partir das quais o Sniper entra na espera longa, e quantas leva até chegar nela inteira. */
const SNIPER_IDLE_LONG_FROM = 12;
const SNIPER_IDLE_LONG_ROUNDS = 6;
/** Tempo reservado para o lance chegar ao jogo antes do fim do lote. */
const AUCTION_SEND_MARGIN_MS = 400;

const DAILY_WINDOW_OFFSETS = Object.freeze({
    pass: [20_000, 175_000],
    prey: [25_000, 180_000],
    raid: [25_000, 180_000],
    showdown: [25_000, 180_000],
    bossDay: [30_000, 180_000],
    towerDay: [35_000, 180_000],
    seasonalDay: [18_000, 140_000],
});

/** Hash deterministico simples (FNV-1a 32-bit) em [0, 1) para manter cadencia estavel por conta entre reinicios. */
function hashAccountUnit(key, salt = 0) {
    const str = String(key || '').trim().toLowerCase();
    if (!str) return null;
    let h = (0x811c9dc5 ^ (salt >>> 0)) >>> 0;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return (h >>> 0) / 4294967296;
}

/** Menor distância entre duas contas na mesma janela do dia: sorteada de 25 a 45 s. */
export const WINDOW_ACCOUNT_GAP_MS = Object.freeze([25_000, 45_000]);

/**
 * Horários já tomados em cada janela do dia pelas contas deste processo, para a virada não juntar todas no mesmo
 * instante. Guarda só as janelas mais recentes e poucas contas em cada uma.
 */
export function createWindowRegistry({ maxWindows = 64, maxOwners = 16 } = {}) {
    const windows = new Map(); // janela -> Map(conta -> atraso em ms)
    return {
        /** Perto do atraso pedido e a pelo menos `gapMs` das outras contas; passa de `maxMs` só se a faixa encheu. */
        reserve(windowId, owner, wantedMs, { minMs = 0, maxMs = Infinity, gapMs: rawGapMs = WINDOW_ACCOUNT_GAP_MS[0] } = {}) {
            const gapMs = Math.ceil(rawGapMs); // inteiro: a soma com o atraso de outra conta precisa ser exata
            let owners = windows.get(windowId);
            if (owners) windows.delete(windowId); // volta para o fim: a mais antiga sai primeiro
            else owners = new Map();
            windows.set(windowId, owners);
            while (windows.size > maxWindows) windows.delete(windows.keys().next().value);
            if (owners.has(owner)) return owners.get(owner);
            const taken = [...owners.values()];
            const free = (ms) => ms >= minMs && taken.every((other) => Math.abs(other - ms) >= gapMs);
            const nearest = [wantedMs, ...taken.flatMap((other) => [other - gapMs, other + gapMs])]
                .filter(free)
                .sort((a, b) => (Number(a > maxMs) - Number(b > maxMs)) || Math.abs(a - wantedMs) - Math.abs(b - wantedMs));
            const offset = Math.round(nearest[0] ?? wantedMs);
            owners.set(owner, offset);
            while (owners.size > maxOwners) owners.delete(owners.keys().next().value);
            return offset;
        },
        size: () => windows.size,
    };
}

/** O registro de todas as contas deste processo. */
export const sharedWindowRegistry = createWindowRegistry();

const deriveAccountProfile = (accountKey) => {
    const uTempo = hashAccountUnit(accountKey, 17);
    if (uTempo === null) {
        return { anchor: 1.04, breathGapScale: 1, breathDurScale: 1 };
    }
    const uGap = hashAccountUnit(accountKey, 131);
    const uDur = hashAccountUnit(accountKey, 257);
    return {
        anchor: Number((0.91 + uTempo * 0.26).toFixed(4)),
        breathGapScale: Number((0.88 + uGap * 0.26).toFixed(4)),
        breathDurScale: Number((0.85 + uDur * 0.33).toFixed(4)),
    };
};

/**
 * Cria um controlador de ritmo humano por conta/instancia.
 * Em testes automatizados (`NODE_TEST_CONTEXT`), fica desligado por padrao salvo se `enabled: true` for passado,
 * preservando testes deterministicos enquanto o app real opera sempre com ritmo natural.
 */
export function createHumanPace({
    enabled = !process.env.NODE_TEST_CONTEXT,
    rand = Math.random,
    now = Date.now,
    accountKey = null,
    windowRegistry = process.env.NODE_TEST_CONTEXT ? null : sharedWindowRegistry,
} = {}) {
    const active = Boolean(enabled);
    let windowOwner = String(accountKey || '').trim().toLowerCase() || Symbol('conta');
    let profile = deriveAccountProfile(accountKey);
    // Cada conta nasce com um andamento proprio e deriva suavemente ao redor da sua ancora estavel.
    let currentTempo = active
        ? (accountKey
            ? clamp(profile.anchor + (safeRand(rand) - 0.5) * 0.14, 0.86, 1.34)
            : 0.9 + safeRand(rand) * 0.28)
        : 1;
    const initAt = now();
    let lastDriftAt = initAt;
    let nextDriftMs = active ? 25_000 + safeRand(rand) * 65_000 : Infinity;

    const scheduleNextBreathFrom = (baseTs) => {
        if (!active) return { start: Infinity, end: Infinity };
        const gapLo = Math.round(45 * 60_000 * profile.breathGapScale);
        const gapHi = Math.round(90 * 60_000 * profile.breathGapScale);
        const durLo = Math.round(2 * 60_000 * profile.breathDurScale);
        const durHi = Math.round(5 * 60_000 * profile.breathDurScale);
        const start = baseTs + humanRange(gapLo, gapHi, { rand, floorMs: 35 * 60_000, ceilingMs: 110 * 60_000, tailChance: 0 });
        const dur = humanRange(durLo, durHi, { rand, floorMs: 90_000, ceilingMs: 6 * 60_000, tailChance: 0 });
        return { start, end: start + dur };
    };
    let breath = null;

    const setAccountKey = (nextKey) => {
        const clean = String(nextKey || '').trim().toLowerCase();
        if (!clean) return;
        if (windowOwner !== clean) {
            windowOwner = clean;
            windowOffsets.clear();
        }
        const nextProfile = deriveAccountProfile(clean);
        if (nextProfile.anchor === profile.anchor && nextProfile.breathGapScale === profile.breathGapScale) return;
        profile = nextProfile;
        if (active) {
            currentTempo = clamp(currentTempo * 0.45 + profile.anchor * 0.55, 0.86, 1.34);
        }
    };

    const tempoAnchor = () => (active ? profile.anchor : 1);

    const tempo = () => {
        if (!active) return 1;
        const ts = now();
        if (ts - lastDriftAt >= nextDriftMs) {
            lastDriftAt = ts;
            nextDriftMs = 25_000 + safeRand(rand) * 65_000;
            // Reversao suave para a ancora da conta com passo aleatorio (estilo Ornstein-Uhlenbeck).
            const pull = (profile.anchor - currentTempo) * 0.28;
            const noise = ((safeRand(rand) + safeRand(rand)) - 1) * 0.14;
            currentTempo = clamp(currentTempo + pull + noise, 0.86, 1.34);
        }
        return currentTempo;
    };

    /** Pausa natural de atencao ("respiro" de 2 a 5 min a cada 45 a 90 min) apenas para menus nao urgentes. */
    const breathRemainingMs = () => {
        if (!active) return 0;
        const ts = now();
        if (!breath) breath = scheduleNextBreathFrom(initAt);
        if (ts < breath.start) return 0;
        if (ts < breath.end) return Math.max(0, Math.round(breath.end - ts));
        breath = scheduleNextBreathFrom(ts);
        return 0;
    };
    const isTakingBreath = () => breathRemainingMs() > 0;

    const range = (minMs, maxMs, opts = {}) => {
        if (!active) return Math.round(Math.max(0, Number(minMs) || 0));
        return humanRange(minMs, maxMs, { rand, tempo: tempo(), ...opts });
    };

    const spread = (baseMs, opts = {}) => {
        const base = Math.max(0, Number(baseMs) || 0);
        if (!active) return base;
        return humanSpread(base, { rand, tempo: tempo(), ...opts });
    };

    /** Cooldown sempre >= baseMs, com folga natural acima do piso. */
    const cooldown = (baseMs, { minExtra = 0.04, maxExtra = 0.36, maxMs = Infinity } = {}) => {
        const base = Math.max(0, Number(baseMs) || 0);
        if (!active || base <= 0) return base;
        const min = base * (1 + Math.max(0, minExtra));
        const max = Math.min(maxMs, base * (1 + Math.max(minExtra, maxExtra)));
        return humanRange(min, max, { rand, tempo: tempo(), floorMs: base, ceilingMs: maxMs });
    };

    const captureReaction = ({ shiny = false, expiring = false, remainingMs = Infinity } = {}) => {
        if (!active) return 0;
        const margin = shiny || expiring ? 1_600 : 2_200;
        const cap = Number.isFinite(remainingMs) ? Math.max(0, remainingMs - margin) : Infinity;
        if (cap <= 180) return Math.round(Math.max(0, cap));
        // Micro-distracao ocasional (~7%) somente em corpos comuns com bastante prazo restante (>12s).
        // Shinies e corpos acabando permanecem sempre rapidos e seguros.
        if (!shiny && !expiring && remainingMs > 12_000 && safeRand(rand) < 0.07) {
            const hiDistract = Math.min(2_800, cap);
            const loDistract = Math.min(1_400, hiDistract);
            return humanRange(loDistract, hiDistract, {
                rand,
                tempo: tempo(),
                floorMs: loDistract,
                ceilingMs: hiDistract,
                tailChance: 0,
            });
        }
        const [lo, hi] = shiny || expiring ? [240, 620] : [420, 1_280];
        return humanRange(Math.min(lo, cap), Math.min(hi, cap), {
            rand,
            tempo: tempo(),
            floorMs: Math.min(200, cap),
            ceilingMs: cap,
            tailChance: shiny || expiring ? 0.03 : 0.09,
        });
    };

    const captureDrainGap = (baseMs = 1_250) => {
        if (!active) return baseMs;
        return humanRange(900, 1_900, { rand, tempo: tempo(), floorMs: 800, ceilingMs: 2_350 });
    };

    const mysticReaction = (remainingMs = Infinity) => {
        if (!active) return 0;
        const cap = Number.isFinite(remainingMs) ? Math.max(0, remainingMs - 2_500) : Infinity;
        if (cap <= 220) return 0;
        return humanRange(Math.min(450, cap), Math.min(1_180, cap), {
            rand,
            tempo: tempo(),
            floorMs: Math.min(250, cap),
            ceilingMs: cap,
            tailChance: 0.05,
        });
    };

    const preyPickReadDelay = () => (
        active ? humanRange(2_000, 4_800, { rand, tempo: tempo(), floorMs: 2_000, ceilingMs: 5_800 }) : 0
    );

    const raidTeamPickDelay = () => (
        active ? humanRange(1_800, 4_200, { rand, tempo: tempo(), floorMs: 1_800, ceilingMs: 5_200 }) : 0
    );

    const firstSpacedReaction = (baseGapMs, nextType = null) => {
        const base = Math.max(0, Number(baseGapMs) || 0);
        if (!active || base <= 0) return 0;
        if (nextType === 'prey.escolher') return Math.max(base, preyPickReadDelay());
        if (nextType === 'raid.equipe') return Math.max(base, raidTeamPickDelay());
        const lo = Math.round(base * 0.55);
        const hi = Math.round(base * 1.75);
        return humanRange(lo, hi, { rand, tempo: tempo(), floorMs: lo, ceilingMs: Math.round(base * 2.4) });
    };

    const spacedGap = (prevType, nextType, baseGapMs) => {
        const base = Math.max(0, Number(baseGapMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        if (nextType === 'prey.escolher') {
            return Math.max(base, preyPickReadDelay());
        }
        if (nextType === 'raid.equipe') {
            return Math.max(base, raidTeamPickDelay());
        }
        const sameScreen = !prevType || screenGroupOf(prevType) === screenGroupOf(nextType);
        const lo = sameScreen ? base : Math.round(base * 2.1);
        const hi = sameScreen ? Math.round(base * 2.2) : Math.round(base * 4.5);
        return humanRange(lo, hi, { rand, tempo: tempo(), floorMs: base, ceilingMs: Math.round(hi * 1.25) });
    };

    const marketQueryGap = (baseGapMs = 5_000) => {
        const base = Math.max(0, Number(baseGapMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        const scale = Math.min(1, base / 5_000);
        return humanRange(base + Math.round(550 * scale), base + Math.round(3_400 * scale), {
            rand,
            tempo: tempo(),
            floorMs: base,
            ceilingMs: base + Math.round(4_800 * scale),
        });
    };

    const marketBuyWait = (baseWaitMs = 2_000) => {
        const base = Math.max(0, Number(baseWaitMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        const scale = Math.min(1, base / 2_000);
        return humanRange(base + Math.round(350 * scale), base + Math.round(2_350 * scale), {
            rand,
            tempo: tempo(),
            floorMs: base,
            ceilingMs: base + Math.round(3_200 * scale),
        });
    };

    const marketCancelGap = (baseGapMs = 1_500) => {
        const base = Math.max(0, Number(baseGapMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        const scale = Math.min(1, base / 1_500);
        return humanRange(base + Math.round(350 * scale), base + Math.round(1_650 * scale), {
            rand,
            tempo: tempo(),
            floorMs: base,
            ceilingMs: base + Math.round(2_300 * scale),
        });
    };

    const sniperCycleMs = (stepMs = 30_000, { idleRounds = 0 } = {}) => {
        const base = Math.max(10_000, Number(stepMs) || 30_000);
        if (!active) return base;
        const idle = Math.max(0, Math.floor(Number(idleRounds) || 0));
        if (idle >= SNIPER_IDLE_LONG_FROM) {
            // Mercado parado há muitas rodadas: a espera sobe aos poucos até 3 a 5 min, nunca abaixo do configurado.
            const ramp = Math.min(1, (idle - SNIPER_IDLE_LONG_FROM + 1) / SNIPER_IDLE_LONG_ROUNDS);
            const lo = Math.max(base, base * 2 + (180_000 - base * 2) * ramp);
            const hi = Math.max(lo * 1.15, base * 2.8 + (300_000 - base * 2.8) * ramp);
            return Math.round(lo + safeRand(rand) * (hi - lo));
        }
        if (idle >= 6) {
            if (safeRand(rand) < 0.08) {
                return humanSpread(base, {
                    minFactor: 1,
                    maxFactor: 1.25,
                    floorMs: base,
                    ceilingMs: Math.min(360_000, Math.round(base * 1.45)),
                    rand,
                    tempo: tempo(),
                });
            }
            const cap = Math.min(360_000, Math.max(base * 3, 180_000));
            return humanSpread(base, {
                minFactor: 1.7,
                maxFactor: 2.8,
                floorMs: Math.min(cap, Math.max(10_000, Math.round(base * 1.65))),
                ceilingMs: cap,
                pauseChance: 0.05,
                pauseMaxFactor: 3.0,
                rand,
                tempo: tempo(),
            });
        }
        if (idle >= 3) {
            const cap = Math.min(360_000, Math.max(base * 2.2, 120_000));
            return humanSpread(base, {
                minFactor: 1.35,
                maxFactor: 1.95,
                floorMs: Math.min(cap, Math.max(10_000, Math.round(base * 1.3))),
                ceilingMs: cap,
                pauseChance: 0.06,
                pauseMaxFactor: 2.1,
                rand,
                tempo: tempo(),
            });
        }
        // Com movimento vale o intervalo que a pessoa configurou, nunca menos que ele.
        return humanSpread(base, {
            minFactor: 1,
            maxFactor: 1.3,
            floorMs: base,
            ceilingMs: Math.min(360_000, Math.round(base * 1.85)),
            pauseChance: 0.08,
            pauseMaxFactor: 1.75,
            rand,
            tempo: tempo(),
        });
    };

    const auctionPollMs = (baseMs = 15_000, remainingMs = Infinity) => {
        const base = Math.max(5_000, Number(baseMs) || 15_000);
        if (!active) return base;
        if (Number.isFinite(remainingMs) && remainingMs > 0 && remainingMs <= 60_000) {
            return humanRange(7_500, 13_500, { rand, tempo: tempo(), floorMs: 5_000, ceilingMs: 15_000 });
        }
        // Longe do fim o preço de agora pouco importa: a consulta acompanha o prazo e acelera até o passo normal.
        if (Number.isFinite(remainingMs) && remainingMs / 8 > base) {
            const share = 0.8 + safeRand(rand) * 0.4;
            const wait = (remainingMs / 8) * share;
            return Math.round(remainingMs > 30 * 60_000 ? clamp(wait, 4 * 60_000, 12 * 60_000 * share / 1.2) : wait);
        }
        return humanSpread(base, {
            minFactor: 0.9,
            maxFactor: 1.55,
            floorMs: 12_000,
            pauseChance: 0.08,
            pauseMaxFactor: 1.9,
            rand,
            tempo: tempo(),
        });
    };

    /** Espera antes do lance, nunca menor que 900 ms. `null`: não sobra prazo para ela, e o lance não deve sair. */
    const auctionBidDelay = (remainingMs = Infinity) => {
        if (!active) return 0;
        const floor = 900 + Math.round(safeRand(rand) * 700);
        const cap = Number.isFinite(remainingMs) ? remainingMs - AUCTION_SEND_MARGIN_MS : Infinity;
        if (cap < floor) return null;
        if (remainingMs <= 10_000) return floor;
        return humanRange(1_150, 2_950, { rand, tempo: tempo(), floorMs: floor, ceilingMs: cap });
    };

    const towerChoiceWait = (baseWaitMs = 3_000, { isBoss = false, remainingMs = Infinity } = {}) => {
        const base = Math.max(0, Number(baseWaitMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        const extraLo = isBoss ? 850 : 350;
        const extraHi = isBoss ? 5_200 : 3_600;
        const scale = Math.min(1, base / 3_000);
        let maxAllowed = Infinity;
        if (Number.isFinite(remainingMs) && remainingMs > 0) {
            const safeCap = Math.max(0, remainingMs - 2_500);
            if (safeCap <= base) return Math.round(Math.min(base, Math.max(0, remainingMs - 1_500)));
            maxAllowed = safeCap;
        }
        return humanRange(
            Math.min(base + Math.round(extraLo * scale), maxAllowed),
            Math.min(base + Math.round(extraHi * scale), maxAllowed),
            { rand, tempo: tempo(), floorMs: base, ceilingMs: maxAllowed },
        );
    };

    const topCatchSwapWait = (baseWaitMs = 5_000) => {
        const base = Math.max(0, Number(baseWaitMs) || 0);
        if (base <= 0) return 0;
        if (!active) return base;
        const scale = Math.min(1, base / 5_000);
        return humanRange(base + Math.round(450 * scale), base + Math.round(4_300 * scale), {
            rand,
            tempo: tempo(),
            floorMs: base,
            ceilingMs: base + Math.round(5_800 * scale),
        });
    };

    const autoHuntHesitation = () => (active ? humanRange(450, 2_150, { rand, tempo: tempo() }) : 0);
    const autoHuntSwapDelay = () => (active ? humanRange(2_000, 5_500, { rand, tempo: tempo(), floorMs: 2_000, ceilingMs: 6_800 }) : 0);
    const pvpScreenReadDelay = () => (active ? humanRange(1_200, 3_600, { rand, tempo: tempo(), floorMs: 1_200, ceilingMs: 4_500 }) : 0);
    const routineTeamSwapDelay = () => (active ? humanRange(1_200, 3_800, { rand, tempo: tempo(), floorMs: 1_200, ceilingMs: 4_800 }) : 0);
    const dropFirstReactionDelay = () => (active ? humanRange(1_200, 3_600, { rand, tempo: tempo(), floorMs: 1_100, ceilingMs: 4_500 }) : 0);
    const sniperSummaryReadDelay = () => (active ? humanRange(1_200, 3_500, { rand, tempo: tempo(), floorMs: 1_200, ceilingMs: 4_200 }) : 0);
    const panelQueryGap = () => (active ? humanRange(1_600, 4_200, { rand, tempo: tempo(), floorMs: 1_400, ceilingMs: 5_200 }) : 0);
    const routineDamperDelay = () => (active ? humanRange(2_500, 6_500, { rand, tempo: tempo(), floorMs: 2_500, ceilingMs: 7_500 }) : 0);
    const routineHuntSwapGap = () => (active ? humanRange(90_000, 180_000, { rand, tempo: tempo(), floorMs: 90_000, ceilingMs: 195_000 }) : 0);
    const huntRetryDelay = (baseMs = 1_300) => (active ? humanRange(1_100, 2_350, { rand, tempo: tempo(), floorMs: 900 }) : baseMs);
    const bossBetweenFights = (baseMs = 12_000) => (
        active
            ? humanRange(Math.max(11_000, baseMs), Math.round(baseMs * 1.75), { rand, tempo: tempo(), floorMs: 11_000 })
            : baseMs
    );
    const centerReadyPause = () => (active ? humanRange(1_050, 3_200, { rand, tempo: tempo() }) : 0);
    const gymStepDelay = () => (active ? humanRange(1_500, 4_200, { rand, tempo: tempo() }) : 0);
    const pvpAfterMatch = (baseMs = 20_000) => (
        active
            ? humanSpread(baseMs, {
                minFactor: 1.06,
                maxFactor: 1.65,
                floorMs: baseMs,
                pauseChance: 0.08,
                pauseMaxFactor: 2.5,
                rand,
                tempo: tempo(),
            })
            : baseMs
    );

    const startupStagger = (kind) => {
        if (!active) return 0;
        const win = STARTUP_WINDOWS[kind] || [1_200, 3_600];
        return humanRange(win[0], win[1], { rand, tempo: tempo() });
    };

    const windowOffsets = new Map();
    const dailyWindowOffset = (kind, windowKey = 'default') => {
        if (!active) return 0;
        const k = `${String(kind || 'other')}:${String(windowKey ?? 'default')}`;
        if (windowOffsets.has(k)) return windowOffsets.get(k);
        if (windowOffsets.size >= 64) {
            const oldest = windowOffsets.keys().next().value;
            if (oldest !== undefined) windowOffsets.delete(oldest);
        }
        const [lo, hi] = DAILY_WINDOW_OFFSETS[kind] || [20_000, 160_000];
        const wanted = humanRange(lo, hi, { rand, tempo: tempo(), floorMs: lo, ceilingMs: hi });
        const [gapLo, gapHi] = WINDOW_ACCOUNT_GAP_MS;
        const offset = windowRegistry
            ? windowRegistry.reserve(k, windowOwner, wanted, { minMs: lo, maxMs: hi, gapMs: gapLo + safeRand(rand) * (gapHi - gapLo) })
            : wanted;
        windowOffsets.set(k, offset);
        return offset;
    };

    const accountBootOffset = (index = 0) => {
        const idx = Math.max(0, Math.floor(Number(index) || 0));
        if (!active || idx === 0) return 0;
        let total = 0;
        for (let i = 0; i < idx; i += 1) {
            total += humanRange(2_400, 5_800, { rand });
        }
        return total;
    };

    const interval = (baseMs, opts = {}) => spread(baseMs, opts);

    return {
        enabled: active,
        rand,
        tempo,
        tempoAnchor,
        setAccountKey,
        breathRemainingMs,
        isTakingBreath,
        range,
        spread,
        cooldown,
        captureReaction,
        captureDrainGap,
        mysticReaction,
        preyPickReadDelay,
        raidTeamPickDelay,
        firstSpacedReaction,
        spacedGap,
        marketQueryGap,
        marketBuyWait,
        marketCancelGap,
        sniperCycleMs,
        auctionPollMs,
        auctionBidDelay,
        towerChoiceWait,
        topCatchSwapWait,
        autoHuntHesitation,
        autoHuntSwapDelay,
        pvpScreenReadDelay,
        routineTeamSwapDelay,
        dropFirstReactionDelay,
        sniperSummaryReadDelay,
        panelQueryGap,
        routineDamperDelay,
        routineHuntSwapGap,
        huntRetryDelay,
        bossBetweenFights,
        centerReadyPause,
        gymStepDelay,
        pvpAfterMatch,
        startupStagger,
        dailyWindowOffset,
        accountBootOffset,
        interval,
    };
}
