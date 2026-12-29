import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
    PASSIVAS_DESDE_MS,
    BST_MAX_PASSIVA,
    PVP_PASSIVAS,
    ehOuTemMega,
    passivaParaEspecie,
    recebeDoAliado,
    ARENA_NIVEL_CHEIO,
    ARENA_EXPO_GINASIO,
    ARENA_EXPO_GUERRA,
    effectiveArenaLevel,
    guildWarScore,
    REFINO_CUSTO_BASE,
    REFINO_TETO_TECNICO,
    STATS_REFINAVEIS,
    custoDoRefino,
    custoTotalDoRefino,
    sugerirProximoRefino,
    motivosEspecial,
    isProtectedSpecial,
    taxaOrbDaVenda,
    liquidoVenda,
    PITY_SHINY_BOLAS,
    PITY_SHINY_HORA_MS,
    resumoPityShiny,
    BESTIARIO_DEGRAUS,
    bestiaryProgress,
    REGIOES_BOSS,
    PREMIOS_DA_TRINCA,
    ROTACAO_BOSS_DIA_ZERO,
    premioDoBossNoInstante,
    chancesBossPorPar,
    SAFARI_BONUS_A_CADA,
    SAFARI_BONUS_MS,
    MULT_SHINY_TUDO_NO_SAFARI,
    duracaoDoSafariMs,
    optimalSafariTickets,
    RAID_SCHEDULE,
    SHOWDOWN_SCHEDULE,
    getUpcomingEvents,
    BICICLETA_VELOCIDADE,
    CASA_XP_SHARE,
    MAX_CASAS_EM_USO,
    findBestBikeUpgrade,
    findCraftableSets,
    TETO_COLECAO,
    TETO_DEPOT,
    EVOLUCOES_RAMIFICADAS,
    raidBossFor,
    selectBestRaidTeam,
    computeCapStatus,
    BLACK_FRIDAY,
    isBlackFridayActive,
} from '../src/headless/pvp-meta.mjs';
import { ESPECIES_DA_PASSIVA, RAID_BOSSES, TYPE_CHART } from '../src/headless/game-data.mjs';

