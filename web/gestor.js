// Gestor de canciones: carpetas, búsqueda, cambiar nombre, mover y borrar.
import { filtrarCanciones } from './logica.js';
import { abrirMenu, api, botonIcono, confirmar, crear, icono, mensaje, pedirTexto } from './ui.js';

const $ = (id) => document.getElementById(id);
const ARRASTRE = 'application/x-pianoguia-cancion';
const fecha = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const duracion = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * alAbrir(id): practicar esa canción. alPartitura(id): ver su partitura. alEditar(id): sus manos.
 * alRenombrar(meta) y alBorrar(id): para que la práctica se entere.
 * alLeerManos(meta): mirar en el vídeo qué mano toca; alCambiarManos(id): han cambiado.
 * abierta(): id de la canción cargada.
 */
export function crearGestor({
  alAbrir, alPartitura, alEditar, alRenombrar, alBorrar, alLeerManos, alCambiarManos, abierta,
}) {
  let datos = { carpetas: [], canciones: [] };
  let actual = 'todas'; // 'todas', 'sueltas' o el id de una carpeta

  async function recargar() {
    datos = await api('/api/biblioteca');
    if (!['todas', 'sueltas'].includes(actual) && !datos.carpetas.some((c) => c.id === actual)) actual = 'todas';
    pintar();
  }

  /** Hace un cambio y vuelve a pintar; si falla, lo dice. */
  async function intentar(accion) {
    try {
      await accion();
    } catch (e) {
      mensaje(e.message, true);
    }
    await recargar().catch((e) => mensaje(e.message, true));
  }

  const nombreCarpeta = (id) => datos.carpetas.find((c) => c.id === id)?.nombre;

  const mover = (cancion, carpeta) => intentar(async () => {
    if (cancion.carpeta === carpeta) return;
    await api(`/api/canciones/${cancion.id}`, { metodo: 'PATCH', datos: { carpeta } });
    mensaje(carpeta ? `Movida a «${nombreCarpeta(carpeta)}»` : 'Sacada de la carpeta');
  });

  async function crearCarpeta() {
    const nombre = await pedirTexto('Nueva carpeta', '', 'Crear');
    if (nombre === null) return null;
    return api('/api/carpetas', { metodo: 'POST', datos: { nombre } });
  }

  async function renombrar(cancion) {
    const titulo = await pedirTexto('Cambiar nombre de la canción', cancion.titulo);
    if (titulo === null || titulo === cancion.titulo) return;
    await intentar(async () => {
      alRenombrar(await api(`/api/canciones/${cancion.id}`, { metodo: 'PATCH', datos: { titulo } }));
    });
  }

  async function borrar(cancion) {
    const si = await confirmar('Borrar canción',
      `Se borrará «${cancion.titulo}», con su audio y sus notas. No se puede deshacer.`);
    if (!si) return;
    await intentar(async () => {
      alBorrar(cancion.id);
      await api(`/api/canciones/${cancion.id}`, { metodo: 'DELETE' });
      mensaje('Canción borrada');
    });
  }

  /** Las manos del vídeo: se leen o, si ya se usan, se vuelve al reparto automático. */
  function botonManos(cancion) {
    if (cancion.manos !== 'video') {
      const texto = cancion.manos === 'no'
        ? 'El vídeo no enseña las manos (pulsa para volver a mirar)' : 'Leer del vídeo las notas y las manos';
      return botonIcono('hand', texto, () => alLeerManos(cancion));
    }
    const usa = cancion.notas_del_video
      ? 'Sigue las notas y las manos del vídeo (pulsa para volver a las del audio)'
      : 'Usa las manos del vídeo (pulsa para volver al reparto automático)';
    return botonIcono('hand', usa, () => intentar(async () => {
      await api(`/api/manos/${cancion.id}`, { metodo: 'DELETE' });
      await alCambiarManos(cancion.id);
      mensaje(cancion.notas_del_video ? 'Notas del audio, con las manos repartidas automáticamente'
        : 'Manos repartidas automáticamente');
    }), 'marcado');
  }

  function menuMover(cancion, ancla) {
    abrirMenu(ancla, 'Mover a', [
      { texto: 'Sin carpeta', icono: 'inbox', activa: !cancion.carpeta, elegir: () => mover(cancion, null) },
      ...datos.carpetas.map((c) => ({
        texto: c.nombre, icono: 'folder', activa: cancion.carpeta === c.id, elegir: () => mover(cancion, c.id),
      })),
      {
        texto: 'Nueva carpeta…',
        icono: 'folder-plus',
        elegir: () => intentar(async () => {
          const nueva = await crearCarpeta();
          if (!nueva) return;
          await api(`/api/canciones/${cancion.id}`, { metodo: 'PATCH', datos: { carpeta: nueva.id } });
          mensaje(`Movida a «${nueva.nombre}»`);
        }),
      },
    ]);
  }

  async function renombrarCarpeta(carpeta) {
    const nombre = await pedirTexto('Cambiar nombre de la carpeta', carpeta.nombre);
    if (nombre === null || nombre === carpeta.nombre) return;
    await intentar(() => api(`/api/carpetas/${carpeta.id}`, { metodo: 'PATCH', datos: { nombre } }));
  }

  async function borrarCarpeta(carpeta) {
    const si = await confirmar('Borrar carpeta',
      `Se borrará la carpeta «${carpeta.nombre}». Las canciones que tenga no se borran: quedan sin carpeta.`);
    if (!si) return;
    await intentar(() => api(`/api/carpetas/${carpeta.id}`, { metodo: 'DELETE' }));
  }

  function filaCarpeta(id, nombre, nombreIcono, cuenta, carpeta) {
    const elegir = crear('button', { type: 'button', class: 'carpeta' },
      icono(nombreIcono), crear('span', { class: 'nombre' }, nombre), crear('span', { class: 'cuenta' }, String(cuenta)));
    elegir.addEventListener('click', () => {
      actual = id;
      pintar();
    });
    const li = crear('li', id === actual ? { class: 'activa' } : {}, elegir);
    if (carpeta) {
      li.append(crear('span', { class: 'acciones' },
        botonIcono('pencil', 'Cambiar nombre', () => renombrarCarpeta(carpeta)),
        botonIcono('trash-2', 'Borrar carpeta', () => borrarCarpeta(carpeta), 'peligro')));
    }
    if (id !== 'todas') {
      li.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(ARRASTRE)) return;
        e.preventDefault();
        li.classList.add('destino');
      });
      li.addEventListener('dragleave', (e) => {
        if (!li.contains(e.relatedTarget)) li.classList.remove('destino');
      });
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('destino');
        const cancion = datos.canciones.find((c) => c.id === e.dataTransfer.getData(ARRASTRE));
        if (cancion) mover(cancion, carpeta ? carpeta.id : null);
      });
    }
    return li;
  }

  function filaCancion(cancion) {
    const titulo = crear('button', { type: 'button', class: 'titulo', title: cancion.titulo },
      icono('music'), crear('span', {}, cancion.titulo));
    titulo.addEventListener('click', () => alAbrir(cancion.id));
    const li = crear('li', { class: 'fila', draggable: 'true' },
      titulo,
      crear('span', { class: 'dato' }, nombreCarpeta(cancion.carpeta) ?? '—'),
      crear('span', { class: 'dato' }, duracion(cancion.duracion)),
      crear('span', { class: 'dato' }, cancion.fecha ? fecha.format(new Date(cancion.fecha * 1000)) : ''),
      crear('span', { class: 'acciones' },
        botonIcono('play', 'Practicar', () => alAbrir(cancion.id)),
        botonIcono('file-music', 'Ver partitura', () => alPartitura(cancion.id)),
        botonIcono('square-pen', 'Editar qué mano toca cada nota', () => alEditar(cancion.id)),
        botonManos(cancion),
        botonIcono('pencil', 'Cambiar nombre', () => renombrar(cancion)),
        botonIcono('folder-input', 'Mover a carpeta', (b) => menuMover(cancion, b)),
        botonIcono('trash-2', 'Borrar', () => borrar(cancion), 'peligro')));
    li.classList.toggle('abierta', cancion.id === abierta());
    li.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData(ARRASTRE, cancion.id);
      e.dataTransfer.effectAllowed = 'move';
      li.classList.add('arrastrando');
    });
    li.addEventListener('dragend', () => li.classList.remove('arrastrando'));
    return li;
  }

  function pintar() {
    const { carpetas, canciones } = datos;
    const cuantas = (id) => filtrarCanciones(canciones, { carpeta: id }).length;
    $('carpetas').replaceChildren(
      filaCarpeta('todas', 'Todas las canciones', 'library', canciones.length),
      filaCarpeta('sueltas', 'Sin carpeta', 'inbox', cuantas('sueltas')),
      ...carpetas.map((c) => filaCarpeta(c.id, c.nombre, 'folder', cuantas(c.id), c)),
    );
    $('tituloCarpeta').textContent = actual === 'todas' ? 'Todas las canciones'
      : actual === 'sueltas' ? 'Sin carpeta' : nombreCarpeta(actual);

    const texto = $('buscar').value;
    const visibles = filtrarCanciones(canciones, { carpeta: actual, texto, orden: $('orden').value });
    $('canciones').replaceChildren(...visibles.map(filaCancion));
    $('cabecera').hidden = !visibles.length;
    $('sinCanciones').hidden = visibles.length > 0;
    $('sinCancionesTexto').textContent = !canciones.length
      ? 'Aún no hay canciones. Pega un enlace de YouTube para añadir la primera.'
      : texto ? 'Ninguna canción coincide con la búsqueda.'
        : 'Aquí no hay canciones. Arrastra una hasta la carpeta o usa el botón de mover.';
  }

  $('buscar').addEventListener('input', pintar);
  $('orden').addEventListener('change', pintar);
  $('nuevaCarpeta').addEventListener('click', () => intentar(async () => {
    const nueva = await crearCarpeta();
    if (nueva) actual = nueva.id;
  }));

  return {
    recargar,
    ids: () => new Set(datos.canciones.map((c) => c.id)),
    carpetaActual: () => (['todas', 'sueltas'].includes(actual) ? null : actual),
  };
}
