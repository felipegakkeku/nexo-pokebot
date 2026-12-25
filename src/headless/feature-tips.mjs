// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Dicas de recursos desligados que ajudariam a conta agora. Só lê o que já está na memória e nunca liga nada.
// Dado ausente não vira dica. Textos fixos (sem números) para a tradução e para o snapshot não mudar à toa.
import { DEFAULT_ITEM_PRICES, POTION_HEAL, ITEM_IDS, computeIncubatorStatus, getSeasonalDayKey } from './protocol-engine.mjs';
import { XP_SHARE_HELD_ID, evaluateGearOptimization, evaluateOwnListingsExtension } from './trainer-sniper.mjs';
import { checkListingRenewal } from './spend-ledger.mjs';
import { TORRE_TOKEN_ID, suggestSafeTowerTarget, towerTokenReserve } from './tower-engine.mjs';

export const FEATURE_TIPS_MAX = 5;
export const FEATURE_TIPS_TTL_MS = 60_000;

const SHINY_EGG_FRAGMENT_ID = 70017;
const SHINY_EGG_FRAGMENTS = 10;
const MIN_SESSION_HOURS = 1 / 6; // ritmo medido em menos de 10 min engana
const POTION_IDS = [...Object.keys(POTION_HEAL).map(Number), ITEM_IDS.GOLDEN_POTION].filter((id) => id in DEFAULT_ITEM_PRICES);
const BALL_SLOTS = [1, 2, 3, 4, 5];

// null = o jogo ainda não mandou a mochila; 0 só quando ela existe e o item não.
const countOf = (bag, ids) => {
    if (!bag || typeof bag !== 'object') return null;
    return ids.reduce((sum, id) => sum + Math.max(0, Number(bag[id]) || 0), 0);
};

// Acaba em menos de 1 hora no ritmo medido nesta sessão.
const runsOutSoon = (stock, used, hours, minUsed) => stock != null
    && hours >= MIN_SESSION_HOURS && used >= minUsed && stock < used / hours;