test('passivas PvP: 18 tipos reais v1.492.0 e filtro por BST <= 500', () => {
    assert.equal(PASSIVAS_DESDE_MS, Date.UTC(2026, 10, 29, 3, 0, 0));
    assert.equal(BST_MAX_PASSIVA, 500);
    assert.equal(PVP_PASSIVAS.length, 18);
    const tipos = new Set(PVP_PASSIVAS.map((p) => p.tipo));
    assert.equal(tipos.size, 18);
    for (const p of PVP_PASSIVAS) {
        assert.ok(p.id && p.nome && p.tipo && p.gatilho && p.resumo && p.icone);
    }

    const expectedByType = {
        NORMAL: { nome: 'Recover', gatilho: 'cura' },
        FIRE: { nome: 'Burn', gatilho: 'ciclo' },
        WATER: { nome: 'Rain Dance', gatilho: 'inicio' },
        GRASS: { nome: 'Leech Seed', gatilho: 'ciclo' },
        ELECTRIC: { nome: 'Paralyze', gatilho: 'ciclo' },
        ICE: { nome: 'Freeze', gatilho: 'ciclo' },
        FIGHTING: { nome: 'Rock Smash', gatilho: 'ciclo' },
        POISON: { nome: 'Poison', gatilho: 'ciclo' },
        GROUND: { nome: 'Dig', gatilho: 'ciclo' },
        FLYING: { nome: 'Whirlwind', gatilho: 'ciclo' },
        PSYCHIC: { nome: 'Confusion', gatilho: 'ciclo' },
        BUG: { nome: 'Swarm', gatilho: 'inicio' },
        ROCK: { nome: 'Rocky Helmet', gatilho: 'inicio' },
        GHOST: { nome: 'Fear', gatilho: 'ciclo' },
        DRAGON: { nome: 'Intimidate', gatilho: 'inicio' },
        DARK: { nome: 'Assurance', gatilho: 'ciclo' },
        STEEL: { nome: 'Iron Defense', gatilho: 'inicio' },
        FAIRY: { nome: 'Charm', gatilho: 'ciclo' },
    };
    for (const [tipo, exp] of Object.entries(expectedByType)) {
        const found = PVP_PASSIVAS.find((p) => p.tipo === tipo);
        assert.equal(found?.nome, exp.nome);
        assert.equal(found?.gatilho, exp.gatilho);
    }

    const raticate = { pokeId: 20, type1: 'NORMAL', baseHp: 55, baseAtk: 81, baseDef: 60, baseSpAtk: 50, baseSpDef: 70, baseSpeed: 97 };
    const charizard = { pokeId: 6, type1: 'FIRE', type2: 'FLYING', baseHp: 78, baseAtk: 84, baseDef: 78, baseSpAtk: 109, baseSpDef: 85, baseSpeed: 100 };
    const kadabra = { pokeId: 64, type1: 'PSYCHIC', baseHp: 40, baseAtk: 35, baseDef: 30, baseSpAtk: 120, baseSpDef: 70, baseSpeed: 105 };
    const alakazam = { pokeId: 65, type1: 'PSYCHIC', baseHp: 55, baseAtk: 50, baseDef: 45, baseSpAtk: 135, baseSpDef: 95, baseSpeed: 120 };
    const lopunny = { pokeId: 428, name: 'Lopunny', type1: 'NORMAL', baseHp: 65, baseAtk: 76, baseDef: 84, baseSpAtk: 54, baseSpDef: 96, baseSpeed: 105 };
    const megaBeedrill = { pokeId: 3015, name: 'Mega Beedrill', type1: 'BUG', type2: 'POISON', bst: 495 };
    const alolanRaichu = { pokeId: 4026, name: 'Alolan Raichu', type1: 'ELECTRIC', type2: 'PSYCHIC', bst: 485 };
    assert.equal(passivaParaEspecie(raticate)?.nome, 'Recover');
    assert.equal(passivaParaEspecie(charizard), null);
    assert.equal(passivaParaEspecie(lopunny), null);
    assert.equal(ehOuTemMega(alakazam), true);
    assert.equal(ehOuTemMega(kadabra), false);
    assert.equal(ehOuTemMega(megaBeedrill), true);
    assert.equal(ehOuTemMega(alolanRaichu), false);
    assert.equal(recebeDoAliado(kadabra), true);
    assert.equal(recebeDoAliado(alakazam), false);
    assert.equal(recebeDoAliado(megaBeedrill), false);
    assert.equal(recebeDoAliado(alolanRaichu), true);
    const dragonPassiva = passivaParaEspecie({ pokeId: 621 });
    assert.equal(dragonPassiva?.nome, 'Intimidate');
    assert.equal(dragonPassiva?.reducaoDanoInimigoPct, 10);
    // Lista fixa por espécie: nem tipo nem BST decidem
    assert.equal(passivaParaEspecie({ pokeId: 147, type1: 'DRAGON', bst: 300 }), null);
    assert.equal(passivaParaEspecie({ pokeId: 25, type1: 'ELECTRIC', bst: 320 }), null);
    assert.equal(passivaParaEspecie({ pokeId: 1, type1: 'GRASS', bst: 318 }), null);
    assert.equal(passivaParaEspecie({ pokeId: 83, type1: 'NORMAL', type2: 'FLYING' })?.nome, 'Whirlwind');
    assert.equal(passivaParaEspecie({ speciesId: 521 })?.nome, 'Whirlwind');
    assert.equal(passivaParaEspecie({ pokeId: 13277 })?.nome, 'Whirlwind');
    const ids = Object.values(ESPECIES_DA_PASSIVA).flat();
    assert.equal(ids.length, 304);
    assert.equal(new Set(ids).size, 304);
});

test('arena e guerra de guilda: escalonamento de nivel e pontuacao', () => {
    assert.equal(ARENA_NIVEL_CHEIO, 150);
    assert.equal(ARENA_EXPO_GINASIO, 0.45);
    assert.equal(ARENA_EXPO_GUERRA, 0.20);
    assert.equal(effectiveArenaLevel(100, 'ginasio'), 100);
    assert.equal(effectiveArenaLevel(150, 'guerra'), 150);
    assert.equal(effectiveArenaLevel(600, 'ginasio'), Math.round(150 * 4 ** 0.45));
    assert.equal(effectiveArenaLevel(600, 'guerra'), Math.round(150 * 4 ** 0.20));

    assert.equal(guildWarScore(1, 1, 3), 100);
    assert.equal(guildWarScore(4, 1, 0), 30);
    assert.equal(guildWarScore(4, 4, 2), 50);
});

