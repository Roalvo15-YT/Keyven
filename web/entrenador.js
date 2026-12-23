// La lección en pantalla: qué paso toca, la tarjeta con el resultado y el mapa de fragmentos.
import {
  PASOS, escribirProgreso, evaluar, leerProgreso, siguienteVelocidad, tituloSeccion,
} from './entrenamiento.js';
import { crear } from './ui.js';

const $ = (id) => document.getElementById(id);
const ESPERA = 3; // segundos antes de seguir solo, para no tener que soltar el teclado

/**
 * cargar(paso) deja la práctica preparada con {modo, mano, velocidad, desde, hasta, fin};
 * empezar() la arranca, detener() la para y guardar(progreso) lo anota en la canción.
 */
export function crearEntrenador({ cargar, empezar, detener, guardar }) {
  let plan = null;
  let hechos = [];
  let actual = 0; // paso en el que se está
  let velocidad = 100;
  let suspensos = 0; // intentos fallidos seguidos de este paso
  let reloj = null; // para seguir solo
  let principal = null; // lo que hace el botón destacado de la tarjeta

  const pasoActual = () => PASOS[plan.pasos[actual].clave];
  const seccionActual = () => plan.secciones[plan.pasos[actual].seccion];

  // ---------- Tarjeta ----------

  function pararCuenta() {
    clearTimeout(reloj);
    reloj = null;
    $('tarjetaCuenta').hidden = true;
    $('tarjetaPausa')?.remove();
  }

  function ocultarTarjeta() {
    pararCuenta();
    principal = null;
    $('tarjeta').hidden = true;
  }

  /** `botones` es [[texto, acción]]; el primero es el destacado. Con `sola` se sigue al cabo de un rato. */
  function ensenar(titulo, texto, botones, { sola = false } = {}) {
    pararCuenta();
    $('tarjetaTitulo').textContent = titulo;
    $('tarjetaTexto').textContent = texto;
    const boton = (rotulo, accion, clase) => {
      const b = crear('button', { type: 'button', class: `boton ${clase}` }, rotulo);
      b.addEventListener('click', () => {
        b.blur(); // con el foco puesto, la barra espaciadora volvería a pulsarlo
        accion();
      });
      return b;
    };
    $('tarjetaBotones').replaceChildren(...botones.map(([rotulo, accion], i) => boton(rotulo, accion, i ? '' : 'primario')));
    principal = botones[0][1];
    $('tarjeta').hidden = false;
    if (!sola) return;
    const pausa = boton('Pausa', pararCuenta, 'fantasma');
    pausa.id = 'tarjetaPausa';
    $('tarjetaBotones').append(pausa);
    const barra = crear('i', { style: `animation-duration: ${ESPERA}s` });
    $('tarjetaCuenta').replaceChildren(barra);
    $('tarjetaCuenta').hidden = false;
    reloj = setTimeout(() => principal?.(), ESPERA * 1000);
  }

  // ---------- Moverse por la lección ----------

  /** Deja puesto el paso actual, con la velocidad que lleve. */
  function poner() {
    ocultarTarjeta();
    const { modo, mano } = pasoActual();
    const { desde, hasta, fin } = seccionActual();
    cargar({ modo, mano, velocidad, desde, hasta, fin });
    pintar();
  }

  function colocar(i) {
    actual = Math.min(Math.max(i, 0), plan.pasos.length - 1);
    velocidad = pasoActual().velocidad;
    suspensos = 0;
    poner();
  }

  function intentar() {
    poner();
    empezar();
  }

  function comenzar(i) {
    colocar(i);
    empezar();
  }

  /** Va a una sección: a lo primero que le falte o, si ya se sabe, al principio. */
  function irASeccion(seccion) {
    detener();
    colocar(seccion.pasos.find((i) => !hechos[i]) ?? seccion.pasos[0]);
  }

  // ---------- Resultado de un paso ----------

  function superado(titulo, texto) {
    hechos[actual] = true;
    suspensos = 0;
    guardar(escribirProgreso(hechos));
    pintar();
    const siguiente = actual + 1;
    if (siguiente >= plan.pasos.length) {
      const pendientes = hechos.filter((h) => !h).length;
      ensenar(
        pendientes ? 'Has llegado al final' : 'Canción aprendida',
        pendientes ? `${texto} Te quedan ${pendientes} pasos que saltaste.` : `${texto} Ya la sabes tocar entera.`,
        pendientes
          ? [['Hacer los que faltan', () => comenzar(hechos.indexOf(false))], ['Repetir', intentar]]
          : [['Tocarla otra vez', intentar], ['Empezar de cero', reiniciarTodo]],
      );
      return;
    }
    const nueva = plan.pasos[siguiente].seccion !== plan.pasos[actual].seccion;
    const despues = nueva
      ? tituloSeccion(plan, plan.secciones[plan.pasos[siguiente].seccion])
      : PASOS[plan.pasos[siguiente].clave].nombre;
    ensenar(titulo, `${texto} Ahora: ${despues}.`, [
      ['Seguir', () => comenzar(siguiente)],
      ['Repetir', intentar],
    ], { sola: true });
  }

  /** Se ha llegado al final del paso con este marcador. */
  function terminado(marcador) {
    if (!plan) return;
    const paso = pasoActual();
    if (paso.modo === 'escuchar') {
      superado('Ahora tú', 'Ya sabes cómo suena.');
      return;
    }
    const { precision, minimo, aprobado } = evaluar(paso.modo, marcador);
    const meta = paso.velocidad;
    if (aprobado && velocidad >= meta) {
      const completa = seccionActual().pasos.every((i) => i === actual || hechos[i]);
      superado(completa ? `${tituloSeccion(plan, seccionActual())}: hecho` : 'Muy bien', `${precision} % de aciertos.`);
      return;
    }
    suspensos = aprobado ? 0 : suspensos + 1;
    const antes = velocidad;
    velocidad = siguienteVelocidad(velocidad, meta, aprobado, suspensos);
    pintar();
    if (aprobado) {
      ensenar('Bien', `${precision} % de aciertos. Ahora un poco más rápido: al ${velocidad} %.`, [
        ['Seguir', intentar],
      ], { sola: true });
      return;
    }
    const botones = [['Repetir', intentar]];
    const escuchar = seccionActual().pasos.find((i) => plan.pasos[i].clave === 'escuchar');
    if (suspensos >= 2 && escuchar !== undefined) botones.push(['Escuchar otra vez', () => comenzar(escuchar)]);
    botones.push(['Saltar', () => colocar(actual + 1)]);
    ensenar(
      'Casi',
      `${precision} % de aciertos y hacen falta ${minimo} %.${velocidad < antes ? ` Vamos más despacio: al ${velocidad} %.` : ''}`,
      botones,
      { sola: true },
    );
  }

  // ---------- Cabecera y mapa ----------

  function pintar() {
    const paso = pasoActual();
    const seccion = seccionActual();
    const lenta = paso.modo === 'tocar' ? ` al ${velocidad} %` : '';
    $('leccionTitulo').textContent = `${tituloSeccion(plan, seccion)} · ${paso.nombre}${lenta}`;
    $('leccionAyuda').textContent = paso.ayuda;

    $('leccionPasos').replaceChildren(...seccion.pasos.map((i) => {
      const b = crear('button', { type: 'button' }, PASOS[plan.pasos[i].clave].nombre);
      b.classList.toggle('hecho', hechos[i]);
      b.classList.toggle('actual', i === actual);
      b.addEventListener('click', () => {
        b.blur();
        detener();
        colocar(i);
      });
      return crear('li', {}, b);
    }));

    const elementos = plan.secciones
      .filter((s) => s.tipo !== 'union')
      .map((s) => {
        const entera = s.tipo === 'completa';
        const rotulo = entera ? 'Todo' : String(s.primero + 1);
        const b = crear('button', { type: 'button', title: tituloSeccion(plan, s) }, rotulo);
        const avance = (100 * s.pasos.filter((i) => hechos[i]).length) / s.pasos.length;
        b.style.setProperty('--avance', `${avance}%`);
        // Estando en una unión se marcan los dos fragmentos que une.
        const aqui = seccion.tipo === 'completa'
          ? entera
          : !entera && s.primero >= seccion.primero && s.primero <= seccion.ultimo;
        b.classList.toggle('actual', aqui);
        b.addEventListener('click', () => {
          b.blur();
          irASeccion(s);
        });
        return crear('li', entera ? { class: 'entera' } : {}, b);
      });
    $('fragmentos').replaceChildren(...elementos);
    $('fragmentos').querySelector('.actual')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---------- Entrar y salir ----------

  function reiniciarTodo() {
    hechos = hechos.map(() => false);
    guardar(escribirProgreso(hechos));
    colocar(0);
    bienvenida();
  }

  function bienvenida() {
    const avanzado = hechos.some(Boolean);
    const sabida = hechos.every(Boolean);
    if (sabida) {
      ensenar('Ya te sabes esta canción', 'Puedes repasar el fragmento que quieras o empezar de nuevo.', [
        ['Tocarla entera', () => comenzar(plan.secciones.at(-1).pasos.at(-1))],
        ['Empezar de cero', reiniciarTodo],
      ]);
    } else if (avanzado) {
      ensenar('Seguimos donde lo dejaste', `Te toca: ${tituloSeccion(plan, seccionActual())}, ${pasoActual().nombre.toLowerCase()}.`, [
        ['Continuar', intentar],
        ['Empezar de cero', reiniciarTodo],
      ]);
    } else {
      const trozos = plan.fragmentos === 1 ? 'en un solo fragmento' : `en ${plan.fragmentos} fragmentos`;
      ensenar(
        'Vamos a aprender esta canción',
        `Está partida ${trozos}. En cada uno: la escuchas, tocas cada mano, las juntas y coges la velocidad.`,
        [['Empezar', intentar]],
      );
    }
  }

  return {
    activar(nuevo, progreso) {
      plan = nuevo;
      hechos = leerProgreso(progreso, plan.pasos.length);
      const pendiente = hechos.indexOf(false);
      colocar(pendiente < 0 ? plan.secciones.at(-1).pasos.at(-1) : pendiente);
      bienvenida();
    },
    desactivar() {
      plan = null;
      ocultarTarjeta();
    },
    terminado,
    /** Deja de seguir solo (al cambiar de pestaña o pulsar Escape). */
    pausar: pararCuenta,
    ocultarTarjeta,
    tarjetaVisible: () => principal !== null,
    seguir: () => principal?.(),
    anterior() {
      detener();
      colocar(actual - 1);
    },
    saltar() {
      detener();
      colocar(actual + 1);
    },
  };
}
