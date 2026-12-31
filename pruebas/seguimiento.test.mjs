import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anclar, posicionEn } from '../web/seguimiento.js';

test('un acorde es un solo punto y el renglón nunca retrocede', () => {
  const anclas = anclar([{ t: 2, x: 90 }, { t: 0, x: 100 }, { t: 0.02, x: 80 }, { t: 1, x: 130 }]);
  assert.deepEqual(anclas, [{ t: 0, x: 80 }, { t: 1, x: 130 }, { t: 2, x: 130 }]);
});

test('entre dos notas se avanza a ritmo y antes de la primera se llega desde atrás', () => {
  const anclas = [{ t: 1, x: 100 }, { t: 2, x: 200 }, { t: 4, x: 300 }];
  assert.equal(posicionEn(anclas, 1), 100);
  assert.equal(posicionEn(anclas, 1.5), 150);
  assert.equal(posicionEn(anclas, 3), 250);
  assert.equal(posicionEn(anclas, 9), 300);
  assert.ok(posicionEn(anclas, 0.5) < 100);
  assert.equal(posicionEn(anclas, -60), 0);
  assert.equal(posicionEn([], 5), 0);
});
