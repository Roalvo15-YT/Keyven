import {
  Pulsaciones, agrupar, ajustarRango, asignarManos, esNegra, limpiar,
  nombreNota, porCarpetas, primeraDesde, simplificar,
} from './logica.js';
import { Piano } from './sonido.js';
import { api, avisoDesinstalado, cambiarIcono, crear, mensaje } from './ui.js';
import { crearGestor } from './gestor.js';
import { crearInicio } from './inicio.js';
import {
  ajustes, aplicarEstilo, CLAVES_TAMANO, guardar, oscurecer, ponerPestana, TEMAS, textoSobre, zoom,
} from './config.js';
import { crearPanel, enlazar, reflejar } from './panel.js';
import { crearConversion } from './conversion.js';
import { crearPartitura } from './partitura.js';
import { crearEditor } from './editor.js';
import { digitar, posicion, poseEn, prepararGuia } from './digitacion.js';
import { crearFantasma } from './fantasma.js';
import { crearSeguimiento } from './seguimiento.js';
import { cortarFragmentos, crearPlan } from './entrenamiento.js';
import { crearEntrenador } from './entrenador.js';

const $ = (id) => document.getElementById(id);
const lienzo = $('lienzo');
const g2d = lienzo.getContext('2d');
const audio = $('audio');
const CONTROLES = ['reproducir', 'reiniciar', 'barra', 'marcaA', 'marcaB'];

const ALTO_TECLADO = { bajo: [0.19, 130], medio: [0.26, 190], alto: [0.35, 270] };
const piano = new Piano();
const pulsaciones = new Pulsaciones();
const fantasma = crearFantasma();
const seguimiento = crearSeguimiento($('seguimiento'), {
  pedir: (id, notas) => api(`/api/seguimiento/${id}`, { metodo: 'POST', datos: { notas } }),
});


let cancion = null;
let notas = []; // todas, ya adaptadas a este teclado
let mias = []; // las que tiene que tocar el usuario
let acompanamiento = []; // las que toca el PC
let grupos = []; // `mias` agrupadas en acordes
let guia = {}; // cómo se colocan las manos en `mias`
let tiempo = 0; // posición en la canción, en segundos
let sonando = false;
let esperando = false;
let iGrupo = 0;
let iAcomp = 0;
let iPerdida = 0;
let hechas = new Set();
let bucle = { a: null, b: null };
let marcador = { aciertos: 0, fallos: 0 };
let calibrando = null;
let pedal = false;
let vista = 'inicio';
let leccion = null; // paso del entrenamiento en marcha: {modo, mano, velocidad, desde, hasta, fin}

const ENTRADA = 2; // segundos de canción antes de la primera nota

const malas = new Set(); // teclas pulsadas por error
const voces = new Map(); // voz que suena por cada tecla del usuario
const porPedal = new Set();
const pulsadasMidi = new Map(); // tecla física -> nota que se le asignó al bajarla
let engancharMidi = null;

const margen = () => ajustes.tolerancia / 1000;
const retraso = () => ajustes.latencia / 1000;
const rango = () => ajustes.rango.split('-').map(Number);
// En el entrenamiento manda el paso de la lección; si no, los ajustes.
const modoActual = () => (leccion ? leccion.modo : ajustes.modo);
const manoActual = () => (leccion ? leccion.mano : ajustes.mano);
const velocidad = () => (leccion ? leccion.velocidad : ajustes.velocidad) / 100;
// El paso de escuchar no puede quedarse mudo.
const sonidoActual = () => (leccion?.modo === 'escuchar' && ajustes.sonido === 'nada' ? 'piano' : ajustes.sonido);
const nombre = (p, octava = true) => nombreNota(p, ajustes.cifrado, octava);
const inicio = () => (mias.length ? mias[0].t - ENTRADA : -ENTRADA);
const minSeg = (s) => `${Math.floor(Math.max(s, 0) / 60)}:${String(Math.floor(Math.max(s, 0) % 60)).padStart(2, '0')}`;

// ---------- Preparar la canción ----------

/** Las notas de la canción con su mano, en el nivel elegido y antes de adaptarlas al teclado. */
function notasDelNivel(limpias) {
  return ajustes.nivel === 'sencilla' ? simplificar(limpias) : limpias;
}

function preparar() {
  notas = [];
  let aviso = '';
  let todas = []; // la canción entera como se va a tocar: es lo que lleva la partitura
  if (cancion) {
    const base = notasDelNivel(asignarManos(limpiar(cancion.notas)));
    const [min, max] = rango();
    const r = ajustarRango(base, min, max);
    notas = todas = digitar(r.notas); // con la canción entera: en la lección se usan los mismos dedos
    const cambios = [];
    if (r.desplazamiento) cambios.push(`canción movida ${Math.abs(r.desplazamiento / 12)} octava(s) ${r.desplazamiento > 0 ? 'arriba' : 'abajo'}`);
    if (r.plegadas) cambios.push(`${r.plegadas} notas cambiadas de octava`);
    if (cambios.length) aviso = `Para que quepa en tu teclado: ${cambios.join(' y ')}.`;
    if (leccion) notas = notas.filter((n) => n.t >= leccion.desde && n.t < leccion.hasta);
  }
  $('info').textContent = aviso;
  const mano = manoActual();
  mias = mano === 'ambas' ? notas : notas.filter((n) => n.m === mano);
  if (modoActual() === 'escuchar') acompanamiento = notas;
  else acompanamiento = mano === 'ambas' ? [] : notas.filter((n) => n.m !== mano);
  grupos = agrupar(mias);
  guia = prepararGuia(mias);
  seguimiento.poner(cancion?.id, todas, mano);
}

