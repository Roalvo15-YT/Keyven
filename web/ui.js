// Piezas comunes de la interfaz: llamadas al programa, iconos, diálogos, menú y avisos.
import { zoom } from './config.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

export async function api(ruta, { metodo = 'GET', datos } = {}) {
  let res;
  try {
    res = await fetch(ruta, {
      method: metodo,
      // Sin caché: si no, el navegador pone en cola las peticiones iguales de varias pestañas
      // y la espera de /api/salida solo llega al programa desde una.
      cache: 'no-store',
      ...(datos && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }),
    });
  } catch {
    throw new Error('No hay conexión con el programa. ¿Se ha cerrado Keyven?');
  }
  const respuesta = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(respuesta.error || `Error ${res.status}`);
  return respuesta;
}

export function icono(nombre, clase = '') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `ico ${clase}`.trim());
  const uso = document.createElementNS(SVG, 'use');
  uso.setAttribute('href', `/iconos.svg#${nombre}`);
  svg.append(uso);
  return svg;
}

export function cambiarIcono(contenedor, nombre) {
  contenedor.querySelector('use').setAttribute('href', `/iconos.svg#${nombre}`);
}

export function crear(etiqueta, atributos = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(atributos)) e.setAttribute(clave, valor);
  e.append(...hijos);
  return e;
}

export function botonIcono(nombre, texto, alPulsar, clase = '') {
  const b = crear('button', { type: 'button', class: `boton-icono ${clase}`.trim(), title: texto, 'aria-label': texto }, icono(nombre));
  b.addEventListener('click', () => alPulsar(b));
  return b;
}

function abrirDialogo({ titulo, texto = '', valor = null, si, peligro = false, otro = null }) {
  const dialogo = $('dialogo');
  const campo = $('dialogoCampo');
  if (dialogo.open) return Promise.resolve(null);
  $('dialogoTitulo').textContent = titulo;
  $('dialogoTexto').textContent = texto;
  $('dialogoTexto').hidden = !texto;
  campo.hidden = campo.disabled = valor === null;
  campo.value = valor ?? '';
  $('dialogoSi').textContent = si;
  $('dialogoSi').className = `boton ${peligro ? 'peligro' : 'primario'}`;
  $('dialogoOtro').hidden = !otro;
  $('dialogoOtro').textContent = otro ?? '';
  dialogo.returnValue = '';
  dialogo.showModal();
  if (valor !== null) campo.select();
  return new Promise((resolver) => {
    dialogo.addEventListener('close', () => {
      if (dialogo.returnValue === 'otro') resolver('otro');
      else if (dialogo.returnValue !== 'si') resolver(null);
      else resolver(valor === null ? true : campo.value.trim());
    }, { once: true });
  });
}

// No son de tipo submit: así Intro en un campo de texto sigue pulsando el botón de aceptar.
$('dialogoNo').addEventListener('click', () => $('dialogo').close('no'));
$('dialogoOtro').addEventListener('click', () => $('dialogo').close('otro'));

/** Borra lo que Keyven guarda en este navegador y deja a la vista el aviso final. */
export function avisoDesinstalado(conservar) {
  if (!conservar) for (const clave of ['pianoguia', 'pianoguia-ultima']) localStorage.removeItem(clave);
  $('cerradoTitulo').textContent = 'Keyven se está desinstalando';
  $('cerradoTexto').textContent = `${conservar ? 'Tus canciones y ajustes se conservan. ' : ''}`
    + 'Puede tardar un par de minutos; al terminar saldrá un aviso. Ya puedes cerrar esta pestaña.';
  $('cerrado').hidden = false;
}

/** Devuelve el texto escrito, o null si se cancela. */
export const pedirTexto = (titulo, valor = '', si = 'Guardar') => abrirDialogo({ titulo, valor, si });

/** Dos respuestas además de Cancelar. Devuelve 'si', 'otro' (la destructiva) o null. */
export const elegir = async (titulo, texto, si, otro) => {
  const respuesta = await abrirDialogo({ titulo, texto, si, otro });
  return respuesta === true ? 'si' : respuesta;
};

export const confirmar = async (titulo, texto, si = 'Borrar') =>
  (await abrirDialogo({ titulo, texto, si, peligro: true })) === true;

/** Menú pegado a un botón. opciones: [{texto, icono, elegir, activa}] */
export function abrirMenu(ancla, titulo, opciones) {
  const menu = $('menu');
  const botones = opciones.map(({ texto, icono: nombre, elegir, activa }) => {
    const b = crear('button', { type: 'button' }, icono(nombre), crear('span', {}, texto));
    if (activa) b.append(icono('check'));
    b.addEventListener('click', () => {
      menu.hidePopover();
      elegir();
    });
    return b;
  });
  menu.replaceChildren(crear('h4', {}, titulo), ...botones);
  menu.showPopover();
  // La posición en pantalla viene ampliada; los estilos se escriben sin ampliar.
  const escala = zoom();
  const r = ancla.getBoundingClientRect();
  const alto = menu.offsetHeight;
  const derecha = r.right / escala;
  const abajo = r.bottom / escala;
  menu.style.left = `${Math.max(8, derecha - menu.offsetWidth)}px`;
  menu.style.top = `${abajo + alto + 8 > innerHeight / escala ? Math.max(8, r.top / escala - alto - 4) : abajo + 4}px`;
}

let reloj = 0;

export function mensaje(texto, error = false) {
  const caja = $('mensaje');
  caja.replaceChildren(icono(error ? 'circle-alert' : 'check'), crear('span', {}, texto));
  caja.classList.toggle('error', error);
  caja.hidden = false;
  clearTimeout(reloj);
  reloj = setTimeout(() => { caja.hidden = true; }, error ? 6000 : 3000);
}
