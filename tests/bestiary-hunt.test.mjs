// Bestiario da Hunt: as especies do mapa atual vem primeiro, inclusive as que ainda nao tem abate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestiaryProgress, orderBestiaryForHunt } from '../src/headless/pvp-meta.mjs';

const sp = (speciesId, name, kills) => ({ speciesId, name, ...bestiaryProgress(kills) });

test('orderBestiaryForHunt: especies da hunt no topo, marcadas, e as sem abate entram zeradas', () => {
    const all = [sp(10, 'Caterpie', 990), sp(16, 'Pidgey', 50), sp(19, 'Rattata', 400)];
    const out = orderBestiaryForHunt(all, [{ pokeId: 19, nome: 'Rattata' }, { pokeId: 21, nome: 'Spearow' }]);
    assert.deepEqual(out.map((x) => x.name), ['Rattata', 'Spearow', 'Caterpie', 'Pidgey']);
    assert.equal(out[0].inHunt, true);
    assert.equal(out[1].inHunt, true);
    assert.equal(out[1].kills, 0);
    assert.equal(out[2].inHunt, undefined);
});

test('orderBestiaryForHunt: sem hunt devolve a lista como veio', () => {
    const all = [sp(10, 'Caterpie', 990)];
    assert.equal(orderBestiaryForHunt(all, null), all);
    assert.deepEqual(orderBestiaryForHunt(null, null), []);
});

test('chanceCapturaDaEspecie: base de linha de 3 e mais facil que a final, e bola melhor ajuda', async () => {
    const { chanceCapturaDaEspecie } = await import('../src/headless/native-hunt-analyser.mjs');
    const byId = new Map([
        [1, { pokeId: 1, evolvesToId: 2 }],
        [2, { pokeId: 2, evolvesToId: 3 }],
        [3, { pokeId: 3 }],
    ]);
    const base = chanceCapturaDaEspecie(1, byId, 1);
    const final = chanceCapturaDaEspecie(3, byId, 1);
    assert.ok(base > final, `${base} > ${final}`);
    assert.ok(chanceCapturaDaEspecie(3, byId, 4) > final);
    assert.ok(chanceCapturaDaEspecie(3, byId, 1, 2) > final);
    assert.equal(chanceCapturaDaEspecie(3, byId, null), 0);
    assert.equal(chanceCapturaDaEspecie(3, null, 1), 0);
});