function saltar(t) {
  tiempo = t;
  esperando = false;
  iGrupo = primeraDesde(grupos, t - 0.01);
  iAcomp = primeraDesde(acompanamiento, t - 0.01);
  iPerdida = primeraDesde(mias, t - 0.01);
  hechas = new Set();
  malas.clear();
  pulsaciones.olvidar();
  piano.callar();
  if (cancion) audio.currentTime = Math.max(t, 0);
}

function reiniciar() {
  marcador = { aciertos: 0, fallos: 0 };
  entrenador.ocultarTarjeta();
  saltar(leccion ? leccion.desde - ENTRADA : bucle.a ?? inicio());
}

function reproducir(si) {
  if (!cancion) return;
  // Con la tarjeta de resultado delante, «empezar» es su botón destacado.
  if (si && entrenador.tarjetaVisible()) {
    entrenador.seguir();
    return;
  }
  const acabada = leccion
    ? tiempo >= leccion.fin && !esperando && (modoActual() !== 'esperar' || iGrupo >= grupos.length)
    : tiempo >= cancion.duracion || (ajustes.modo === 'esperar' && grupos.length && iGrupo >= grupos.length);
  if (si && acabada) reiniciar();
  sonando = si;
  if (si) piano.activar();
  else {
    audio.pause();
    piano.callar();
  }
  pintarBotonReproducir(si);
}

function pintarBotonReproducir(si) {
  const boton = $('reproducir');
  cambiarIcono(boton, si ? 'pause' : 'play');
  boton.title = `${si ? 'Pausa' : 'Empezar'} (barra espaciadora)`;
  boton.setAttribute('aria-label', si ? 'Pausa' : 'Empezar');
}

function ponerTitulo(titulo) {
  $('practicaCancion').title = titulo;
  document.title = titulo ? `${titulo} · Keyven` : 'Keyven';
}

function abrir(datos) {
  reproducir(false);
  cancion = datos;
  bucle = { a: null, b: null };
  pintarBucle();
  audio.src = `/api/canciones/${datos.id}/audio`;
  if (!entrenar()) {
    preparar();
    reiniciar();
  }
  $('vacio').hidden = true;
  $('barra').max = datos.duracion;
  $('total').textContent = minSeg(datos.duracion);
  for (const id of CONTROLES) $(id).disabled = false;
  ponerTitulo(datos.titulo);
  $('practicaCancion').value = datos.id;
  try {
    localStorage.setItem('pianoguia-ultima', datos.id);
  } catch { /* sin almacenamiento: el inicio propondrá la más reciente */ }
}

/** Descarga la canción de la práctica (cuando se borra). */
function cerrar() {
  reproducir(false);
  cancion = null;
  audio.removeAttribute('src');
  audio.load();
  bucle = { a: null, b: null };
  marcador = { aciertos: 0, fallos: 0 };
  pintarBucle();
  entrenar(); // sin canción no hay lección: la quita
  preparar();
  saltar(0);
  $('vacio').hidden = false;
  $('barra').value = 0;
  for (const id of ['reloj', 'total']) $(id).textContent = '0:00';
  $('marcador').textContent = '';
  for (const id of CONTROLES) $(id).disabled = true;
  ponerTitulo('');
  $('practicaCancion').value = '';
}

// ---------- Entrenamiento ----------

const entrenador = crearEntrenador({
  cargar: (paso) => {
    reproducir(false);
    leccion = paso;
    preparar();
    reiniciar();
  },
  empezar: () => reproducir(true),
  detener: () => reproducir(false),
  guardar: (hechos) => {
    const { id } = cancion;
    const { nivel } = ajustes;
    cancion.progreso = { ...cancion.progreso, [nivel]: hechos };
    api(`/api/canciones/${id}`, { metodo: 'PATCH', datos: { progreso: { nivel, hechos } } })
      .catch((e) => mensaje(`No se ha podido guardar el avance: ${e.message}`, true));
  },
});

/** Pone la lección de la canción si el modo es «entrenamiento»; si no, la quita. */
function entrenar() {
  leccion = null;
  entrenador.desactivar();
  let plan = null;
  if (cancion && ajustes.modo === 'entrenar') {
    // Los fragmentos salen de la canción completa: son los mismos en los dos niveles.
    const limpias = asignarManos(limpiar(cancion.notas));
    plan = crearPlan(cortarFragmentos(limpias), notasDelNivel(limpias));
  }
  const hay = !!plan?.pasos.length;
  $('vistaPractica').classList.toggle('entrenando', hay);
  if (hay) entrenador.activar(plan, cancion.progreso?.[ajustes.nivel]);
  return hay;
}

// ---------- Cambiar de canción desde la práctica ----------

/** Llena el desplegable: por carpetas y en el orden elegido en la biblioteca. */
async function listarEnPractica() {
  const { carpetas, canciones } = await api('/api/biblioteca');
  const selector = $('practicaCancion');
  const opcion = (c) => new Option(c.titulo, c.id);
  const sinElegir = new Option('Elegir canción…', '');
  sinElegir.hidden = sinElegir.disabled = true;
  selector.replaceChildren(sinElegir,
    ...porCarpetas(carpetas, canciones, $('orden').value).flatMap(({ nombre: carpeta, canciones: suyas }) => (
      carpeta ? [crear('optgroup', { label: carpeta }, ...suyas.map(opcion))] : suyas.map(opcion))));
  selector.value = cancion?.id ?? '';
  selector.disabled = !canciones.length;
}

const partitura = crearPartitura({ enPractica: () => cancion?.id });
const editor = crearEditor({ enPractica: () => cancion?.id, alGuardar: (id) => recargarCancion(id) });