test('refino de stats: formulas cubicas e sugestao do stat mais barato', () => {
    assert.equal(REFINO_CUSTO_BASE, 500);
    assert.equal(REFINO_TETO_TECNICO, 9999);
    assert.deepEqual(STATS_REFINAVEIS, ['hp', 'atk', 'def', 'spAtk', 'spDef']);

    assert.equal(custoDoRefino(0), 500);
    assert.equal(custoDoRefino(1), 3500);
    assert.equal(custoDoRefino(2), 9500);
    assert.equal(custoTotalDoRefino(0), 0);
    assert.equal(custoTotalDoRefino(1), 500);
    assert.equal(custoTotalDoRefino(2), 4000);
    assert.equal(custoTotalDoRefino(3), 13500);

    const sug = sugerirProximoRefino({ hp: 2, atk: 1, def: 1, spAtk: 0, spDef: 3 });
    assert.deepEqual(sug, { stat: 'spAtk', currentLevel: 0, nextLevel: 1, cost: 500 });

    const maxAll = Object.fromEntries(STATS_REFINAVEIS.map((k) => [k, REFINO_TETO_TECNICO]));
    assert.equal(sugerirProximoRefino(maxAll), null);
});

test('protecao de especiais identifica todos os 8 motivos', () => {
    assert.equal(isProtectedSpecial({ id: 1, speciesId: 10, level: 50, potencia: 3 }), false);
    assert.deepEqual(motivosEspecial({ id: 2, speciesId: 150, level: 50 }), ['lendario']);
    assert.deepEqual(motivosEspecial({ id: 3, speciesId: 3006, level: 50 }), ['mega']);
    assert.deepEqual(motivosEspecial({ id: 4, speciesId: 10, level: 101 }), ['nivel > 100']);
    assert.deepEqual(motivosEspecial({ id: 5, speciesId: 10, level: 20, potencia: 5 }), ['p5']);
    assert.deepEqual(motivosEspecial({ id: 6, speciesId: 10, level: 20, tmElemental: 'FIRE' }), ['zmove']);
    assert.deepEqual(motivosEspecial({ id: 7, speciesId: 10, level: 20, tmAoe: true }), ['aoe']);
    assert.deepEqual(motivosEspecial({ id: 8, speciesId: 10, level: 20, refino: { atk: 1 } }), ['refino']);
    assert.deepEqual(
        motivosEspecial({ id: 9, speciesId: 25, shiny: true, level: 120, potencia: 5 }),
        ['shiny', 'nivel > 100', 'p5']
    );
    assert.equal(isProtectedSpecial({ shiny: true }), true);
});

test('taxas de mercado em orbs e gold', () => {
    assert.equal(taxaOrbDaVenda(100, 'item'), 15);
    assert.equal(taxaOrbDaVenda(500, 'pokemon'), 65);
    assert.equal(taxaOrbDaVenda(1000, 'pokemon'), 115);
    assert.equal(taxaOrbDaVenda(10000, 'pokemon'), 890);

    assert.equal(liquidoVenda(1000, 'orb', 'pokemon'), 885);
    assert.equal(liquidoVenda(100, 'orb', 'item'), 85);
    assert.equal(liquidoVenda(1000, 'gold', 'pokemon'), 850);
});

test('pity shiny acompanha contagem de bolas e janela de 1 hora', () => {
    assert.equal(PITY_SHINY_BOLAS, 50);
    assert.equal(PITY_SHINY_HORA_MS, 3_600_000);

    const t0 = 1_000_000;
    const ativo = resumoPityShiny({ bolas: 25, inicio: t0 }, t0 + 600_000);
    assert.equal(ativo.ativo, true);
    assert.equal(ativo.restamBolas, 25);
    assert.equal(ativo.pct, 50);
    assert.equal(ativo.garantido, false);
    assert.equal(ativo.restanteMs, 3_000_000);

    const cheio = resumoPityShiny({ bolas: 50, expiraEm: t0 + 1000 }, t0);
    assert.equal(cheio.garantido, true);
    assert.equal(cheio.pct, 100);

    const expirado = resumoPityShiny({ bolas: 40, inicio: t0 }, t0 + PITY_SHINY_HORA_MS);
    assert.equal(expirado.ativo, false);
    assert.equal(expirado.bolas, 0);
});

