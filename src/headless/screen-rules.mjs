// Travas da tela do jogo aplicadas a tudo que o Nexo envia. Cada regra copia uma condição que a tela confere antes
// de mandar o comando (botão que não existe, espera entre cliques, nível, VIP, item preso): o que o jogador não
// consegue fazer pela tela, o Nexo também não envia.

export const ACTIVE_SWAP_WAIT_MS = 3_000; // shared/cooldown-ativo.mjs do jogo
export const TEAM_ORDER_WAIT_MS = 10_000; // shared/equipe-ordem.mjs do jogo
export const POKEMON_LEVEL_SLACK = 5; // shared/pokemon-nivel-treinador.mjs do jogo
export const ESCAPE_ROPE_ID = 70010; // único item com botão de uso
// Ritmo do Mercado e da Torre: um pedido por vez, como na tela. O botão Atualizar do Mercado espera 5 s
// (shared/atualizar-mercado.mjs do jogo) e ninguém lê a lista e confirma a compra no mesmo instante.
export const MARKET_QUERY_GAP_MS = 5_000;
export const MARKET_BUY_WAIT_MS = 2_000;
export const MARKET_CANCEL_GAP_MS = 1_500;
export const TOWER_CHOICE_WAIT_MS = 3_000;
// Depois da captura que conta para o Top Catch, a troca de hunt espera: no mesmo instante ninguém trocaria pela tela.
export const TOP_CATCH_SWAP_WAIT_MS = 5_000;
const PVP_MIN_LEVEL = 150; // shared/pvp-rank.mjs do jogo
export const PVP_FORMATION_SEND_GAP_MS = 8_000; // a tela segura o botão até a resposta, no máximo 8 s
const EXP_SHARE_ID = 70050;

/** Ações que o jogo pode proteger com código de verificação; na tela, abrem a janela do código. */
const CODE_ACTIONS = {
    'market.comprar': 'compra', 'market.comprarLote': 'compra',
    'market.criar': 'anuncio', 'market.editar': 'anuncio',
    'shop.sellPokemon': 'descarte', 'sacrificio.sacrificar': 'descarte', 'sacrificioShiny.sacrificar': 'descarte',
};

const MARKET_ACTIONS = new Set(['market.comprar', 'market.comprarLote', 'market.criar', 'market.editar', 'market.estender', 'leilao.lance']);
/** Automações do jogo que só ligam com VIP ativo. Desligar sempre pode. */
const VIP_AUTOMATIONS = new Set([
    'boss.auto', 'shop.autoVendaDepot', 'passe.auto', 'torre.modo', 'hunt.auto', 'prey.auto', 'compras.auto', 'chocadeira.auto',
    'xpfila.salvar', 'casafila.salvar', 'pvp.rodizio', 'radar.salvar', 'anunciar.auto',
]);
const DISPOSE_ACTIONS = new Set(['shop.sellPokemon', 'sacrificio.sacrificar']);

const refuse = (code, text = '') => ({ code, text });
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const findPokemon = (state, id) => (Array.isArray(state?.pokemons) ? state.pokemons : []).find((pk) => sameId(pk?.id, id));

export function canUsePokemon(trainerLevel, pk) {
    if (!pk) return false;
    return pk.starter === true || Number(pk.level ?? 0) <= Number(trainerLevel ?? 0) + POKEMON_LEVEL_SLACK;
}

/** VIP como a tela confere: pela data de vencimento quando ela existe. */
export function hasActiveVip(state, nowMs) {
    const until = state?.loja?.vipAte;
    return until == null ? state?.loja?.vip === true : Number(until) > nowMs;
}

function refuseActiveSwap(frame, state, marks, nowMs) {
    if (state?.torre?.auto) return refuse('troca-torre-auto', 'Troca não enviada: na Torre automática quem troca os Pokémon é o jogo.');
    const target = findPokemon(state, frame.pokemonId);
    if (!target) return null;
    if (!canUsePokemon(state.level, target)) return refuse('troca-nivel', 'Troca não enviada: esse Pokémon exige um nível de treinador maior.');
    if (sameId(target.id, state.activeId)) return null;
    const fainted = target.slot != null && typeof target.hp === 'number' && target.hp <= 0;
    if (fainted && (state.torre || !state.automation?.autoRevive)) {
        return refuse('troca-caido', 'Troca não enviada: esse Pokémon está desmaiado.');
    }
    const active = findPokemon(state, state.activeId);
    const stillFighting = Boolean(active) && Number(active.hp) > 0 && canUsePokemon(state.level, active);
    return stillFighting && nowMs - (marks.activeSwapAt ?? -Infinity) < ACTIVE_SWAP_WAIT_MS ? refuse('troca-espera') : null;
}

const isOrderChange = (frame, state) => frame.slot != null && findPokemon(state, frame.pokemonId)?.slot != null;

/**
 * Diz por que a tela do jogo não deixaria mandar este comando agora.
 * @param {object} frame Comando que o Nexo quer enviar.
 * @param {{state?:object, nowMs?:number, huntWaitMs?:number, huntLevel?:number, marks?:object, pvp?:object, codeNeeded?:Set<string>}} [ctx]
 * @returns {{code:string, text:string}|null} Motivo (texto vazio quando é só esperar) ou null se a tela deixaria.
 */