const gestor = crearGestor({
  alAbrir: (id) => abrirPorId(id),
  alPartitura: (id) => {
    partitura.elegir(id);
    mostrarVista('partitura');
  },
  alEditar: (id) => {
    editor.elegir(id);
    mostrarVista('editor');
  },
  alRenombrar: (meta) => {
    if (cancion?.id !== meta.id) return;
    cancion.titulo = meta.titulo;
    ponerTitulo(meta.titulo);
  },
  alBorrar: (id) => {
    editor.olvidar(id);
    if (cancion?.id === id) cerrar();
  },
  alLeerManos: (meta) => leerManos(meta),
  alCambiarManos: (id) => {
    editor.olvidar(id);
    return recargarCancion(id);
  },
  abierta: () => cancion?.id,
});

/** Si es la canción puesta en la práctica, la vuelve a cargar con los datos nuevos. */
async function recargarCancion(id) {
  if (cancion?.id === id) abrir(await api(`/api/canciones/${id}`));
}

function ultimaPracticada() {
  try {
    return localStorage.getItem('pianoguia-ultima');
  } catch {
    return null;
  }
}

const inicioMenu = crearInicio({
  alAbrir: (id) => abrirPorId(id),
  alAnadir: () => {
    mostrarVista('biblioteca');
    $('enlace').focus();
  },
  alVerBiblioteca: () => mostrarVista('biblioteca'),
  alPracticar: (id, modo) => {
    if (modo) cambiar('modo', modo);
    abrirPorId(id);
  },
  ultima: ultimaPracticada,
});

function detectarTeclado() {
  mostrarVista('practica');
  calibrando = { grave: null };
  $('detectar').classList.add('marcado');
}

function probarSonido() {
  piano.activar();
  // El contexto de audio puede tardar un instante en arrancar la primera vez.
  setTimeout(() => [60, 64, 67, 72].forEach((p, i) => setTimeout(() => piano.pulsar(p, 90, 0.6), i * 140)), 60);
}

const panel = crearPanel({ alDetectar: detectarTeclado, alProbar: probarSonido, alCambiar: cambiar });
const conversion = crearConversion();

const VISTAS = {
  inicio: 'Inicio', biblioteca: 'Biblioteca', practica: 'Practica', editor: 'Editor', partitura: 'Partitura',
  ajustes: 'Ajustes',
};

function mostrarVista(nueva) {
  if (vista === 'editor' && nueva !== 'editor') {
    editor.ocultar();
    if (editor.hayCambios()) mensaje('El editor tiene cambios sin guardar.', true);
  }
  vista = nueva;
  ponerPestana(nueva); // antes de enseñarla: los dibujos miden con su tamaño
  for (const [clave, sufijo] of Object.entries(VISTAS)) {
    $(`vista${sufijo}`).hidden = clave !== nueva;
    $(`ir${sufijo}`).classList.toggle('activa', clave === nueva);
  }
  if (nueva !== 'practica') {
    reproducir(false);
    entrenador.pausar();
    calibrando = null;
    $('detectar').classList.remove('marcado');
  }
  conversion.compacto(['practica', 'editor', 'partitura', 'ajustes'].includes(nueva));
  if (nueva === 'practica') listarEnPractica().catch((e) => mensaje(e.message, true));
  if (nueva === 'biblioteca') gestor.recargar().catch((e) => avisoError(e.message));
  if (nueva === 'partitura') {
    partitura.mostrar();
    seguimiento.olvidar(); // allí se cambian el compás y el tempo
  }
  if (nueva === 'editor') editor.mostrar();
  if (nueva === 'ajustes') panel.mostrar();
  if (nueva === 'inicio') inicioMenu.mostrar();
  else inicioMenu.ocultar();
}

async function abrirPorId(id) {
  try {
    if (cancion?.id !== id) abrir(await api(`/api/canciones/${id}`));
    mostrarVista('practica');
  } catch (e) {
    mensaje(e.message, true);
    gestor.recargar().catch(() => {});
    if (vista === 'practica') listarEnPractica().catch(() => {}); // vuelve a marcar la que está puesta
  }
}

// ---------- Reloj de la canción ----------

function avanzar(dt, ahora) {
  const v = velocidad();
  const modo = modoActual();
  const sonido = sonidoActual();
  // Mientras suena el audio del vídeo manda su reloj.
  let nuevo = sonido === 'original' && !audio.paused && !audio.seeking
    ? audio.currentTime
    : tiempo + dt * v;

  if (modo === 'esperar') {
    esperando = false;
    // Se admite pulsar un poco antes de que la nota llegue abajo.
    while (iGrupo < grupos.length && nuevo >= grupos[iGrupo].t - margen() * v) {
      const grupo = grupos[iGrupo];
      if (pulsaciones.consumir(grupo.notas.map((n) => n.p), ahora)) {
        grupo.notas.forEach((n) => hechas.add(n));
        marcador.aciertos++;
        iGrupo++;
        continue;
      }
      if (nuevo >= grupo.t) {
        nuevo = grupo.t;
        esperando = true;
      }
      break;
    }
  }
  tiempo = nuevo;

  while (iAcomp < acompanamiento.length && acompanamiento[iAcomp].t <= tiempo) {
    const n = acompanamiento[iAcomp++];
    if (sonido === 'piano') piano.pulsar(n.p, n.v, n.d / v);
  }

  if (modo === 'tocar') {
    while (iPerdida < mias.length && mias[iPerdida].t < tiempo - (margen() + retraso()) * v) {
      if (!hechas.has(mias[iPerdida++])) marcador.fallos++;
    }
  }

  sincronizarAudio();

  if (leccion) {
    // El paso acaba cuando ya no puede llegar ninguna pulsación más.
    const tope = mias.length ? mias[mias.length - 1].t + (margen() + retraso()) * v + 0.05 : 0;
    if (!esperando && (modo !== 'esperar' || iGrupo >= grupos.length) && tiempo >= Math.max(leccion.fin, tope)) {
      reproducir(false);
      entrenador.terminado(marcador);
    }
  } else if (bucle.a !== null && bucle.b !== null) {
    const terminado = modo === 'esperar'
      ? tiempo >= bucle.b && (iGrupo >= grupos.length || grupos[iGrupo].t >= bucle.b)
      : tiempo >= bucle.b;
    if (terminado) saltar(bucle.a);
  } else if (tiempo >= cancion.duracion && !esperando) {
    reproducir(false);
  }
}

