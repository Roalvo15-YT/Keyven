"""La partitura: que las notas caigan en su compás y que el servidor la entregue. No toca internet."""

import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
import xml.etree.ElementTree as ET
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("PIANOGUIA_HOME", tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import grabado  # noqa: E402
import motor  # noqa: E402
import partitura  # noqa: E402
import servidor  # noqa: E402


def nota(p, t, d):
    return {"p": p, "t": t, "d": d, "v": 80}


def vals(compases=8, negra=0.5):
    """Bajo en el primer tiempo y acorde en los otros dos; la mano derecha, en negras."""
    notas = []
    for c in range(compases):
        t = c * 3 * negra
        notas.append(nota(43 if c % 2 else 38, t, negra * 0.9))
        for tiempo in (1, 2):
            notas += [nota(p, t + tiempo * negra, negra * 0.9) for p in (59, 62)]
        notas += [nota(74 + i, t + i * negra, negra * 0.9) for i in range(3)]
    return notas


def marcha(compases=6, negra=0.5):
    notas = []
    for c in range(compases):
        for i in range(4):
            t = (c * 4 + i) * negra
            notas.append(nota((72, 76, 79, 84)[i], t, negra * 0.9))
            if i in (0, 2):
                notas.append(nota(36 if i == 0 else 43, t, negra * 1.8))
    return notas


class Escritura(unittest.TestCase):
    def comprobar_compases(self, xml, largo):
        """Cada voz de cada compás tiene que durar exactamente un compás."""
        for compas in ET.fromstring(xml).iter("measure"):
            voces = {}
            for n in compas.findall("note"):
                if n.find("chord") is None:
                    voz = n.findtext("voice")
                    voces[voz] = voces.get(voz, 0) + int(n.findtext("duration"))
            self.assertEqual(voces, {"1": largo, "5": largo}, f"compás {compas.get('number')}")

    def test_un_vals_sale_en_tres_por_cuatro(self):
        xml, datos = partitura.crear(vals(), "Vals")
        self.assertEqual((datos["compas"], datos["bpm"], datos["compases"]), (3, 120, 8))
        self.comprobar_compases(xml, 12)
        primero = ET.fromstring(xml).find(".//measure")
        bajo = next(n for n in primero.findall("note") if n.findtext("staff") == "2")
        self.assertEqual((bajo.findtext("pitch/step"), bajo.findtext("pitch/octave")), ("D", "2"))

    def test_una_marcha_sale_en_cuatro_por_cuatro(self):
        xml, datos = partitura.crear(marcha(), "Marcha")
        self.assertEqual((datos["compas"], datos["compases"], datos["tonalidad"]), (4, 6, "Do mayor"))
        self.comprobar_compases(xml, 16)

    def test_las_opciones_cambian_la_escritura(self):
        for compas, tempo, nivel in ((2, "normal", "completa"), (4, "doble", "sencilla"), (3, "mitad", "completa")):
            xml, datos = partitura.crear(marcha(), "Opciones", compas, tempo, nivel)
            self.assertEqual(datos["compas"], compas)
            self.comprobar_compases(xml, compas * 4)

    def test_la_version_sencilla_tiene_los_mismos_compases(self):
        completa = partitura.crear(vals(), "Vals")[1]
        sencilla = partitura.crear(vals(), "Vals", nivel="sencilla")[1]
        self.assertEqual(sencilla, completa)

    def test_notas_sueltas_y_titulos_raros(self):
        for notas in ([nota(60, 0, 0.5)], [nota(60, 3.2, 0.04), nota(61, 9.9, 30)]):
            xml, _ = partitura.crear(notas, 'A <b> & "c"\x07')
            self.assertEqual(ET.fromstring(xml).findtext("work/work-title"), 'A <b> & "c"')
        with self.assertRaises(ValueError):
            partitura.crear([], "Vacía")

    def test_opciones_no_validas(self):
        for opciones in ({"compas": 7}, {"tempo": "rápido"}, {"nivel": None}, "3/4"):
            with self.assertRaises(motor.ErrorMotor):
                grabado.validar(opciones)


class Servidor(unittest.TestCase):
    ID = "partitura01"

    @classmethod
    def setUpClass(cls):
        carpeta = motor.CANCIONES / cls.ID
        carpeta.mkdir(parents=True, exist_ok=True)
        (carpeta / "meta.json").write_text(
            json.dumps({"id": cls.ID, "titulo": "Vals de prueba", "duracion": 12}), encoding="utf-8")
        (carpeta / "notas.json").write_text(json.dumps(vals()), encoding="utf-8")
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), servidor.Peticion)
        cls.puerto = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def pedir(self, metodo, ruta, datos=None):
        c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=120)
        c.request(metodo, ruta, None if datos is None else json.dumps(datos),
                  {} if datos is None else {"Content-Type": "application/json"})
        r = c.getresponse()
        cuerpo = r.read()
        c.close()
        return r.status, r, cuerpo

    def test_hojas_opciones_y_pdf(self):
        ruta = f"/api/canciones/{self.ID}"
        estado, _, cuerpo = self.pedir("GET", ruta + "/partitura")
        datos = json.loads(cuerpo)
        self.assertEqual((estado, datos["compas"], datos["opciones"]["compas"]), (200, 3, None))
        self.assertTrue(datos["paginas"][0].lstrip().startswith("<svg"))
        self.assertTrue((motor.CANCIONES / self.ID / "partitura.musicxml").is_file())

        elegido = {"compas": 4, "tempo": "normal", "nivel": "sencilla"}
        self.assertEqual(self.pedir("PATCH", ruta, {"partitura": elegido})[0], 200)
        datos = json.loads(self.pedir("GET", ruta + "/partitura")[2])
        self.assertEqual((datos["compas"], datos["opciones"]), (4, elegido))
        self.assertEqual(self.pedir("PATCH", ruta, {"partitura": {"compas": 9}})[0], 400)

        estado, r, pdf = self.pedir("GET", ruta + "/partitura.pdf")
        self.assertEqual((estado, r.headers["Content-Type"], pdf[:5]), (200, "application/pdf", b"%PDF-"))
        self.assertIn("Vals%20de%20prueba.pdf", r.headers["Content-Disposition"])

    def test_de_una_cancion_que_no_existe(self):
        self.assertEqual(self.pedir("GET", "/api/canciones/noexiste000/partitura")[0], 404)


if __name__ == "__main__":
    unittest.main()