export function screenRefusal(frame, { state = null, nowMs = Date.now(), huntWaitMs = 0, huntLevel = 0, marks = {}, pvp = null, codeNeeded = null } = {}) {
    const type = String(frame?.t || '');
    if (type.startsWith('oferenda.')) return refuse('oferenda', 'A Oferenda saiu do jogo: nada foi enviado.');
    if (type === 'item.use' && Number(frame.itemId) !== ESCAPE_ROPE_ID) {
        return refuse('item-sem-botao', 'Item não enviado: o jogo só tem botão de uso para a Escape Rope. Poção e Revive saem pela automação do próprio jogo.');
    }
    if (codeNeeded?.has(CODE_ACTIONS[type])) {
        return refuse('codigo', 'O jogo pede o código de verificação para esta ação. Ela só sai pela tela do jogo.');
    }
    if (type === 'market.comprarLote') return refuse('lote-sem-cotacao'); // a tela só compra em lote depois de cotar
    if (!state) return null;
    if (type === 'pvp.fila.entrar') {
        const minLevel = Number(pvp?.nivelMin) || PVP_MIN_LEVEL;
        if (state.level != null && Number(state.level) < minLevel) {
            return refuse('pvp-nivel', `Fila de PvP não enviada: ela exige nível ${minLevel}.`);
        }
        if (pvp?.timeLoaded && !pvp.time?.length) return refuse('pvp-equipe', 'Fila de PvP não enviada: monte a equipe de PvP primeiro.');
    }
    if (type === 'pvp.formacao.salvar' || type === 'pvp.formacao.usar') {
        if (nowMs - (marks.pvpFormationAt ?? -Infinity) < PVP_FORMATION_SEND_GAP_MS) return refuse('formacao-espera');
        const formation = pvp?.formacoes?.find((f) => f.slot === frame.slot);
        if (type === 'pvp.formacao.salvar' && formation && formation.freeAt > nowMs) {
            return refuse('formacao-30min', 'Formação de PvP não enviada: o jogo só deixa editar de novo 30 min depois da última mudança.');
        }
    }
    if (type === 'team.active') return refuseActiveSwap(frame, state, marks, nowMs);
    if (type === 'team.move' && isOrderChange(frame, state) && nowMs - (marks.teamOrderAt ?? -Infinity) < TEAM_ORDER_WAIT_MS) {
        return refuse('ordem-espera', 'Ordem da equipe não enviada: o jogo pede 10 s entre uma mudança e outra.');
    }
    // Colocar ou tirar da equipe só existe na janela do Depot, e ela só abre no Centro. Mudar a ordem vale em qualquer lugar.
    if (type === 'team.move' && state.noCentro === false && !isOrderChange(frame, state)) {
        return refuse('equipe-fora-do-centro', 'Troca de equipe não enviada: o Depot só abre no Centro Pokémon.');
    }
    if (type === 'hunt.select') {
        if (state.mistico || state.boss?.arena) return refuse('arena-aberta'); // o Mapa pede "Abandonar arena" antes
        // Na Torre o Mapa pede para confirmar a saída, e só então o comando vai com `sairDaTorre`.
        if (state.torre && state.noCentro !== true && frame.sairDaTorre !== true) return refuse('torre-aberta');
        if (Number(huntLevel) > 0 && state.level != null && Number(state.level) < Number(huntLevel)) {
            return refuse('hunt-nivel', `Hunt não enviada: ela exige nível ${Number(huntLevel)}.`);
        }
        if (huntWaitMs > 0) return refuse('hunt-espera');
    }
    const turnsOn = VIP_AUTOMATIONS.has(type) && (frame.on ?? frame.ativo ?? frame.auto ?? frame.ligado ?? frame.radar?.on) === true;
    if (turnsOn && !hasActiveVip(state, nowMs)) {
        return refuse('sem-vip', 'Automação do jogo não ligada: ela precisa de VIP ativo.');
    }
    if (DISPOSE_ACTIONS.has(type)) {
        const targets = (frame.pokemonIds ?? [frame.pokemonId]).map((id) => findPokemon(state, id));
        if (targets.some((pk) => pk?.starter === true || Number(pk?.heldItemId) === EXP_SHARE_ID)) {
            return refuse('pokemon-preso', 'Pokémon não enviado: o inicial e quem segura Exp. Share não podem sair da conta.');
        }
    }
    if (MARKET_ACTIONS.has(type) && state.kyc && state.kyc.verificado !== true && state.kyc.trava === true) {
        return refuse('verificacao', 'Mercado não enviado: o jogo pede a verificação da conta antes.');
    }
    return null;
}

/** Guarda a hora dos comandos que a tela faz esperar. Chamar só depois de enviado. */
export function noteScreenAction(frame, { state = null, nowMs = Date.now(), marks }) {
    if (frame?.t === 'team.active' && !sameId(frame.pokemonId, state?.activeId)) marks.activeSwapAt = nowMs;
    if (frame?.t === 'team.move' && isOrderChange(frame, state)) marks.teamOrderAt = nowMs;
    if (frame?.t === 'pvp.formacao.salvar' || frame?.t === 'pvp.formacao.usar') marks.pvpFormationAt = nowMs;
}