function sincronizarAudio() {
  // Se para un poco antes del final: darle a play a un audio acabado lo reinicia.
  const fin = Math.min(cancion.duracion, audio.duration || cancion.duracion) - 0.1;
  const debeSonar = sonando && sonidoActual() === 'original' && !esperando && tiempo >= 0 && tiempo < fin;
  if (!debeSonar) {
    if (!audio.paused) audio.pause();
    return;
  }
  audio.playbackRate = velocidad();
  if (audio.paused) {
    if (Math.abs(audio.currentTime - tiempo) > 0.05) audio.currentTime = tiempo;
    audio.play().catch(() => {});
  }
}

// ---------- Teclas del usuario ----------

function bajarTecla(p, fuerza = 80) {
  piano.activar();
  if (calibrando) return calibrar(p);
  const ahora = performance.now();
  pulsaciones.bajar(p, ahora);
  if (ajustes.eco) {
    piano.soltar(voces.get(p));
    porPedal.delete(voces.get(p));
    voces.set(p, piano.pulsar(p, fuerza));
  }
  if (!sonando) return;

  const v = velocidad();
  if (modoActual() === 'esperar') {
    const grupo = grupos[iGrupo];
    const cerca = grupo && (esperando || grupo.t - tiempo < 0.5 * v);
    // Un acorde "arpegiado" llega repartido en varios grupos muy seguidos.
    const delAcorde = () => grupos.slice(iGrupo, iGrupo + 8)
      .some((g) => g.t <= grupo.t + 0.15 && g.notas.some((n) => n.p === p));
    if (cerca && !delAcorde()) {
      marcador.fallos++;
      malas.add(p);
    }
  } else if (modoActual() === 'tocar') {
    let mejor = null;
    const cuando = tiempo - retraso() * v; // la pulsación, sin el retraso del equipo
    for (let i = primeraDesde(mias, cuando - margen() * v); i < mias.length && mias[i].t <= cuando + margen() * v; i++) {
      const n = mias[i];
      if (n.p === p && !hechas.has(n) && (!mejor || Math.abs(n.t - cuando) < Math.abs(mejor.t - cuando))) mejor = n;
    }
    if (mejor) {
      hechas.add(mejor);
      marcador.aciertos++;
    } else {
      marcador.fallos++;
      malas.add(p);
    }
  }
}

function soltarTecla(p) {
  pulsaciones.soltar(p);
  malas.delete(p);
  const voz = voces.get(p);
  voces.delete(p);
  if (pedal) porPedal.add(voz);
  else piano.soltar(voz);
}

function cambiarPedal(abajo) {
  pedal = abajo;
  if (!abajo) {
    porPedal.forEach((voz) => piano.soltar(voz));
    porPedal.clear();
  }
}

// ---------- MIDI ----------

function alMidi({ data }) {
  const [estado, a, b] = data;
  const tipo = estado & 0xf0;
  const canal = estado & 0x0f;
  const sirve = ajustes.canalMidi === 'todos' ? canal !== 9 : canal === Number(ajustes.canalMidi);
  if (tipo === 0x90 && b > 0) {
    $('monitorMidi').textContent = `${nombre(a)} (nota ${a}), fuerza ${b}, canal ${canal + 1}${sirve ? '' : ': ignorada'}`;
    if (!sirve) return;
    const p = Math.min(127, Math.max(0, a + 12 * ajustes.octava));
    pulsadasMidi.set(a, p);
    bajarTecla(p, b);
  } else if (tipo === 0x80 || tipo === 0x90) {
    if (!pulsadasMidi.has(a)) return;
    soltarTecla(pulsadasMidi.get(a));
    pulsadasMidi.delete(a);
  } else if (tipo === 0xb0 && a === 64 && sirve) cambiarPedal(b >= 64);
}

/** Suelta todo lo que venga del teclado: al cambiar de entrada podría quedarse sonando. */
function soltarMidi() {
  pulsadasMidi.forEach((p) => soltarTecla(p));
  pulsadasMidi.clear();
  cambiarPedal(false);
}

function estadoMidi(texto, conectado = false) {
  $('midiTexto').textContent = texto;
  $('inicioMidi').textContent = conectado ? `Conectado: ${texto}` : texto;
  $('midi').title = texto;
  $('midi').classList.toggle('conectado', conectado);
}

function listarEntradas(nombres) {
  const lista = document.querySelector('select[data-ajuste="entradaMidi"]');
  const elegida = ajustes.entradaMidi;
  const opciones = [new Option('Todas las entradas', ''), ...nombres.map((n) => new Option(n, n))];
  if (elegida && !nombres.includes(elegida)) opciones.push(new Option(`${elegida} (desconectado)`, elegida));
  lista.replaceChildren(...opciones);
  lista.value = elegida;
}