// Da mais útil para a menos útil: a lista final corta em FEATURE_TIPS_MAX.
const TIPS = [
    {
        id: 'potion-restock', target: 'cRestock', cost: 'gold',
        title: 'As poções estão acabando',
        text: 'No ritmo desta sessão elas não duram mais uma hora. A reposição automática compra antes de faltar.',
        when: ({ config, state, stats, hours }) => canRestock(config, state)
            && config.restockSmallPotion !== false && Number(config.targetPotions) > 0
            && runsOutSoon(countOf(state.items, POTION_IDS), Number(stats?.heals) || 0, hours, 5),
    },
    {
        id: 'raid-team', target: 'cAutoRaidTeam', cost: '',
        title: 'Falta enviar a equipe da Raid',
        text: 'A conta está inscrita e o prazo está aberto. O bot pode montar e enviar a melhor equipe por você.',
        when: ({ config, raid, now }) => config.autoRaidTeam === false
            && raid?.eu?.inscrito === true && Array.isArray(raid.eu.equipeIds) && raid.eu.equipeIds.length === 0
            && now >= Number(raid.edicao?.inscricoesDe) && now < Number(raid.edicao?.equipeAte),
    },
    {
        id: 'ball-restock', target: 'cRestock', cost: 'gold',
        title: 'As Pokébolas estão acabando',
        text: 'No ritmo desta sessão elas não duram mais uma hora. A reposição automática compra antes de faltar.',
        when: ({ config, state, stats, hours }) => canRestock(config, state) && Number(config.targetBalls) > 0
            && runsOutSoon(countOf(state.balls, BALL_SLOTS), Number(stats?.ballsThrown) || 0, hours, 20),
    },
    {
        id: 'listings-renew', target: 'cAutoExtendListings', cost: 'gold',
        title: 'Tem anúncio perto de vencer',
        text: 'Ele sai do mercado em menos de 6 horas. A renovação automática paga a diária e respeita o seu limite.',
        when: ({ config, state, listings, listingFees, listingsAt, dailyFee, now }) => {
            if (config.autoExtendListings !== false || !Array.isArray(listings) || !Number.isFinite(dailyFee)) return false;
            if (!(spareGold(config, state) >= dailyFee)) return false;
            const byId = new Map(listings.map((l) => [String(l?.id), l]));
            return evaluateOwnListingsExtension(listings, now, { autoExtend: true }).some(({ id }) => {
                const listing = byId.get(String(id));
                const expiry = listing.expiraEm ?? listing.terminaEm ?? listing.fimEm ?? listing.vencimento ?? null;
                return Boolean(checkListingRenewal({
                    listing, expiry, previous: listingFees?.get?.(String(id)), fee: dailyFee,
                    maxPct: config.autoExtendMaxFeePct, now, listAt: listingsAt,
                }).next);
            });
        },
    },
    {
        id: 'tower-daily', target: 'cAutoTowerEnabled', cost: '',
        title: 'A Torre Eterna de hoje está livre',
        text: 'Você tem Boss Tokens para subir. O bot pode fazer a subida diária e gasta esses tokens na entrada.',
        when: ({ config, state, tower, raid, now }) => {
            if (config.autoTowerEnabled !== false || !tower?.ligada || tower.ativa || tower.usadaHoje !== false) return false;
            const tokens = countOf(state.items, [TORRE_TOKEN_ID]);
            if (tokens == null || !state.pokemons?.some((p) => p?.slot != null)) return false;
            return suggestSafeTowerTarget(state, tokens - towerTokenReserve(config, raid, now)) != null;
        },
    },
    {
        id: 'live-login-twitch', target: 'btnLoginTwitch', cost: '',
        title: 'Tem live na Twitch agora',
        text: 'Conecte a Twitch para o bot juntar pontos e pegar os buffs das lives enquanto você farma.',
        when: ({ config, lives }) => config.liveWatchTwitch !== false && liveWithoutLogin(lives, 'twitch', 'hasTwitchToken'),
    },
    {
        id: 'live-login-kick', target: 'btnLoginKick', cost: '',
        title: 'Tem live na Kick agora',
        text: 'Conecte a Kick para o bot juntar pontos e pegar os buffs das lives enquanto você farma.',
        when: ({ config, lives }) => config.liveWatchKick !== false && liveWithoutLogin(lives, 'kick', 'hasKickToken'),
    },
    {
        id: 'live-enable', target: 'cLives', cost: '',
        title: 'As recompensas de live estão desligadas',
        text: 'Sua conta de live já está conectada. Ligue a coleta para ganhar os buffs de XP, captura e Shiny.',
        when: ({ lives }) => lives?.enabled === false && (lives.hasTwitchToken === true || lives.hasKickToken === true),
    },
    {
        id: 'best-gear', target: 'cAutoOptimizeGear', cost: '',
        title: 'Dá para usar equipamento melhor',
        text: 'A conta tem uma Bicicleta melhor guardada ou uma Casa fora de uso. O bot pode equipar e ocupar as vagas.',
        when: ({ config, state, now }) => config.autoOptimizeGear === false
            && evaluateGearOptimization(state, now, {}, { autoOptimizeGear: true }).length > 0,
    },
    {
        id: 'incubator', target: 'cIncubator', cost: '',
        title: 'Tem ovo parado na mochila',
        text: 'A chocadeira está com vaga livre. O bot pode colocar os ovos para chocar sozinho.',
        when: ({ config, state, now }) => {
            if (config.incubatorEnabled !== false || !state.chocadeira || !state.items) return false;
            const status = computeIncubatorStatus(state, now);
            return status.freeSlots > 0 && status.eggsInBag.total > 0;
        },
    },
    {
        id: 'shiny-egg-craft', target: 'cAutoCraftShinyEgg', cost: '',
        title: 'Dá para fabricar um Ovo Shiny',
        text: 'Você já juntou os 10 fragmentos. O bot pode fabricar o ovo sempre que houver o bastante.',
        when: ({ config, state }) => config.autoCraftShinyEgg === false
            && countOf(state.items, [SHINY_EGG_FRAGMENT_ID]) >= SHINY_EGG_FRAGMENTS,
    },
    {
        id: 'prey-daily', target: 'cPrey', cost: '',
        title: 'O Prey de hoje não foi usado',
        text: 'A rolagem diária ainda está disponível. O bot pode rolar e escolher o Pokémon por você.',
        when: ({ config, state, now }) => {
            const prey = state.automation?.prey;
            if (config.preyEnabled !== false || !prey || typeof prey.dia !== 'string') return false;
            return prey.dia !== getSeasonalDayKey(now) || (Array.isArray(prey.cartelas) && prey.cartelas[0] == null);
        },
    },
    {
        id: 'exp-share', target: 'cTrainerEnabled', cost: '',
        title: 'Tem Exp. Share parada na mochila',
        text: 'O treinador automático equipa ela em quem você escolher para treinar e troca quando chega ao nível.',
        when: ({ config, state }) => config.trainerEnabled === false && config.trainerUseExpShare !== false
            && countOf(state.items, [XP_SHARE_HELD_ID]) > 0 && state.pokemons?.length > 1,
    },
    {
        id: 'outland-tier', target: 'cAutoOutlandTier', cost: '',
        title: 'Seu nível já libera uma Outland maior',
        text: 'Níveis maiores rendem mais e têm inimigos mais fortes. O bot pode subir assim que a conta alcançar.',
        when: ({ config, outland }) => config.autoOutlandTier === false
            && Number(outland?.current) > 0 && Number(outland?.suggested) > Number(outland.current),
    },
];

function spareGold(config, state) {
    if (state.gold == null) return NaN;
    return Number(state.gold) - Math.max(0, Number(config.minGoldReserve) || 0, Number(config.sniperMinGoldReserve) || 0);
}

function canRestock(config, state) {
    return config.restockEnabled === false && spareGold(config, state) > 0;
}

function liveWithoutLogin(lives, platform, tokenKey) {
    return lives?.enabled === true && lives[tokenKey] === false
        && Array.isArray(lives.channels) && lives.channels.some((c) => c?.platform === platform && c.liveKnown && c.live);
}

/**
 * Lista os recursos desligados que ajudariam a conta no estado atual.
 * @param {object} [ctx] Dados em memória: now, online, config, state, stats, hours, listings, listingFees,
 * listingsAt, dailyFee, lives, raid, tower e outland ({ current, suggested }).
 * @returns {Array<{ id: string, title: string, text: string, target: string, cost: string }>} Até 5 dicas, da mais útil para a menos útil.
 */
export function buildFeatureTips(ctx = {}) {
    // Somente Ping já tem aviso próprio e desliga as automações: dica ali não teria efeito.
    if (!ctx.online || !ctx.config || !ctx.state || ctx.config.economyPingOnly) return [];
    const out = [];
    const targets = new Set();
    for (const { when, ...tip } of TIPS) {
        if (out.length >= FEATURE_TIPS_MAX) break;
        if (targets.has(tip.target)) continue; // uma dica por controle (poção e bola usam o mesmo)
        let useful = false;
        try { useful = when(ctx) === true; } catch { /* dado em formato inesperado: sem esta dica, e a tela segue */ }
        if (!useful) continue;
        targets.add(tip.target);
        out.push(tip);
    }
    return out;
}