test('bestiario calcula degraus oficiais v1.492.0 e ETA', () => {
    assert.deepEqual(BESTIARIO_DEGRAUS, [
        { abates: 25000, bp: 5 },
        { abates: 50000, bp: 15 },
        { abates: 100000, bp: 50 },
    ]);

    const p0 = bestiaryProgress(10000, 100);
    assert.equal(p0.tier, 0);
    assert.equal(p0.bp, 0);
    assert.equal(p0.killsRemaining, 15000);
    assert.equal(p0.etaMin, 150);

    const p1 = bestiaryProgress(25000, 50);
    assert.equal(p1.tier, 1);
    assert.equal(p1.bp, 5);
    assert.equal(p1.next.abates, 50000);

    const p3 = bestiaryProgress(120000, 50);
    assert.equal(p3.tier, 3);
    assert.equal(p3.bp, 50);
    assert.equal(p3.next, null);
    assert.equal(p3.pct, 100);
});

test('rotacao de bosses vira as 18h BRT e chances por par escalam', () => {
    assert.equal(REGIOES_BOSS.length, 9);
    assert.deepEqual(PREMIOS_DA_TRINCA, ['tm', 'mega', 'tickets']);
    assert.equal(ROTACAO_BOSS_DIA_ZERO, '2026-11-17');

    const dia0 = Date.UTC(2026, 10, 17, 12, 0, 0);
    const viradaDia1 = Date.UTC(2026, 10, 17, 21, 0, 0);
    assert.equal(premioDoBossNoInstante(0, dia0), 'tm');
    assert.equal(premioDoBossNoInstante(1, dia0), 'mega');
    assert.equal(premioDoBossNoInstante(2, dia0), 'tickets');
    assert.equal(premioDoBossNoInstante(0, viradaDia1), 'tickets');
    assert.equal(premioDoBossNoInstante(1, viradaDia1), 'tm');
    assert.equal(premioDoBossNoInstante(2, viradaDia1), 'mega');

    const c1 = chancesBossPorPar(1);
    const c4 = chancesBossPorPar(4);
    assert.ok(c4.tm > c1.tm && c4.mega > c1.mega && c4.tickets > c1.tickets);
});

test('safari e agenda de Raid e Showdown', () => {
    assert.equal(SAFARI_BONUS_A_CADA, 6);
    assert.equal(SAFARI_BONUS_MS, 1_800_000);
    assert.ok(Math.abs(MULT_SHINY_TUDO_NO_SAFARI - 2 * 1.15 ** 3) < 1e-12);

    assert.equal(duracaoDoSafariMs(5), 5 * 1_800_000);
    assert.equal(duracaoDoSafariMs(6), 7 * 1_800_000);
    assert.equal(duracaoDoSafariMs(12), 14 * 1_800_000);

    const opt = optimalSafariTickets(14);
    assert.equal(opt.ticketsToUse, 12);
    assert.equal(opt.bonusTickets, 2);
    assert.equal(opt.remainder, 2);

    assert.ok(RAID_SCHEDULE.hoursBrt.length > 0);
    assert.ok(SHOWDOWN_SCHEDULE.hoursBrt.length > 0);
    const evs = getUpcomingEvents(Date.UTC(2026, 10, 27, 12, 0, 0));
    assert.ok(evs.length >= 2);
    for (let i = 1; i < evs.length; i++) {
        assert.ok(evs[i].startsAt >= evs[i - 1].startsAt);
    }
});

