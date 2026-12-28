import assert from 'node:assert/strict';
import { test } from 'node:test';

const FABRICA = {
  escalaInicio: 130, escalaBiblioteca: 115, escalaPractica: 100, escalaEditor: 100, escalaPartitura: 100,
  escalaAjustes: 130, escalaBarra: 130,
};
const todos = (v) => Object.fromEntries(Object.keys(FABRICA).map((clave) => [clave, v]));

let caso = 0;
/** config.js recién cargado, con `guardado` en el almacenamiento del navegador. */
async function cargar(guardado) {
  const datos = new Map(guardado ? [['pianoguia', JSON.stringify(guardado)]] : []);
  globalThis.localStorage = {
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => datos.set(k, v),
    removeItem: (k) => datos.delete(k),
  };
  const config = await import(`../web/config.js?caso=${++caso}`);
  const tamanos = Object.fromEntries(config.CLAVES_TAMANO.map((clave) => [clave, config.ajustes[clave]]));
  return { config, tamanos, datos };
}

test('tamaños de fábrica', async () => {
  assert.deepEqual((await cargar(null)).tamanos, FABRICA);
});

test('quien no cambió ningún tamaño pasa a los de ahora y conserva lo demás', async () => {
  const antes = await cargar({ ...todos(100), tema: 'claro' });
  assert.deepEqual(antes.tamanos, FABRICA);
  assert.equal(antes.config.ajustes.tema, 'claro');
  assert.deepEqual((await cargar({ escala: 100 })).tamanos, FABRICA);
});

test('los tamaños elegidos se respetan', async () => {
  const elegidos = { ...todos(100), escalaPractica: 115 };
  assert.deepEqual((await cargar(elegidos)).tamanos, elegidos);
  assert.deepEqual((await cargar({ escala: 90 })).tamanos, todos(90));
});

test('poner todo al 100 % después del cambio se recuerda', async () => {
  const primero = await cargar(null);
  Object.assign(primero.config.ajustes, todos(100));
  primero.config.guardar();
  const guardado = JSON.parse(primero.datos.get('pianoguia'));
  assert.deepEqual((await cargar(guardado)).tamanos, todos(100));
});

test('el tipo de piano se recuerda y uno desconocido vuelve al clásico', async () => {
  assert.equal((await cargar(null)).config.ajustes.timbre, 'clasico');
  assert.equal((await cargar({ timbre: 'cola' })).config.ajustes.timbre, 'cola');
  assert.equal((await cargar({ timbre: 'trompeta' })).config.ajustes.timbre, 'clasico');
});

test('cada tipo de piano del desplegable existe y al revés', async () => {
  const { readFile } = await import('node:fs/promises');
  const { TIMBRES } = await import('../web/sonido.js');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const lista = html.match(/<select id="timbre"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...lista.matchAll(/value="(\w+)"/g)].map((m) => m[1]), Object.keys(TIMBRES));
});