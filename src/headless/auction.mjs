// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
const POLL_MS = 15_000;
const REPLY_MS = 10_000;
const MIN_BID = 2;
// Prazo informado ao ritmo quando há algo em aberto: mantém a consulta no passo curto.
const SHORT_POLL_HORIZON_MS = 90_000;
const OUTCOMES = {
    leilaoSuperado: 'Lance coberto.',
    leilaoCancelado: 'Lote cancelado.',
    leilaoInvalidado: 'Lance invalidado.',
    leilaoGanho: 'Lote ganho.',
};

function integer(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function formatLotName(lot, id) {
    const tipo = typeof lot?.tipo === 'string' && lot.tipo ? lot.tipo : 'pokemon';
    const f = lot?.ficha || {};
    const num = integer(f.numero);
    const numSuffix = num > 0 ? ` #${num}` : '';
    if (tipo === 'casa') {
        const base = f.nome || (f.raridade ? `Casa ${f.raridade}` : 'Casa');
        return numSuffix && !String(base).includes(`#${num}`) ? `${base}${numSuffix}` : String(base);
    }
    if (tipo === 'bicicleta') {
        const base = f.nome || (f.raridade ? `Bicicleta ${f.raridade}` : 'Bicicleta');
        return numSuffix && !String(base).includes(`#${num}`) ? `${base}${numSuffix}` : String(base);
    }
    if (tipo === 'item') {
        const itemId = integer(f.itemId);
        return String(f.nome || f.name || (itemId ? `Item #${itemId}` : `Lote #${id}`));
    }
    return String(f.nome || f.name || `Lote #${id}`);
}

function currentMinimum(lot) {
    const quote = integer(lot?.minimo);
    if (quote !== null && quote >= MIN_BID) return quote;
    const bid = integer(lot?.lanceAtual);
    if (bid === null || bid === Number.MAX_SAFE_INTEGER) return null;
    return Math.max(MIN_BID, bid + 1);
}

export function createAuctionMonitor({
    send,
    account,
    now = Date.now,
    log,
    humanPace = null,
    onBidSkipped = null, // lance agendado que não saiu: devolve a vez entre contas
    setTimer = setTimeout,
    clearTimer = clearTimeout,
}) {
    let lots = [];
    let owner = '';
    let plan = null;
    let pending = null;
    let request = null;
    let timer = null;
    let bidTimer = null;
    let note = '';
    let lastDrop = null; // lance desarmado sem o usuário pedir: o Hub avisa quando o id sobe

    const clearBidTimer = () => {
        if (bidTimer !== null) {
            clearTimer(bidTimer);
            bidTimer = null;
            onBidSkipped?.();
        }
    };

    const clearTimers = () => {
        if (timer !== null) {
            clearTimer(timer);
            timer = null;
        }
        clearBidTimer();
    };

    const syncOwner = () => {
        const nick = account()?.nick || '';
        if (nick && owner && nick !== owner) {
            stop();
            lots = [];
            pending = null;
        }
        if (nick) owner = nick;
        return nick;
    };

    function stop(message = '') {
        if (plan && !message) note = 'Lances automáticos desligados após desconexão ou pausa.';
        clearTimers();
        request = null;
        plan = null;
        if (message) {
            note = message;
            log('info', message);
        }
    }

    // Queda ou troca de conexão com lance armado. Não rearma (gasta Gemas): registra e, se não foi
    // pausa pedida, deixa em lastDrop para o canal de alertas.
    const interrupt = (reason, { alert = true } = {}) => {
        if (!plan) return stop();
        const lot = lots.find((entry) => entry.id === plan.id);
        const label = lot?.name || `#${plan.id}`;
        clearTimers();
        request = null;
        plan = null;
        note = `O lance automático de ${label} no leilão foi desligado porque ${reason}. Confira Meus lances e reative se ainda quiser o lote.`;
        log(alert ? 'warn' : 'info', note);
        if (alert) lastDrop = { id: (lastDrop?.id || 0) + 1, text: note };
    };

    // `settled`: a última cotação chegou e não ficou nada em aberto. Só aí a espera acompanha o prazo do lote;
    // com pedido sem resposta, lance pendente ou nova conferência, vale o passo curto.
    const scheduleNextPoll = ({ settled = false } = {}) => {
        if (timer !== null) {
            clearTimer(timer);
            timer = null;
        }
        if (!plan) return;
        const delay = humanPace?.enabled
            ? humanPace.auctionPollMs(POLL_MS, settled ? plan.endsAt - now() : Math.min(SHORT_POLL_HORIZON_MS, plan.endsAt - now()))
            : POLL_MS;
        timer = setTimer(() => {
            timer = null;
            tick();
        }, delay);
        timer?.unref?.();
    };

    // O lance não vingou, mas o preço pode só ter subido: a próxima cotação decide, uma vez por valor.
    // Sem mínimo maior que o recusado, o motivo é outro e o plano para com a mensagem original.
    const recheckPrice = (value, message) => {
        pending = null;
        plan.recheck = { value, message };
        note = 'Aguardando cotação atual do lote.';
    };

    const tick = () => {
        const nick = syncOwner();
        if (!plan) return;
        if (!nick) {
            scheduleNextPoll(); // conta ainda sem nome: tenta de novo em vez de abandonar o plano
            return;
        }
        if (pending && now() < pending.until) {
            scheduleNextPoll();
            return;
        }
        if (pending) {
            const message = 'Leilão: lance sem confirmação. Confira Meus lances antes de reativar.';
            if (pending.covered && pending.id === plan.id) {
                recheckPrice(pending.value, message);
            } else {
                pending = null;
                stop(message);
                return;
            }
        }
        if (now() >= plan.endsAt) {
            stop('Leilão: prazo do lote encerrado.');
            return;
        }
        if (bidTimer !== null) {
            scheduleNextPoll();
            return;
        }
        if (send({ t: 'leilao.lote', id: plan.id })) {
            request = { until: now() + REPLY_MS };
        }
        scheduleNextPoll();
    };

    const list = ({ search = '', mine = false, page = 0 } = {}) => {
        if (!syncOwner()) return false;
        return send({ t: 'leilao.listar', pagina: integer(page) ?? 0,
            ordem: 'termina', busca: String(search ?? '').trim().slice(0, 40), meus: mine === true });
    };

    const arm = ({ id, cap } = {}) => {
        if (!syncOwner() || plan || (pending && now() < pending.until)) return false;
        const lotId = integer(id);
        if (!lotId) return false;
        const lot = lots.find((entry) => entry.id === lotId);
        const ceiling = integer(cap);
        if (!lot || lot.endsAt <= now() || ceiling === null || ceiling < MIN_BID) return false;
        clearTimers();
        pending = null;
        plan = { id: lot.id, cap: ceiling, endsAt: lot.endsAt };
        note = 'Aguardando cotação atual do lote.';
        tick();
        return true;
    };

    const submitBid = (lotId, minimum) => {
        if (!syncOwner() || !plan || plan.id !== lotId || pending) return false;
        if (now() >= plan.endsAt) {
            stop('Leilão: prazo do lote encerrado.');
            return false;
        }
        if (minimum > plan.cap || minimum <= (plan.lastConfirmed ?? 0)) return false;
        const balance = integer(account()?.orbs);
        if (balance === null || minimum > balance) {
            note = 'Saldo insuficiente para o lance mínimo atual.';
            return false;
        }
        if (send({ t: 'leilao.lance', id: plan.id, valor: minimum })) {
            pending = { id: plan.id, value: minimum, until: now() + REPLY_MS };
            note = `Lance de ${minimum} Gemas enviado. Aguardando confirmação.`;
            return true;
        }
        return false;
    };

    const onMarket = (message) => {
        if (!message || typeof message !== 'object') return false;
        if (message.aba !== 'leilao' && message.aba !== 'leilaoLote') return false;
        if (!syncOwner()) return true;
        if (message.aba === 'leilao') {
            lots = (Array.isArray(message.linhas) ? message.linhas : []).flatMap((lot) => {
                const id = integer(lot?.id);
                const endsAt = integer(lot?.fechaEm);
                const tipo = typeof lot?.tipo === 'string' && lot.tipo ? lot.tipo : 'pokemon';
                return id && endsAt && (lot?.ficha || tipo !== 'pokemon') ? [{
                    id,
                    endsAt,
                    kind: tipo,
                    name: formatLotName(lot, id),
                    shiny: tipo === 'pokemon' && lot.ficha?.shiny === true,
                    minimum: currentMinimum(lot),
                    leading: lot.souLider === true,
                }] : [];
            });
            return true;
        }
        if (!plan || !request || now() >= request.until || pending) return true;
        const lot = message.lote;
        if (integer(lot?.id ?? message.id) !== plan.id) return true;
        clearBidTimer();
        request = null;
        const endsAt = integer(lot?.fechaEm);
        if (!endsAt || endsAt <= now() || endsAt !== plan.endsAt) {
            stop('Leilão: lote encerrou ou o prazo mudou.');
            return true;
        }
        const minimum = currentMinimum(lot);
        lots = lots.map((entry) => entry.id === plan.id
            ? { ...entry, minimum, leading: lot.souLider === true }
            : entry);
        const { recheck } = plan;
        if (lot.souLider === true) {
            plan.recheck = null;
            note = 'Você está liderando este lote.';
            if (humanPace?.enabled) scheduleNextPoll({ settled: true });
            return true;
        }
        const leadershipKnown = lot.souLider === false || integer(lot.lanceAtual) === 0;
        if (!minimum || !leadershipKnown) {
            stop('Leilão: cotação sem mínimo ou posição verificável.');
            return true;
        }
        if (recheck && minimum <= recheck.value) {
            stop(recheck.message);
            return true;
        }
        plan.recheck = null;
        if (minimum > plan.cap) {
            stop(`Leilão: mínimo de ${minimum} Gemas acima do teto de ${plan.cap}.`);
            return true;
        }
        if (minimum <= (plan.lastConfirmed ?? 0)) return true;
        const balance = integer(account()?.orbs);
        if (balance === null || minimum > balance) {
            note = 'Saldo insuficiente para o lance mínimo atual.';
            if (humanPace?.enabled) scheduleNextPoll({ settled: true });
            return true;
        }
        const bidDelay = humanPace?.enabled ? humanPace.auctionBidDelay(endsAt - now()) : 0;
        if (bidDelay === null) {
            stop('Leilão: faltou tempo para o lance antes do fim do lote. Nada foi enviado.');
            return true;
        }
        if (bidDelay > 0) {
            const targetLotId = plan.id;
            note = `Preparando lance de ${minimum} Gemas.`;
            bidTimer = setTimer(() => {
                bidTimer = null;
                if (!submitBid(targetLotId, minimum)) onBidSkipped?.();
            }, bidDelay);
            bidTimer?.unref?.();
        } else {
            submitBid(plan.id, minimum);
        }
        return true;
    };

    const onEvent = (kind, event) => {
        const result = Object.hasOwn(OUTCOMES, kind) ? OUTCOMES[kind] : null;
        if (!result && !(pending && (kind === 'leilaoLance' || kind === 'erro'))) return;
        if (!syncOwner()) return;
        const ev = event && typeof event === 'object' ? event : {};
        if (kind === 'leilaoLance' && pending && integer(ev.id) === pending.id && integer(ev.valor) === pending.value) {
            if (plan?.id === pending.id) plan.lastConfirmed = pending.value;
            pending = null;
            note = 'Lance confirmado pelo jogo.';
            log('info', note);
            return;
        }
        if (kind === 'erro' && pending && String(ev.msg || ev.chave || '').startsWith('leilao.')) {
            const message = `Leilão: o jogo recusou o lance (${ev.msg || ev.chave}).`;
            if (plan?.id === pending.id) {
                recheckPrice(pending.value, message);
            } else {
                pending = null;
                stop(message);
            }
            return;
        }
        if (!result) return;
        log('info', `Leilão: ${result} ${String(ev.nome || '')}`.trim());
        if (plan && integer(ev.loteId ?? ev.id) === plan.id) {
            if (kind === 'leilaoSuperado') {
                clearBidTimer();
                if (pending) pending.covered = true;
                note = 'Lance coberto. Aguardando nova cotação.';
            } else {
                stop(`Leilão: ${result}`);
            }
        }
    };

    return { list, arm, stop, interrupt, tick, onMarket, onEvent,
        bidScheduled: () => bidTimer !== null,
        pendingSpend: () => pending && now() < pending.until ? pending.value : 0,
        snapshot: () => ({ lots, plan, note, lastDrop, pending: Boolean(pending && now() < pending.until) }) };
}