async function conectarMidi() {
  if (!navigator.requestMIDIAccess) return estadoMidi('Este navegador no tiene MIDI: usa Chrome o Edge');
  try {
    const acceso = await navigator.requestMIDIAccess();
    engancharMidi = () => {
      const conectadas = [...acceso.inputs.values()].filter((e) => e.state === 'connected');
      const elegida = ajustes.entradaMidi;
      const escuchadas = conectadas.filter((e) => !elegida || e.name === elegida);
      for (const entrada of conectadas) entrada.onmidimessage = escuchadas.includes(entrada) ? alMidi : null;
      listarEntradas(conectadas.map((e) => e.name));
      if (escuchadas.length) estadoMidi(escuchadas.map((e) => e.name).join(', '), true);
      else estadoMidi(elegida ? `No está conectado: ${elegida}` : 'Sin teclado MIDI: conéctalo por USB');
    };
    acceso.onstatechange = engancharMidi;
    engancharMidi();
  } catch {
    estadoMidi('Permiso MIDI denegado: actívalo en el candado de la barra');
  }
}

// ---------- Detectar el tamaño del teclado ----------

function ponerRango(min, max) {
  const valor = `${min}-${max}`;
  for (const lista of document.querySelectorAll('select[data-ajuste="rango"]')) {
    if (![...lista.options].some((o) => o.value === valor)) lista.add(new Option(`${nombre(min)} a ${nombre(max)}`, valor));
  }
}

function calibrar(p) {
  if (calibrando.grave === null) {
    calibrando.grave = p;
    return;
  }
  const min = esNegra(calibrando.grave) ? calibrando.grave - 1 : calibrando.grave;
  const max = esNegra(p) ? p + 1 : p;
  if (max - min < 12) return; // hace falta al menos una octava
  calibrando = null;
  $('detectar').classList.remove('marcado');
  ponerRango(min, max);
  cambiar('rango', `${min}-${max}`);
}

// ---------- Dibujo ----------

function teclas(ancho) {
  const [min, max] = rango();
  let blancas = 0;
  for (let p = min; p <= max; p++) if (!esNegra(p)) blancas++;
  const w = ancho / blancas;
  const mapa = new Map();
  let i = 0;
  for (let p = min; p <= max; p++) {
    if (esNegra(p)) mapa.set(p, { x: i * w - w * 0.3, w: w * 0.6, negra: true });
    else mapa.set(p, { x: i++ * w, w, negra: false });
  }
  return mapa;
}

function medidas() {
  const ancho = lienzo.clientWidth;
  const alto = lienzo.clientHeight;
  const [parte, maximo] = ALTO_TECLADO[ajustes.altoTeclado];
  const teclado = Math.min(Math.max(alto * parte, 80), maximo);
  // Debajo del teclado queda sitio para las palmas y las muñecas de las manos guía.
  const banda = ajustes.manosGuia && cancion ? Math.round(Math.min(Math.max(teclado * 0.9, 60), alto * 0.23)) : 0;
  return { ancho, alto, teclado, suelo: alto - teclado - banda };
}

/** Las notas que hay que pulsar ahora (o las siguientes). */
function queTocan() {
  if (!cancion) return [];
  if (modoActual() === 'esperar') return grupos[iGrupo]?.notas ?? [];
  const ahora = [];
  for (const n of mias) {
    if (n.t > tiempo) break;
    if (tiempo <= n.t + n.d) ahora.push(n);
  }
  return ahora;
}

