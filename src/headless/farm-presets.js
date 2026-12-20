// SPDX-License-Identifier: AGPL-3.0-only
(() => {
    const common = {
        economyMode: 'auto', economyPingOnly: false,
        ensureNativeAutoHeal: true, revivePotionCombo: true, potionOptimize: true,
        restockEnabled: true, restockSmallPotion: true, restockRevive: true,
        minBalls: null, minPotions: null, minRevives: null,
        restockPotionId: 0, preferredPotionIds: Object.freeze([]), standbyOn4001: true,
        huntGuideSource: 'hub', huntGuideMetric: 'xp', huntGuideMode: 'auto', farmObjective: 'off',
        caidosEnabled: true, preferredBall: 'auto', ballEconomy: true,
        dropRouteMode: 'sugerir', autoOferendaOnFull: false, autoSacrificeRedeem: false,
        autoSafariSmart: false, autoMisticoEnter: false, autoOptimizeGear: false,
    };

    const formatIntBR = (value) => {
        const num = Number(value);
        if (!Number.isFinite(num)) return '0';
        try {
            return num.toLocaleString('pt-BR');
        } catch {
            const rounded = Math.round(num);
            const sign = rounded < 0 ? '-' : '';
            return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        }
    };

    const preset = (label, config) => Object.freeze({ label, config: Object.freeze({ ...common, ...config }) });

    globalThis.nexoFarmPresets = Object.freeze({
        beginner: preset('Primeiros passos', {
            preferredBall: 'poke', ballMaxGoldPerThrow: 5, minGoldReserve: 250,
            targetBalls: 40, targetPotions: 12, targetRevives: 4,
            sniperEnabled: false, sniperMinGoldReserve: 0, pvpQueue: false,
        }),
        topcatch: preset('Top Catch', {
            farmObjective: 'topcatch', farmObjectiveFocus: 'fast',
            ballMaxGoldPerThrow: 50, minGoldReserve: 15_000,
            targetBalls: 100, targetPotions: 24, targetRevives: 10,
        }),
        outland: preset('Farm de Ouro', {
            huntGuideMetric: 'ouro', caidosEnabled: false, targetBalls: 0, ballMaxGoldPerThrow: 0,
            minGoldReserve: 25_000, targetPotions: 32, targetRevives: 12,
        }),
        shiny: preset('Caça Shiny', {
            huntGuideMetric: 'shiny', preferredBall: 'ultra', ballEconomy: false,
            ballMaxGoldPerThrow: 130, minGoldReserve: 50_000,
            targetBalls: 150, targetPotions: 40, targetRevives: 15,
        }),
        afk: preset('Madrugada AFK', {
            huntGuideMode: 'off', ballMaxGoldPerThrow: 20, minGoldReserve: 250_000,
            targetBalls: 120, targetPotions: 80, targetRevives: 40,
        }),
    });

    globalThis.nexoFarmPresetPreview = (config) => {
        if (!config || typeof config !== 'object') return [];
        const lines = [];
        const metricLabels = { xp: 'XP', ouro: 'Ouro por hora', shiny: 'Shiny por hora' };
        const objective = config.farmObjective === 'topcatch' ? 'Top Catch'
            : (Object.hasOwn(metricLabels, config.huntGuideMetric) ? metricLabels[config.huntGuideMetric] : undefined);
        if (objective) lines.push(`Foco do farm · ${objective}`);
        if (config.huntGuideMode === 'off') lines.push('Trocas automáticas de hunt pausadas.');
        if (config.caidosEnabled === false) lines.push('Captura automática do Hub pausada.');
        else if (Number.isFinite(Number(config.ballMaxGoldPerThrow)) && Number(config.ballMaxGoldPerThrow) > 0) {
            lines.push(`Limite por bola · ${config.ballMaxGoldPerThrow} gold`);
        }
        if (config.minGoldReserve != null && config.minGoldReserve !== '' && Number.isFinite(Number(config.minGoldReserve))) {
            lines.push(`Reserva para reposição · ${formatIntBR(config.minGoldReserve)} gold`);
        }
        if (config.restockEnabled === true) lines.push('Reposição automática ligada.');
        if (config.ensureNativeAutoHeal === true) lines.push('Cura e Revive automáticos ligados.');
        if (config.dropRouteMode === 'sugerir') lines.push('Destino dos drops em modo de sugestões.');
        if (config.autoSafariSmart === false && config.autoMisticoEnter === false) lines.push('Entrada automática no Safari e no Místico pausada.');
        return lines;
    };
})();
