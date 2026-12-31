// Los ajustes de toda la app: valores de fábrica, guardado y aspecto.

import { TIMBRES } from './sonido.js';

export const POR_DEFECTO = Object.freeze({
  // Práctica
  modo: 'esperar', mano: 'ambas', nivel: 'completa', sonido: 'piano', timbre: 'clasico',
  velocidad: 100, rango: '36-96', cifrado: 'es', eco: true, manosGuia: true, seguir: 'cascada',
  // Estilo
  tema: 'oscuro', acento: '#5b8cff', colorDer: '#5aa7ff', colorIzq: '#f0a35e',
  portada: 'atardecer', formaNotas: 'redondas',
  // Interfaz
  escalaInicio: 130, escalaBiblioteca: 115, escalaPractica: 100, escalaEditor: 100, escalaPartitura: 100,
  escalaAjustes: 130, escalaBarra: 130,
  alAbrir: 'inicio', nombresNotas: true, nombresTeclas: true, segundosVista: 3,
  altoTeclado: 'medio', verMarcador: true, animaciones: true,
  // Técnico
  convertirCon: 'grafica',
  entradaMidi: '', canalMidi: 'todos', octava: 0, tolerancia: 250, latencia: 0,
  volumenPiano: 100, volumenVideo: 100,
});

const OPCIONES = {
  modo: ['entrenar', 'esperar', 'tocar', 'escuchar'],
  mano: ['ambas', 'D', 'I'],
  nivel: ['completa', 'sencilla'],
  sonido: ['piano', 'original', 'nada'],
  timbre: Object.keys(TIMBRES),
  cifrado: ['es', 'en'],
  seguir: ['cascada', 'partitura'],
  tema: ['oscuro', 'medianoche', 'claro'],
  portada: ['atardecer', 'oceano', 'bosque', 'nocturno'],
  formaNotas: ['redondas', 'rectas'],
  alAbrir: ['inicio', 'biblioteca', 'practica'],
  altoTeclado: ['bajo', 'medio', 'alto'],
  convertirCon: ['grafica', 'cpu'],
};

// Tamaño de cada pestaña y de la barra de arriba, en %.
export const TAMANOS = [80, 90, 100, 115, 130, 150];
export const CLAVES_TAMANO = [
  'escalaInicio', 'escalaBiblioteca', 'escalaPractica', 'escalaEditor', 'escalaPartitura', 'escalaAjustes', 'escalaBarra',
];
for (const clave of CLAVES_TAMANO) OPCIONES[clave] = TAMANOS;
const LIMITES = {
  velocidad: [25, 150], segundosVista: [1.5, 6], octava: [-2, 2], tolerancia: [80, 500],
  latencia: [-300, 300], volumenPiano: [0, 100], volumenVideo: [0, 100],
};

/** Colores del lienzo de práctica en cada tema (el resto va en estilo.css). */
export const TEMAS = {
  oscuro: { guia: '#1d212a', linea: '#353c49', base: '#0f1115', blanca: '#e9ebf0', negra: '#14161b', rotulo: '#8a90a5' },
  medianoche: { guia: '#14161c', linea: '#242833', base: '#000000', blanca: '#d9dbe1', negra: '#0b0c10', rotulo: '#6f7586' },
  claro: { guia: '#dde1e8', linea: '#b7bdc9', base: '#9aa1ae', blanca: '#ffffff', negra: '#1f232c', rotulo: '#6b7283' },
};

/** Paletas de la pantalla de inicio. */
export const PORTADAS = {
  atardecer: {
    fondo: ['#24123a', '#2b1541', '#4a2352', '#7a3757', '#b25c54'], llamada: '#e05a1f',
    cielo: ['#24123a', '#5d2a66', '#e0706a'], sol: ['#ffe0a3', '#ff7e6b'], suelo: ['#6b2f5e', '#2e1745', '#190d2b'],
    carril: 'rgb(255 190 170 / 0.16)', tonos: [265, 295, 325, 350, 18, 32, 225, 200],
  },
  oceano: {
    fondo: ['#081a33', '#0b2140', '#103656', '#17506b', '#23707a'], llamada: '#0a7ea4',
    cielo: ['#081a33', '#144b78', '#4fb3bf'], sol: ['#f0fbff', '#7fd4e6'], suelo: ['#1c5f7a', '#0d2c4a', '#071427'],
    carril: 'rgb(170 230 255 / 0.16)', tonos: [185, 195, 205, 215, 225, 170, 235, 160],
  },
  bosque: {
    fondo: ['#0c2019', '#10281f', '#1b3d2c', '#335a35', '#607a3c'], llamada: '#2f8f4e',
    cielo: ['#0c2019', '#23523c', '#c9b458'], sol: ['#fff3c4', '#e9b44c'], suelo: ['#3d5c2e', '#16331f', '#0a1a11'],
    carril: 'rgb(220 240 170 / 0.16)', tonos: [95, 120, 140, 160, 75, 45, 180, 30],
  },
  nocturno: {
    fondo: ['#07080d', '#0b0d15', '#12151f', '#1a1e2b', '#252a3a'], llamada: '#4a63d8',
    cielo: ['#05060a', '#141832', '#38406b'], sol: ['#f4f5fa', '#aab1c9'], suelo: ['#1c2036', '#0d0f1b', '#06070c'],
    carril: 'rgb(200 210 255 / 0.12)', tonos: [220, 230, 240, 250, 260, 210, 270, 200],
  },
};