function etiqueta(texto, x, y, tam, color) {
  g2d.fillStyle = color;
  g2d.font = `600 ${tam}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
  g2d.textAlign = 'center';
  g2d.fillText(texto, x, y);
}

function dibujar() {
  const { ancho, alto, teclado, suelo } = medidas();
  const escala = (window.devicePixelRatio || 1) * zoom(); // nítido también ampliado
  if (lienzo.width !== Math.round(ancho * escala) || lienzo.height !== Math.round(alto * escala)) {
    lienzo.width = Math.round(ancho * escala);
    lienzo.height = Math.round(alto * escala);
  }
  g2d.setTransform(escala, 0, 0, escala, 0, 0);
  g2d.clearRect(0, 0, ancho, alto);

  const mapa = teclas(ancho);
  const pps = suelo / ajustes.segundosVista;
  const tocan = queTocan();
  const meta = new Map(tocan.map((n) => [n.p, n.m])); // tecla -> mano
  // En «esperar», lo que aún tarda se ve apagado.
  const lejana = modoActual() === 'esperar' && grupos[iGrupo]?.t - tiempo > 0.8;
  // Con la partitura, encima del teclado va ella en lugar de las notas que caen.
  const seguir = ajustes.seguir === 'partitura' && !!cancion;
  seguimiento.mostrar(seguir);
  const tema = TEMAS[ajustes.tema];
  const color = { D: [ajustes.colorDer, oscurecer(ajustes.colorDer)], I: [ajustes.colorIzq, oscurecer(ajustes.colorIzq)] };
  const rotulo = { D: textoSobre(ajustes.colorDer), I: textoSobre(ajustes.colorIzq) };

  // Guías verticales en cada Do.
  g2d.fillStyle = tema.guia;
  for (const [p, k] of mapa) if (!seguir && p % 12 === 0) g2d.fillRect(k.x, 0, 1, suelo);

  // Notas que caen.
  g2d.save();
  g2d.beginPath();
  g2d.rect(0, 0, ancho, suelo);
  g2d.clip();
  for (const n of seguir ? [] : notas) {
    if (n.t > tiempo + ajustes.segundosVista) break;
    if (n.t + n.d < tiempo - 0.1) continue;
    const k = mapa.get(n.p);
    if (!k) continue;
    const abajo = suelo - (n.t - tiempo) * pps;
    const h = Math.max(n.d * pps - 2, 8);
    const esMia = manoActual() === 'ambas' || n.m === manoActual();
    g2d.globalAlpha = esMia ? (hechas.has(n) ? 0.45 : 1) : 0.22;
    g2d.fillStyle = color[n.m][k.negra ? 1 : 0];
    g2d.beginPath();
    g2d.roundRect(k.x + 1, abajo - h, k.w - 2, h, ajustes.formaNotas === 'redondas' ? 4 : 0);
    g2d.fill();
    if (ajustes.nombresNotas && esMia && h > 18 && k.w > 14) {
      etiqueta(nombre(n.p, false), k.x + k.w / 2, abajo - 5, Math.min(12, k.w * 0.55), rotulo[n.m]);
    }
  }
  g2d.restore();
  g2d.globalAlpha = 1;

  // Zona del trozo que se repite y línea de pulsación.
  g2d.fillStyle = esperando ? '#e8a93a' : tema.linea;
  g2d.fillRect(0, suelo - 2, ancho, 3);

  const latido = ajustes.animaciones ? 0.75 + 0.25 * Math.sin(performance.now() / 160) : 1;
  g2d.fillStyle = tema.base;
  g2d.fillRect(0, suelo + 1, ancho, teclado);
  for (const negras of [false, true]) {
    for (const [p, k] of mapa) {
      if (k.negra !== negras) continue;
      const h = negras ? teclado * 0.62 : teclado;
      const abajo = pulsaciones.estaAbajo(p);
      const mano = meta.get(p);

      let relleno = negras ? tema.negra : tema.blanca;
      if (mano) relleno = color[mano][0];
      if (abajo) relleno = malas.has(p) ? '#e5606b' : mano ? '#4cc38a' : '#a7b1cc';

      // Late mientras se espera; se ve apagada si la nota aún tarda.
      g2d.fillStyle = relleno;
      g2d.globalAlpha = mano && !abajo ? (esperando ? latido : lejana ? 0.45 : 1) : 1;
      g2d.beginPath();
      g2d.roundRect(k.x + 0.5, suelo + 1, k.w - 1, h - 2, [0, 0, 4, 4]);
      g2d.fill();
      g2d.globalAlpha = 1;

      const centro = k.x + k.w / 2;
      if (!ajustes.nombresTeclas) continue;
      if (mano) {
        etiqueta(nombre(p, false), centro, suelo + h - 10, Math.max(9, Math.min(15, k.w * 0.6)), rotulo[mano]);
      } else if (p % 12 === 0 && k.w > 11) {
        etiqueta(nombre(p), centro, suelo + h - 8, Math.min(11, k.w * 0.45), tema.rotulo);
      }
    }
  }
  if (ajustes.manosGuia && cancion && !calibrando) dibujarManos(mapa, { ancho, alto, teclado, suelo }, latido);
  if (seguir) seguimiento.dibujar(tiempo, suelo - 4, tocan, lejana);
}

/** Las manos translúcidas, donde toca tenerlas en este momento. */
function dibujarManos(mapa, medida, latido) {
  const [primera, blanca] = [...mapa].find(([, k]) => !k.negra);
  const x = (u) => blanca.x + blanca.w / 2 + (u - posicion(primera)) * blanca.w;
  const manos = [['I', ajustes.colorIzq], ['D', ajustes.colorDer]]
    .map(([mano, color]) => ({ mano, color, dedos: poseEn(guia[mano], tiempo) }))
    .filter((m) => m.dedos);
  fantasma.dibujar(g2d, manos, { ...medida, x, w: blanca.w }, {
    pulsada: (p) => pulsaciones.estaAbajo(p), esperando, latido,
  });
}

let ultimaPista = '';

function pintarPista() {
  let html = '';
  if (calibrando) {
    html = calibrando.grave === null
      ? 'Pulsa la tecla más grave (izquierda del todo)'
      : 'Ahora la más aguda (derecha del todo)';
  } else if (cancion && modoActual() !== 'escuchar') {
    const grupo = grupos[primeraDesde(grupos, tiempo - 0.01)];
    const siguiente = modoActual() === 'esperar' ? grupos[iGrupo] : grupo;
    if (siguiente) {
      const partes = ['I', 'D']
        .map((m) => [m, siguiente.notas.filter((n) => n.m === m).map((n) => nombre(n.p)).join(' · ')])
        .filter(([, texto]) => texto)
        .map(([m, texto]) => `<span class="${m}">${texto}</span>`);
      html = `<small>${esperando ? 'Pulsa' : 'Siguiente'}</small>${partes.join('<span class="mas">+</span>')}`;
    } else {
      html = leccion ? '' : 'Canción terminada';
    }
  }
  if (html !== ultimaPista) {
    ultimaPista = html;
    $('pista').innerHTML = html; // solo contiene nombres de notas y textos fijos
  }
}

function pintarEstado() {
  if (!cancion) return;
  $('reloj').textContent = minSeg(tiempo);
  if (document.activeElement !== $('barra')) $('barra').value = tiempo;
  const { aciertos, fallos } = marcador;
  const total = aciertos + fallos;
  $('marcador').textContent = total && ajustes.verMarcador && modoActual() !== 'escuchar'
    ? `Aciertos ${aciertos} · Fallos ${fallos} · ${Math.round((100 * aciertos) / total)}%`
    : '';
}

let anterior = performance.now();

function cuadro(ahora) {
  const dt = Math.min(Math.max(ahora - anterior, 0) / 1000, 0.1);
  anterior = ahora;
  if (sonando) avanzar(dt, ahora);
  if (vista === 'practica') {
    dibujar();
    pintarPista();
    pintarEstado();
  }
  requestAnimationFrame(cuadro);
}

// ---------- Cargar canciones ----------

/** Franja roja con lo que ha fallado; sin texto, se quita. */
function avisoError(texto) {
  $('trabajo').hidden = !texto;
  $('trabajoTexto').textContent = texto;
}

async function pedirCancion(url) {
  $('cargar').disabled = true;
  const antes = gestor.ids();
  const carpeta = gestor.carpetaActual();
  try {
    avisoError('');
    let trabajo = await api('/api/canciones', { metodo: 'POST', datos: { url, dispositivo: ajustes.convertirCon } });
    // Una canción que ya estaba hecha se abre sin enseñar el progreso.
    const convertida = trabajo.estado !== 'listo';
    if (convertida) conversion.empezar();
    let titulo = null;
    while (trabajo.estado !== 'listo') {
      if (trabajo.estado === 'error') throw new Error(trabajo.error);
      titulo = trabajo.titulo ?? titulo;
      conversion.actualizar(trabajo);
      await new Promise((r) => setTimeout(r, 500));
      trabajo = await api(`/api/trabajos/${trabajo.id}`);
    }
    if (convertida) await conversion.terminar(titulo, trabajo.manos);
    // Una canción nueva se guarda en la carpeta que se estaba viendo.
    if (carpeta && !antes.has(trabajo.id)) {
      await api(`/api/canciones/${trabajo.id}`, { metodo: 'PATCH', datos: { carpeta } })
        .catch((e) => mensaje(e.message, true));
    }
    $('enlace').value = '';
    await gestor.recargar();
    // Solo se abre sola si el usuario sigue esperando en la biblioteca.
    if (vista === 'biblioteca' && !$('dialogo').open) await abrirPorId(trabajo.id);
    else {
      mensaje('Canción añadida a la biblioteca');
      if (vista === 'inicio') inicioMenu.mostrar();
      if (vista === 'practica') listarEnPractica().catch(() => {});
    }
  } catch (e) {
    conversion.ocultar();
    avisoError(e.message);
  } finally {
    $('cargar').disabled = false;
  }
}

/** Mira en el vídeo las manos de una canción que ya estaba en la biblioteca. */
async function leerManos({ id, titulo }) {
  if ($('cargar').disabled) {
    mensaje('Espera a que termine la conversión que está en marcha.', true);
    return;
  }
  $('cargar').disabled = true;
  try {
    avisoError('');
    let trabajo = await api(`/api/manos/${id}`, { metodo: 'POST', datos: {} });
    conversion.empezar({ soloManos: true });
    while (trabajo.estado !== 'listo') {
      if (trabajo.estado === 'error') throw new Error(trabajo.error);
      conversion.actualizar({ ...trabajo, titulo });
      await new Promise((r) => setTimeout(r, 500));
      trabajo = await api(`/api/trabajos/${id}`);
    }
    await conversion.terminar(titulo, trabajo.manos);
    editor.olvidar(id);
    await recargarCancion(id);
    await gestor.recargar();
  } catch (e) {
    conversion.ocultar();
    avisoError(e.message);
  } finally {
    $('cargar').disabled = false;
  }
}

// ---------- Controles ----------

function cambiar(clave, valor) {
  if (clave === 'octava' || clave === 'canalMidi') soltarMidi();
  ajustes[clave] = valor;
  guardar();
  reflejar(clave);
  if (['modo', 'mano', 'nivel', 'rango'].includes(clave)) {
    volverARepartir(clave);
  }
  aplicarAjuste(clave);
  panel.repintar();
}

/** Tras cambiar qué se toca: vuelve a repartir las notas o rehace la lección. */
function volverARepartir(clave) {
  marcador = { aciertos: 0, fallos: 0 };
  // Cambiar de modo o de nivel cambia la lección; el resto solo cambia las notas.
  if (clave === 'modo' || clave === 'nivel') {
    reproducir(false);
    if (entrenar()) return;
  }
  preparar();
  saltar(leccion ? leccion.desde - ENTRADA : tiempo);
}

/** Efectos que no salen solos al volver a dibujar. */
function aplicarAjuste(clave) {
  if (['tema', 'acento', 'colorDer', 'colorIzq', 'portada', ...CLAVES_TAMANO].includes(clave)) aplicarEstilo();
  if (clave === 'volumenPiano') piano.ponerVolumen(ajustes.volumenPiano / 100);
  if (clave === 'volumenVideo') audio.volume = ajustes.volumenVideo / 100;
  if (clave === 'sonido') {
    piano.callar();
    verTimbre();
  }
  if (clave === 'timbre') {
    piano.callar();
    piano.ponerTimbre(ajustes.timbre);
    if (!sonando) probarSonido(); // para oír cómo es el que se acaba de elegir
  }
  if (clave === 'cifrado') ultimaPista = null;
  if (clave === 'entradaMidi') {
    soltarMidi();
    engancharMidi?.();
  }
  if (clave === 'eco' && !ajustes.eco) {
    voces.forEach((voz) => piano.soltar(voz));
    voces.clear();
  }
}

/** El tipo de piano solo se elige cuando la canción suena con el piano del PC. */
function verTimbre() {
  $('ajusteTimbre').hidden = ajustes.sonido !== 'piano';
}

function pintarBucle() {
  $('marcaA').classList.toggle('marcado', bucle.a !== null);
  $('marcaB').classList.toggle('marcado', bucle.b !== null);
  $('marcaA').textContent = bucle.a === null ? 'A' : `A ${minSeg(bucle.a)}`;
  $('marcaB').textContent = bucle.b === null ? 'B' : `B ${minSeg(bucle.b)}`;
  $('sinBucle').hidden = bucle.a === null && bucle.b === null;
}

function conectarControles() {
  aplicarEstilo();
  piano.ponerVolumen(ajustes.volumenPiano / 100);
  piano.ponerTimbre(ajustes.timbre);
  verTimbre();
  audio.volume = ajustes.volumenVideo / 100;
  ponerRango(...rango());
  listarEntradas([]);
  reflejar();
  enlazar(cambiar);

  $('formulario').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('enlace').value.trim();
    if (url) pedirCancion(url);
  });
  $('irInicio').addEventListener('click', () => mostrarVista('inicio'));
  document.querySelector('.marca').addEventListener('click', () => mostrarVista('inicio'));
  $('irBiblioteca').addEventListener('click', () => mostrarVista('biblioteca'));
  $('irPractica').addEventListener('click', () => mostrarVista('practica'));
  $('irEditor').addEventListener('click', () => mostrarVista('editor'));
  $('irPartitura').addEventListener('click', () => mostrarVista('partitura'));
  $('irAjustes').addEventListener('click', () => mostrarVista('ajustes'));
  $('elegir').addEventListener('click', () => mostrarVista('biblioteca'));
  $('practicaCancion').addEventListener('change', (e) => {
    e.target.blur(); // con el foco puesto, las teclas del PC cambiarían de canción
    if (e.target.value) abrirPorId(e.target.value);
  });
  $('partituraElegir').addEventListener('click', () => mostrarVista('biblioteca'));
  $('trabajoCerrar').addEventListener('click', () => avisoError(''));

  $('reproducir').addEventListener('click', () => reproducir(!sonando));
  $('reiniciar').addEventListener('click', reiniciar);
  $('barra').addEventListener('input', (e) => saltar(Number(e.target.value)));
  $('barra').addEventListener('change', (e) => e.target.blur());
  $('marcaA').addEventListener('click', () => {
    bucle.a = Math.max(tiempo - 0.05, inicio());
    if (bucle.b !== null && bucle.b <= bucle.a) bucle.b = null;
    pintarBucle();
  });
  $('marcaB').addEventListener('click', () => {
    if (tiempo <= (bucle.a ?? 0) + 0.5) return;
    bucle.a ??= Math.max(inicio(), 0);
    bucle.b = tiempo + 0.05;
    pintarBucle();
  });
  $('sinBucle').addEventListener('click', () => {
    bucle = { a: null, b: null };
    pintarBucle();
  });
  $('detectar').addEventListener('click', (e) => {
    calibrando = calibrando ? null : { grave: null };
    e.currentTarget.classList.toggle('marcado', !!calibrando);
  });
  $('pasoAnterior').addEventListener('click', () => entrenador.anterior());
  $('pasoSiguiente').addEventListener('click', () => entrenador.saltar());


  // Sin teclado MIDI: se puede probar con el ratón o con las teclas del PC.
  let conRaton = null;
  lienzo.addEventListener('pointerdown', (e) => {
    const { ancho, teclado, suelo } = medidas();
    // Del punto de la pantalla a las medidas del lienzo, que no cambian al ampliar.
    const caja = lienzo.getBoundingClientRect();
    const x = (e.clientX - caja.left) * (ancho / caja.width);
    const y = (e.clientY - caja.top) * (lienzo.clientHeight / caja.height);
    if (y < suelo) return;
    const dentro = [...teclas(ancho)].filter(([, k]) =>
      x >= k.x && x < k.x + k.w && y < suelo + (k.negra ? teclado * 0.62 : teclado));
    const elegida = dentro.find(([, k]) => k.negra) ?? dentro[0];
    if (!elegida) return;
    conRaton = elegida[0];
    bajarTecla(conRaton);
  });
  window.addEventListener('pointerup', () => {
    if (conRaton !== null) soltarTecla(conRaton);
    conRaton = null;
  });

  const FILA = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK'];
  let octava = 60;
  const delPc = new Map();
  window.addEventListener('keydown', (e) => {
    if (vista !== 'practica' || $('dialogo').open) return;
    if (e.target.matches('input[type="text"], select') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) reproducir(!sonando);
    } else if (e.code === 'Enter' && !e.target.matches('button') && entrenador.tarjetaVisible()) {
      if (!e.repeat) entrenador.seguir();
    } else if (e.code === 'Escape') entrenador.pausar();
    else if (e.code === 'KeyZ') octava = Math.max(octava - 12, 24);
    else if (e.code === 'KeyX') octava = Math.min(octava + 12, 96);
    else if (FILA.includes(e.code) && !e.repeat) {
      delPc.set(e.code, octava + FILA.indexOf(e.code));
      bajarTecla(delPc.get(e.code));
    }
  });
  window.addEventListener('keyup', (e) => {
    if (delPc.has(e.code)) soltarTecla(delPc.get(e.code));
    delPc.delete(e.code);
  });
  // Sin foco en los botones, la barra espaciadora siempre es «empezar / pausa».
  for (const boton of document.querySelectorAll('#vistaPractica button, .pestanas button')) {
    boton.addEventListener('click', () => boton.blur());
  }
}

// ---------- Salir ----------

/**
 * Al pulsar Salir en el icono del programa, la pestaña se cierra. Esta espera es
 * además lo que le dice al programa que la pestaña sigue abierta: al cerrarla, se apaga.
 */
async function esperarSalida() {
  let aviso = {};
  while (!aviso.salir) {
    try {
      aviso = await api('/api/salida');
    } catch {
      await new Promise((r) => setTimeout(r, 3000)); // el programa no está en marcha
    }
  }
  reproducir(false);
  if (aviso.desinstalado) return avisoDesinstalado(aviso.conservar); // la pestaña se queda, para explicarlo
  window.close();
  // El navegador solo deja cerrar las pestañas que abrió el programa: en las demás se avisa.
  setTimeout(() => { $('cerrado').hidden = false; }, 300);
}

conectarControles();
conectarMidi();
esperarSalida();
const ultima = ajustes.alAbrir === 'practica' ? ultimaPracticada() : null;
if (ultima) abrirPorId(ultima);
else mostrarVista(ajustes.alAbrir);
requestAnimationFrame(cuadro);
