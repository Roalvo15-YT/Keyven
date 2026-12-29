import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esqueleto } from '../web/anatomia.js';
import { digitar, poseEn, prepararGuia } from '../web/digitacion.js';

/** Pulgar y meñique sobre dos teclas separadas `teclas` blancas; los otros tres, libres. */
const abierta = (teclas) => esqueleto([0, 1, 2, 3, 4].map((i) => (
  { a: (teclas * i) / 4, fija: i === 0 || i === 4 ? 1 : 0, altura: 0 })));
const yema = (mano, i) => mano.centro + mano.dedos[i].at(-1)[0];
const largo = (dedo) => Math.hypot(dedo.at(-1)[0] - dedo[0][0], dedo.at(-1)[1] - dedo[0][1]);

test('hasta la novena el pulgar y el meñique caen en sus teclas', () => {
  for (const teclas of [2, 4, 5, 7, 8]) {
    const mano = abierta(teclas);
    assert.ok(Math.abs(yema(mano, 0)) < 0.35, `pulgar a ${teclas}`);
    assert.ok(Math.abs(yema(mano, 4) - teclas) < 0.35, `meñique a ${teclas}`);
  }
});

test('al abrirse, los dedos no se estiran más de lo que miden', () => {
  const reposo = abierta(4).dedos.map(largo);
  for (const teclas of [7, 8, 12, 20]) {
    abierta(teclas).dedos.forEach((dedo, i) => {
      assert.ok(largo(dedo) <= reposo[i] * 1.2, `dedo ${i + 1} abriendo ${teclas}`);
    });
  }
});

test('en la octava los dedos libres se abren en abanico, sin cruzarse', () => {
  const mano = abierta(7);
  const xs = [0, 1, 2, 3, 4].map((i) => yema(mano, i));
  for (let i = 1; i < 5; i++) assert.ok(xs[i] > xs[i - 1] + 0.8, `dedos ${i} y ${i + 1} juntos`);
});

test('si no llega, se queda abierta del todo y centrada entre las dos teclas', () => {
  const mano = abierta(14);
  const [corto, pasado] = [yema(mano, 0), 14 - yema(mano, 4)];
  assert.ok(corto > 1 && pasado > 1, 'no se estira hasta ellas');
  assert.ok(Math.abs(corto - pasado) < 0.01);
});

test('un bajo largo suelta el dedo cuando la mano se va demasiado lejos', () => {
  // Un Do grave que sigue sonando por el pedal mientras la izquierda sube dos octavas.
  const notas = digitar([{ p: 36, t: 0, d: 4, v: 80, m: 'I' }, { p: 60, t: 1, d: 0.5, v: 80, m: 'I' }]);
  const guia = prepararGuia(notas);
  assert.equal(poseEn(guia.I, 0.2).filter((d) => d.nota).length, 1);
  const despues = poseEn(guia.I, 1.2);
  assert.deepEqual(despues.filter((d) => d.nota).map((d) => d.nota.p), [60]);
  assert.ok(Math.max(...despues.map((d) => d.x)) - Math.min(...despues.map((d) => d.x)) <= 8);
});
