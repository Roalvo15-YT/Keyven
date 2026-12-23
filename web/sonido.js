// Pianos sintetizados con Web Audio: no hace falta descargar muestras.

/**
 * Los tipos de piano. Cada parcial es [múltiplo de la frecuencia, peso,
 * cuánto aguanta respecto a la nota (1 = igual), forma de onda, desafinado en cents].
 * `caida` alarga o acorta la nota, `brillo` es el corte del filtro en múltiplos de la
 * frecuencia y `suelta` lo que tarda en apagarse al levantar el dedo.
 */
export const TIMBRES = {
  clasico: {
    parciales: [[1, 1, 1, 'triangle'], [2, 0.35], [3, 0.12]],
    ataque: 0.006, caida: 1, brillo: 8, suelta: 0.07, volumen: 1, martillo: true,
  },
  cola: {     // dos cuerdas casi iguales, muchos armónicos que se van apagando y cola larga
    parciales: [[1, 0.8, 1, 'triangle'], [1, 0.45, 1, 'sine', 3], [2.001, 0.42, 0.7], [3.004, 0.24, 0.45],
      [4.01, 0.14, 0.3], [5.02, 0.08, 0.2]],
    ataque: 0.004, caida: 1.8, brillo: 12, apagado: 3.5, suelta: 0.14, volumen: 0.77, martillo: true,
  },
  suave: {    // fieltro: entra despacio y sin agudos
    parciales: [[1, 1, 1, 'sine'], [1, 0.35, 1, 'triangle', -4], [2, 0.14, 0.6], [3, 0.04, 0.4]],
    ataque: 0.03, caida: 1.5, brillo: 2.6, suelta: 0.22, volumen: 0.68, martillo: true,
  },
  taberna: {  // cuerdas desafinadas entre sí, como en un salón del oeste
    parciales: [[1, 0.6, 1, 'triangle', -13], [1, 0.6, 1, 'triangle', 14], [2, 0.3, 0.7, 'sine', 11],
      [3, 0.16, 0.5, 'sine', -9], [4, 0.09, 0.3, 'sine', 7]],
    ataque: 0.003, caida: 0.8, brillo: 10, suelta: 0.08, volumen: 1.3, martillo: true,
  },
  electrico: {  // síntesis FM: una onda modula a otra, con un chasquido de lengüeta
    parciales: [[1, 1, 1, 'sine'], [1, 0.3, 1, 'sine', 5], [14, 0.05, 0.05]],
    fm: { razon: 1, indice: 1.7, caida: 0.35, resto: 0.25 },
    ataque: 0.004, caida: 1.6, brillo: 10, suelta: 0.1, volumen: 0.9,
  },
  clavecin: {   // cuerda pellizcada: brillante, seca y sin graves de más
    parciales: [[1, 0.5, 1, 'sawtooth'], [2, 0.35, 0.8, 'sawtooth', 3], [4, 0.12, 0.5, 'square']],
    ataque: 0.002, caida: 0.6, brillo: 16, corteGraves: 1.1, suelta: 0.035, volumen: 2.1,
  },
  juguete: {    // varillas metálicas: armónicos que no son múltiplos enteros
    parciales: [[1, 1, 1, 'sine'], [2.76, 0.4, 0.35], [5.4, 0.2, 0.15], [8.93, 0.08, 0.08]],
    ataque: 0.001, caida: 0.65, brillo: 20, suelta: 0.12, volumen: 0.95,
  },
};

const AGUDO_MAXIMO = 16000; // Hz: por encima no merece la pena generar parciales
const DO5 = 440 * 2 ** ((72 - 69) / 12); // de aquí para arriba las notas se suavizan

const ruidos = new WeakMap();

/** El golpe del macillo: un soplo de ruido muy corto. */
function macillo(ctx, destino, f, fuerza, ahora) {
  let ruido = ruidos.get(ctx);
  if (!ruido) {
    ruido = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
    const datos = ruido.getChannelData(0);
    let azar = 1;
    for (let i = 0; i < datos.length; i++) {
      azar = (azar * 16807) % 2147483647;
      datos[i] = (azar / 1073741823.5 - 1) * Math.exp(-i / (ctx.sampleRate * 0.005));
    }
    ruidos.set(ctx, ruido);
  }
  const golpe = ctx.createBufferSource();
  golpe.buffer = ruido;
  const apagado = ctx.createBiquadFilter();
  apagado.type = 'lowpass';
  apagado.frequency.value = Math.min(f * 1.5, 2800);
  const g = ctx.createGain();
  g.gain.value = fuerza;
  golpe.connect(apagado).connect(g).connect(destino);
  golpe.start(ahora);
}