test('Raid e Showdown sao semanais (segunda 16h e quarta 20h BRT), nao diarios', () => {
    // domingo 29/11/2026 09:00 BRT
    const sunday = getUpcomingEvents(Date.UTC(2026, 10, 29, 12, 0, 0));
    const raid = sunday.find((e) => e.type === 'raid');
    const showdown = sunday.find((e) => e.type === 'showdown');
    assert.equal(raid.startsAt, Date.UTC(2026, 10, 30, 19, 0, 0)); // segunda 30/11 16h BRT
    assert.equal(showdown.startsAt, Date.UTC(2026, 11, 2, 23, 0, 0)); // quarta 02/12 20h BRT
    assert.equal(raid.hourBrt, 16);
    assert.equal(showdown.hourBrt, 20);
    assert.equal(sunday.filter((e) => e.type === 'raid').length, 1);

    // terça depois da Raid: a próxima é só na segunda seguinte
    const tuesday = getUpcomingEvents(Date.UTC(2026, 11, 1, 15, 0, 0));
    assert.equal(tuesday.find((e) => e.type === 'raid').startsAt, Date.UTC(2026, 11, 7, 19, 0, 0));
    assert.equal(tuesday.find((e) => e.type === 'showdown').startsAt, Date.UTC(2026, 11, 2, 23, 0, 0));

    // durante a janela de 30 min o evento aparece como ativo
    const during = getUpcomingEvents(Date.UTC(2026, 10, 30, 19, 10, 0));
    assert.equal(during.find((e) => e.type === 'raid').active, true);
});

test('bicicletas, casas, craft, teto de depot/colecao e Black Friday', () => {
    assert.equal(MAX_CASAS_EM_USO, 5);
    assert.ok(BICICLETA_VELOCIDADE.lendaria > BICICLETA_VELOCIDADE.mitica);
    assert.ok(BICICLETA_VELOCIDADE.mitica > BICICLETA_VELOCIDADE.comum);
    assert.ok(CASA_XP_SHARE.lendaria.slots > CASA_XP_SHARE.comum.slots);
    assert.ok(CASA_XP_SHARE.mitica.xpPct > CASA_XP_SHARE.comum.xpPct);

    const bikes = [
        { id: 1, raridade: 'comum' },
        { id: 2, raridade: 'lendaria' },
        { id: 3, raridade: 'mitica', anunciada: true },
    ];
    const up = findBestBikeUpgrade(bikes, 1);
    assert.equal(up?.upgrade.id, 2);
    assert.equal(findBestBikeUpgrade(bikes, 2), null);

    const craft = findCraftableSets({ 70011: 12, 70012: 4, 70013: 5, 70017: 25 }, 5);
    assert.equal(craft.find((c) => c.id === 70011)?.sets, 2);
    assert.equal(craft.find((c) => c.id === 70012), undefined);
    assert.equal(craft.find((c) => c.id === 70013)?.sets, 1);
    assert.equal(craft.find((c) => c.id === 70017)?.sets, 2);

    assert.equal(TETO_COLECAO, 5000);
    assert.equal(TETO_DEPOT, 5000);
    const guardar = (n, base, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: base + i, ...extra }));
    const colSet = new Set(Array.from({ length: 4750 }, (_, i) => 10000 + i));
    const cap = computeCapStatus([...guardar(4500, 1), ...guardar(4750, 10000)], colSet);
    assert.equal(cap.depot.count, 4500);
    assert.equal(cap.depot.cap, 5000);
    assert.equal(cap.depot.level, 'warn');
    assert.equal(cap.colecao.level, 'danger');
    assert.equal(cap.anyDanger, true);
    assert.equal(computeCapStatus(guardar(4499, 1)).depot.level, 'ok');
    assert.equal(computeCapStatus(guardar(4750, 1)).depot.level, 'danger');
    assert.equal(computeCapStatus(guardar(5000, 1)).depot.full, true);

    // Quem está na equipe não ocupa vaga; anunciados e lances vencendo no Leilão ocupam
    const lista = [{ id: 1, slot: 0 }, { id: 2, slot: 1 }, { id: 3 }, { id: 4 }];
    const semTeto = computeCapStatus(lista, [2, 4]);
    assert.deepEqual([semTeto.depot.count, semTeto.colecao.count], [1, 1]);
    const comTeto = computeCapStatus(lista, [2, 4], {
        maxDepot: 6000, maxColecao: 5000, anunciadosDepot: 3, anunciadosColecao: 2, leilaoColecao: 1,
    });
    assert.deepEqual([comTeto.depot.count, comTeto.depot.cap, comTeto.colecao.count], [4, 6000, 4]);

    assert.equal(BLACK_FRIDAY.pct, 50);
    assert.equal(isBlackFridayActive(BLACK_FRIDAY.vitrineDesde), false);
    assert.equal(isBlackFridayActive(BLACK_FRIDAY.inicio), true);
    assert.equal(isBlackFridayActive(BLACK_FRIDAY.fim - 1), true);
    assert.equal(isBlackFridayActive(BLACK_FRIDAY.fim), false);
});

