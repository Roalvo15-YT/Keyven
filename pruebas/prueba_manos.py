"""Lee las manos de tutoriales de mentira, dibujados aquí mismo. No toca internet."""

import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import manos_video  # noqa: E402
import motor  # noqa: E402

ANCHO, ALTO, FPS = 854, 480, 30
BLANCAS = 28  # cuatro octavas desde Do2
AZUL, VERDE = (40, 120, 255), (60, 220, 60)
RETRASO = 0.1  # la imagen va un poco por detrás del sonido, como en muchos vídeos


def _sitio(p):
    """(x, ancho, alto) de la tecla de la nota MIDI `p`."""
    w = ANCHO / BLANCAS
    octava, semitono = divmod(p - 36, 12)
    blancas, negras = {0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6}, {1: 1, 3: 2, 6: 4, 8: 5, 10: 6}
    if semitono in blancas:
        return (7 * octava + blancas[semitono]) * w + 1, w - 2, 130
    return (7 * octava + negras[semitono]) * w - w * 0.3, w * 0.6, 80


def _teclado():
    foto = np.full((ALTO, ANCHO, 3), 18, np.uint8)
    foto[340:470] = 90  # la rendija entre blancas
    for p in sorted(range(36, 84), key=lambda p: _sitio(p)[2], reverse=True):
        x, ancho, alto = _sitio(p)
        foto[340:340 + alto, int(x):int(x + ancho)] = 235 if alto > 80 else 25
    return foto


def _cancion(segundos=12):
    """Notas (p, t, d, mano): la izquierda abajo y la derecha arriba, a la vez."""
    azar = random.Random(7)
    notas = []
    for i in range(int(segundos / 0.4) - 2):
        t = 0.5 + i * 0.4
        notas.append((azar.randrange(36, 56), t, 0.25, "I"))
        notas.append((azar.randrange(60, 84), t, 0.25, "D"))
    return notas


def _grabar(ruta, notas, color_de, teclado=True, segundos=12, caida=0):
    orden = [motor.buscar_ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
             "-s", f"{ANCHO}x{ALTO}", "-r", str(FPS), "-i", "-", "-c:v", "mpeg4", "-q:v", "2", "-g", "30", str(ruta)]
    proceso = subprocess.Popen(orden, stdin=subprocess.PIPE)
    reposo = _teclado() if teclado else np.full((ALTO, ANCHO, 3), 18, np.uint8)
    for f in range(segundos * FPS):
        foto = reposo.copy()
        ahora = f / FPS - RETRASO
        for nota in notas:
            p, t, d, _mano = nota
            if caida:  # la barra llega al teclado justo cuando suena
                x, ancho, _alto = _sitio(p)
                arriba, abajo = (int(340 - (cuando - ahora) * caida) for cuando in (t + d, t))
                if arriba < 340 and abajo > 0:
                    foto[max(arriba, 0):min(abajo, 340), int(x):int(x + ancho)] = color_de(nota)
            if teclado and t <= ahora < t + d:
                x, ancho, alto = _sitio(p)
                foto[340:340 + alto, int(x):int(x + ancho)] = color_de(nota)
        proceso.stdin.write(foto.tobytes())
    proceso.stdin.close()
    if proceso.wait():
        raise RuntimeError("FFmpeg no ha podido grabar el vídeo de prueba")


class Manos(unittest.TestCase):
    SONADAS = _cancion()

    def leer(self, color_de, teclado=True, sobran=()):
        """Dibuja el vídeo y lo lee. `sobran` son notas que suenan pero no se ven."""
        with tempfile.TemporaryDirectory() as carpeta:
            ruta = Path(carpeta) / "tutorial.mp4"
            _grabar(ruta, self.SONADAS, color_de, teclado)
            visto = manos_video.mirar(ruta, 12, motor.buscar_ffmpeg())
        notas = [{"p": p, "t": t, "d": d, "v": 80} for p, t, d, _m in [*self.SONADAS, *sobran]]
        automatico = ["D" if n["p"] >= 58 else "I" for n in notas]
        return manos_video.repartir(visto, notas, automatico)

    def test_cada_color_es_una_mano(self):
        fantasma = (88, self.SONADAS[5][1], 0.25, "D")  # un armónico que el vídeo no toca
        manos, informe = self.leer(lambda n: AZUL if n[3] == "I" else VERDE, sobran=[fantasma])
        self.assertEqual(manos, [n[3] for n in self.SONADAS] + ["D"], informe)

    def test_con_un_solo_color_no_se_inventa_nada(self):
        manos, informe = self.leer(lambda n: VERDE)
        self.assertIsNone(manos)
        self.assertEqual(informe["teclas"]["motivo"], "un solo color")

    def test_colores_que_cambian_por_tramos_no_son_manos(self):
        manos, informe = self.leer(lambda n: AZUL if n[1] < 6 else VERDE)
        self.assertIsNone(manos, informe)

    def test_sin_teclado_no_hay_nada_que_leer(self):
        manos, informe = self.leer(lambda n: VERDE, teclado=False)
        self.assertIsNone(manos)
        self.assertEqual(informe["motivo"], "no se encuentra el teclado")


def _automatico(notas):
    return ["D" if n["p"] >= 58 else "I" for n in notas]


class NotasDelVideo(unittest.TestCase):
    """Un tutorial con las notas cayendo: la canción sale de las barras."""

    @classmethod
    def setUpClass(cls):
        cls.tocadas = _cancion()
        # La misma tecla tres veces seguidas: son tres notas, no una larga.
        cls.tocadas += [(48, 10.0 + 0.3 * i, 0.22, "I") for i in range(3)]
        with tempfile.TemporaryDirectory() as carpeta:
            ruta = Path(carpeta) / "tutorial.mp4"
            _grabar(ruta, cls.tocadas, lambda n: AZUL if n[3] == "I" else VERDE, caida=240, segundos=13)
            cls.visto = manos_video.mirar(ruta, 13, motor.buscar_ffmpeg())

    def test_sigue_las_notas_del_video(self):
        audio = [{"p": p, "t": t, "d": d, "v": 80} for p, t, d, _m in self.tocadas]
        del audio[7]  # el audio se deja una
        audio += [{"p": p + 12, "t": t, "d": d, "v": 40} for p, t, d, _m in self.tocadas[:6]]  # e inventa armónicos
        nuevas, informe = manos_video.seguir(self.visto, audio, _automatico)
        self.assertIsNotNone(nuevas, informe)
        esperadas = sorted((p, t, mano) for p, t, _d, mano in self.tocadas)
        obtenidas = sorted((n["p"], n["t"], n["mv"]) for n in nuevas)
        self.assertEqual([(p, m) for p, _t, m in obtenidas], [(p, m) for p, _t, m in esperadas], informe)
        self.assertLess(max(abs(a[1] - b[1]) for a, b in zip(obtenidas, esperadas)), 0.08)

    def test_si_el_sonido_no_cuadra_no_se_siguen(self):
        azar = random.Random(3)
        audio = [{"p": azar.randrange(36, 84), "t": 0.2 + 0.15 * i, "d": 0.2, "v": 80} for i in range(70)]
        nuevas, informe = manos_video.seguir(self.visto, audio, _automatico)
        self.assertIsNone(nuevas, informe)


if __name__ == "__main__":
    unittest.main()