/** Monta una nota en `ctx`, conectada a `destino`. Devuelve su volumen y sus osciladores. */
export function crearVoz(ctx, destino, timbre, p, fuerza, ahora) {
  const t = TIMBRES[timbre] ?? TIMBRES.clasico;
  const f = 440 * 2 ** ((p - 69) / 12);
  // En los agudos el oído es mucho más sensible y un piano de verdad apenas tiene armónicos:
  // cuanto más aguda la nota, más floja, más corta y más redonda. `agudo` va de 0 (Do5) a 1 (Do7).
  const agudo = Math.min(1, Math.max(0, Math.log2(f / DO5) / 2));
  const alto = Math.min(1, DO5 / f);
  const caida = (p < 48 ? 1.2 : p < 72 ? 0.8 : 0.45) * t.caida * alto ** 0.45;
  const techo = 9000 - 4800 * agudo;
  const osciladores = [];

  const volumen = ctx.createGain();
  const filtro = ctx.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.frequency.value = Math.min(f * t.brillo, techo);
  if (t.apagado) {
    // El golpe del macillo suena brillante y enseguida se suaviza.
    filtro.frequency.setValueAtTime(Math.min(f * t.brillo * (0.5 + fuerza / 127), techo + 3000 * (1 - agudo)), ahora);
    filtro.frequency.setTargetAtTime(Math.min(f * t.apagado, techo), ahora, 0.4);
  }
  filtro.connect(volumen);
  if (t.corteGraves) {
    const sinGraves = ctx.createBiquadFilter();
    sinGraves.type = 'highpass';
    sinGraves.frequency.value = f * t.corteGraves * (1 - 0.75 * agudo);
    volumen.connect(sinGraves).connect(destino);
  } else {
    volumen.connect(destino);
  }

  const amplitud = (0.05 + (fuerza / 127) * 0.22) * t.volumen * alto ** 0.55;
  volumen.gain.setValueAtTime(0, ahora);
  volumen.gain.linearRampToValueAtTime(amplitud, ahora + t.ataque);
  volumen.gain.setTargetAtTime(0, ahora + t.ataque, caida);
  if (t.martillo && agudo) macillo(ctx, destino, f, amplitud * 0.9 * agudo, ahora);

  const oscilador = (frecuencia, forma, cents, hacia) => {
    const o = ctx.createOscillator();
    o.type = forma;
    o.frequency.value = frecuencia;
    o.detune.value = cents * alto; // en cents, el batido se aceleraría al subir
    o.connect(hacia);
    o.start(ahora);
    o.stop(ahora + 6);
    osciladores.push(o);
    return o;
  };

  t.parciales.forEach(([multiplo, peso, aguante = 1, forma = 'sine', cents = 0], i) => {
    if (i && f * multiplo > AGUDO_MAXIMO) return;
    // Los armónicos se van apagando según suben por encima de unos 2,5 kHz.
    const suave = multiplo > 1 ? peso / (1 + (f * multiplo / 2500) ** 2) ** agudo : peso;
    const sonar = (parte, onda, desafinado) => {
      const g = ctx.createGain();
      g.gain.value = parte;
      if (aguante < 1) g.gain.setTargetAtTime(0, ahora, caida * aguante);
      g.connect(filtro);
      return oscilador(f * multiplo, onda, desafinado, g);
    };
    // Arriba, las ondas angulosas se cambian poco a poco por una redonda.
    const redonda = forma === 'sine' ? 0 : agudo;
    // Y la nota principal se reparte en dos cuerdas, que laten despacio en vez de pitar fijo.
    const segunda = i === 0 ? 0.35 * agudo : 0;
    const portadora = sonar(suave * (1 - redonda) * (1 - segunda), forma, cents);
    if (redonda) sonar(suave * redonda * (1 - segunda), 'sine', cents);
    if (segunda) sonar(suave * segunda, 'sine', cents + (1900 / f) / alto);
    if (i === 0 && t.fm) {
      const profundidad = ctx.createGain();
      const tope = f * t.fm.indice * (0.4 + fuerza / 127) * alto ** 1.6; // más fuerte, más timbrado
      profundidad.gain.setValueAtTime(tope, ahora);
      profundidad.gain.setTargetAtTime(tope * t.fm.resto, ahora, t.fm.caida);
      profundidad.connect(portadora.frequency);
      oscilador(f * t.fm.razon, 'sine', 0, profundidad);
    }
  });

  return { volumen, osciladores, suelta: t.suelta };
}

export class Piano {
  constructor() {
    this.ctx = null;
    this.voces = new Set();
    this.nivel = 1;
    this.timbre = 'clasico';
  }

  /** El navegador solo deja sonar tras un clic o una tecla del PC. */
  activar() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.general = this.ctx.createGain();
      this.general.gain.value = this.nivel;
      this.general.connect(this.ctx.destination);
      this.salida = this.ctx.createDynamicsCompressor();
      this.salida.connect(this.general);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Volumen general, de 0 a 1. */
  ponerVolumen(nivel) {
    this.nivel = nivel;
    if (this.general) this.general.gain.value = nivel;
  }

  /** Qué tipo de piano suena a partir de la siguiente nota. */
  ponerTimbre(timbre) {
    this.timbre = timbre;
  }

  /** Empieza una nota y la devuelve para poder soltarla. */
  pulsar(p, fuerza = 80, duracion = null) {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const ahora = this.ctx.currentTime;
    const voz = crearVoz(this.ctx, this.salida, this.timbre, p, fuerza, ahora);
    this.voces.add(voz);
    voz.osciladores[0].onended = () => {
      this.voces.delete(voz);
      voz.volumen.disconnect();
    };
    if (duracion !== null) this.soltar(voz, ahora + Math.max(duracion, 0.08));
    return voz;
  }

  soltar(voz, cuando) {
    if (!voz || !this.ctx) return;
    const t = cuando ?? this.ctx.currentTime;
    voz.volumen.gain.setTargetAtTime(0, t, voz.suelta);
    for (const o of voz.osciladores) o.stop(t + Math.max(0.5, voz.suelta * 6));
  }

  callar() {
    for (const voz of this.voces) {
      voz.volumen.gain.cancelScheduledValues(0);
      this.soltar(voz);
    }
  }
}