test('evoluções ramificadas: Rotom e Darmanitan no nível 100', () => {
    const destinos = (id) => EVOLUCOES_RAMIFICADAS[id].map((e) => [e.para, e.nivel]);
    assert.deepEqual(destinos(479), [[1479, 100], [8479, 100], [9479, 100], [11479, 100], [12479, 100]]);
    assert.deepEqual(destinos(554), [[555, 100], [8555, 100]]);
    assert.deepEqual(destinos(5554), [[5555, 100], [9555, 100]]);
});

test('tabela de tipos do headless é igual à do userscript', () => {
    const core = readFileSync(new URL('../src/00-core.js', import.meta.url), 'utf8');
    const corpo = core.match(/const TYPE_CHART = (\{[\s\S]*?\n {4}\});/)[1];
    assert.deepEqual({ ...TYPE_CHART }, JSON.parse(JSON.stringify(vm.runInNewContext(`(${corpo})`))));
});

test('raidBossFor: chefe da semana vira na terça ao meio-dia de Brasília', () => {
    const dersin = raidBossFor(Date.UTC(2026, 11, 28, 23, 0, 0));
    assert.deepEqual(dersin, {
        nome: 'Dersin Antamax', dia: '2026-12-28', tipos: ['NORMAL'], golpes: [{ tipo: 'NORMAL' }, { tipo: 'DARK' }],
    });
    const virada = Date.UTC(2026, 11, 29, 15, 0, 0);
    assert.equal(raidBossFor(virada - 1).dia, '2026-12-28');
    assert.equal(raidBossFor(virada).dia, '2027-01-04');
    assert.equal(raidBossFor(Date.UTC(2026, 11, 22, 15, 0, 0)).dia, '2026-12-28');
    assert.equal(raidBossFor(Date.UTC(2026, 11, 22, 15, 0, 0) - 1), null);
    assert.equal(raidBossFor(Date.UTC(2030, 0, 1)), null);
    assert.equal(raidBossFor(NaN), null);
    for (const [dia, boss] of Object.entries(RAID_BOSSES)) {
        assert.equal(new Date(`${dia}T00:00:00Z`).getUTCDay(), 1, dia);
        for (const tipo of [...boss.tipos, ...boss.golpes]) assert.ok(TYPE_CHART[tipo], `${dia}: ${tipo}`);
    }
});

test('selectBestRaidTeam: o chefe pesa os tipos sem atropelar nível, potência nem fixados', () => {
    const catalog = new Map([
        [68, { pokeId: 68, type1: 'FIGHTING', bst: 500 }],
        [94, { pokeId: 94, type1: 'GHOST', type2: 'POISON', bst: 500 }],
        [65, { pokeId: 65, type1: 'PSYCHIC', bst: 500 }],
    ]);
    const pk = (id, speciesId, level, extra = {}) => ({ id, speciesId, level, potencia: 3, quality: 1.2, iv: 120, ...extra });
    const boss = raidBossFor(Date.UTC(2026, 11, 28, 23, 0, 0));
    const ids = (lista, pinned, chefe) => selectBestRaidTeam(lista, catalog, 5, pinned, chefe).pokemonIds;

    // Níveis parecidos: Lutador (resiste a DARK e bate forte em NORMAL) sobe, Psíquico (fraco a DARK) desce
    const parecidos = [pk(1, 65, 1000), pk(2, 94, 980), pk(3, 68, 950)];
    assert.deepEqual(ids(parecidos, [], null), [1, 2, 3]);
    assert.deepEqual(ids(parecidos, [], boss), [3, 2, 1]);
    assert.deepEqual(selectBestRaidTeam(parecidos, catalog, 5, []), selectBestRaidTeam(parecidos, catalog, 5, [], null));
    // Diferença grande de nível: o tipo não vira o jogo
    assert.deepEqual(ids([pk(1, 65, 3000), pk(3, 68, 1000)], [], boss), [1, 3]);
    // Fixado continua primeiro; sem tipo conhecido não muda nada
    assert.equal(ids(parecidos, [2], boss)[0], 2);
    const semTipo = [pk(7, 9999, 500)];
    assert.deepEqual(selectBestRaidTeam(semTipo, catalog, 5, [], boss), selectBestRaidTeam(semTipo, catalog, 5));
});