function cargar() {
  const ajustes = { ...POR_DEFECTO };
  let guardado = null;
  try {
    guardado = JSON.parse(localStorage.getItem('pianoguia'));
  } catch { /* ajustes de fábrica */ }
  // Antes todo venía al 100 %: quien no haya cambiado ningún tamaño pasa a los de ahora.
  const antiguos = ['escala', ...CLAVES_TAMANO];
  if (guardado && !guardado.tamanos && antiguos.every((c) => (guardado[c] ?? 100) === 100)) {
    for (const clave of antiguos) delete guardado[clave];
  }
  // Antes había un solo tamaño para todo: se hereda en cada pestaña.
  if (TAMANOS.includes(guardado?.escala)) {
    for (const clave of CLAVES_TAMANO) ajustes[clave] = guardado.escala;
  }
  // Solo se acepta lo que tenga el tipo y un valor admitido.
  for (const [clave, valor] of Object.entries(guardado ?? {})) {
    if (!(clave in POR_DEFECTO) || typeof valor !== typeof POR_DEFECTO[clave]) continue;
    if (OPCIONES[clave] && !OPCIONES[clave].includes(valor)) continue;
    const limites = LIMITES[clave];
    ajustes[clave] = limites ? Math.min(limites[1], Math.max(limites[0], valor)) : valor;
  }
  return ajustes;
}

export const ajustes = cargar();

export function guardar() {
  try {
    // `tamanos` marca que los tamaños guardados ya parten de los de fábrica actuales.
    localStorage.setItem('pianoguia', JSON.stringify({ ...ajustes, tamanos: 2 }));
  } catch { /* sin almacenamiento: no se recuerdan */ }
}

export function restablecer() {
  try {
    localStorage.removeItem('pianoguia');
  } catch { /* nada que borrar */ }
}

const canales = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);

/** El mismo color un 25 % más oscuro, para las teclas negras. */
export const oscurecer = (hex) => `rgb(${canales(hex).map((c) => Math.round(c * 0.75)).join(' ')})`;

/** Texto oscuro o claro según lo luminoso que sea el fondo. */
export function textoSobre(hex) {
  const [r, g, b] = canales(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 120 ? '#08121c' : '#ffffff';
}

let pestana = 'inicio';

/** Cuánto se amplía la pestaña que se está viendo (1 = tamaño normal). */
export const zoom = () => ajustes[`escala${pestana[0].toUpperCase()}${pestana.slice(1)}`] / 100;

export function aplicarTamano() {
  const raiz = document.documentElement;
  raiz.style.zoom = String(zoom());
  raiz.style.setProperty('--escala', String(zoom()));
  // La barra tiene su tamaño propio, para que las pestañas no se muevan al cambiar.
  // Como el zoom se multiplica, se deshace el de la pestaña y se pone el de la barra.
  document.querySelector('.barra-superior').style.zoom = String(ajustes.escalaBarra / 100 / zoom());
}

export function ponerPestana(nombre) {
  pestana = nombre;
  aplicarTamano();
}

export function aplicarEstilo() {
  const raiz = document.documentElement;
  raiz.dataset.tema = ajustes.tema;
  aplicarTamano();
  const portada = PORTADAS[ajustes.portada];
  const variables = {
    '--acento': ajustes.acento,
    '--acento-texto': textoSobre(ajustes.acento),
    '--der': ajustes.colorDer,
    '--izq': ajustes.colorIzq,
    '--llamada': portada.llamada,
    ...Object.fromEntries(portada.fondo.map((color, i) => [`--inicio-${i + 1}`, color])),
  };
  for (const [nombre, valor] of Object.entries(variables)) raiz.style.setProperty(nombre, valor);
}
