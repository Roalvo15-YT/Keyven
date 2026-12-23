// Pestaña Partitura: las hojas de una canción, cómo escribirlas y el PDF.
import { api, crear, mensaje } from './ui.js';

const $ = (id) => document.getElementById(id);
const OPCIONES = ['partituraCompas', 'partituraTempo', 'partituraNivel'];

const nombreArchivo = (titulo) => `${titulo.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'partitura'}.pdf`;

/** enPractica(): id de la canción cargada en la práctica. */
export function crearPartitura({ enPractica }) {
  let id = null; // la canción que se enseña
  let seguida = null; // la última de la práctica que se copió aquí
  let canciones = [];
  let pedido = 0; // para descartar respuestas que llegan tarde
  let imagenes = [];

  function vaciar() {
    $('partituraPaginas').replaceChildren();
    imagenes.forEach((url) => URL.revokeObjectURL(url));
    imagenes = [];
    $('partituraPdf').disabled = true;
  }

  function pintar(datos) {
    const { compas, tempo, nivel } = datos.opciones;
    $('partituraCompas').value = compas ?? '';
    $('partituraCompas').options[0].textContent = compas ? 'Automático' : `Automático (${datos.compas}/4)`;
    $('partituraTempo').value = tempo;
    $('partituraNivel').value = nivel;
    const hojas = datos.paginas.length === 1 ? '1 página' : `${datos.paginas.length} páginas`;
    $('partituraDatos').textContent = `${datos.compas}/4 · negra = ${datos.bpm} · ${datos.tonalidad} · `
      + `${datos.compases} compases · ${hojas}. Se escribe a partir del sonido: revísala, puede tener fallos.`;
    // Como imágenes: así nada de lo que venga dentro del dibujo se ejecuta.
    imagenes = datos.paginas.map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
    $('partituraPaginas').replaceChildren(...imagenes.map((src, i) =>
      crear('img', { src, alt: `Página ${i + 1}`, class: 'folio' })));
    $('partituraPdf').disabled = false;
  }

  async function dibujar() {
    const turno = ++pedido;
    vaciar();
    $('partituraDatos').textContent = 'Dibujando la partitura…';
    try {
      const datos = await api(`/api/canciones/${id}/partitura`);
      if (turno === pedido) pintar(datos);
    } catch (e) {
      if (turno === pedido) $('partituraDatos').textContent = e.message;
    }
  }

  async function mostrar() {
    try {
      canciones = await api('/api/canciones');
    } catch (e) {
      mensaje(e.message, true);
      return;
    }
    // Al cambiar de canción en la práctica se sigue; si no, se respeta la elegida aquí.
    const practica = enPractica() ?? null;
    if (practica && practica !== seguida) id = seguida = practica;
    if (!canciones.some((c) => c.id === id)) id = canciones[0]?.id ?? null;

    $('partituraCancion').replaceChildren(...canciones.map((c) => new Option(c.titulo, c.id)));
    $('partituraCancion').value = id ?? '';
    $('partituraVacio').hidden = !!id;
    for (const control of ['partituraCancion', ...OPCIONES]) $(control).disabled = !id;
    if (id) await dibujar();
    else {
      pedido++;
      vaciar();
      $('partituraDatos').textContent = '';
    }
  }

  async function guardarOpciones() {
    const partitura = {
      compas: Number($('partituraCompas').value) || null,
      tempo: $('partituraTempo').value,
      nivel: $('partituraNivel').value,
    };
    try {
      await api(`/api/canciones/${id}`, { metodo: 'PATCH', datos: { partitura } });
    } catch (e) {
      mensaje(e.message, true);
    }
    await dibujar();
  }

  async function guardarPdf() {
    const boton = $('partituraPdf');
    const texto = boton.querySelector('span');
    const titulo = canciones.find((c) => c.id === id)?.titulo ?? '';
    boton.disabled = true;
    texto.textContent = 'Creando el PDF…';
    try {
      const res = await fetch(`/api/canciones/${id}/partitura.pdf`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      crear('a', { href: url, download: nombreArchivo(titulo) }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      mensaje('PDF guardado en tus descargas');
    } catch (e) {
      mensaje(e.message, true);
    } finally {
      boton.disabled = false;
      texto.textContent = 'Guardar en PDF';
    }
  }

  $('partituraCancion').addEventListener('change', (e) => {
    id = e.target.value;
    dibujar();
  });
  for (const control of OPCIONES) $(control).addEventListener('change', guardarOpciones);
  $('partituraPdf').addEventListener('click', guardarPdf);

  return {
    mostrar,
    /** La próxima vez que se muestre, con esta canción. */
    elegir(cancionId) {
      id = cancionId;
      seguida = enPractica() ?? null;
    },
  };
}
