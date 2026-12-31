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

CASA = tempfile.mkdtemp()
os.environ["PIANOGUIA_HOME"] = CASA
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import grabado  # noqa: E402
import motor  # noqa: E402
import partitura  # noqa: E402
import servidor  # noqa: E402

# Estas pruebas escriben y borran en la carpeta de Keyven. Si otra importó motor antes, este
# seguiría apuntando a la de verdad (pasa con "unittest discover"): se fuerza la temporal.
motor.BASE = Path(CASA)
motor.CANCIONES = motor.BASE / "canciones"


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


class Manos(unittest.TestCase):
    def test_reparte_igual_que_en_la_practica(self):
        # El mismo caso que en logica.test.mjs: un fraseo grave sobre octavas.
        riff = [52, 55, 57, 55, 52, 59, 57, 52]
        notas = [nota(p, i * 0.22, 0.2) for i, p in enumerate(riff)]
        notas += [nota(p, i * 0.22, 0.2) for i in range(0, 8, 2) for p in (28, 40)]
        manos = {(n["p"] in riff, n["m"]) for n in partitura.asignar_manos(notas)}
        self.assertEqual(manos, {(True, "D"), (False, "I")})
        # Y otro: tras el bajo, de las dos notas la de abajo es de la izquierda.
        golpes = [(0, [44, 72]), (0.2, [56, 60]), (0.4, [39]), (0.6, [56, 60]), (0.8, [44]), (1.0, [56, 60])]
        notas = [nota(p, t, 0.7 if p == 72 else 0.05) for t, ps in golpes for p in ps]
        repartidas = "".join(f"{n['p']}{n['m']} " for n in partitura.asignar_manos(notas))
        self.assertEqual(repartidas, "44I 72D 56I 60D 39I 56I 60D 44I 56I 60D ")

    def test_la_mano_que_se_ve_en_el_video_manda(self):
        notas = [nota(40, 0, 0.5), {**nota(72, 0, 0.5), "mv": "I"}]
        self.assertEqual([n["m"] for n in partitura.asignar_manos(notas)], ["I", "I"])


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

    def test_cada_nota_practicada_se_reconoce_en_el_dibujo(self):
        # Como las manda la práctica: con su mano y, aquí, una octava más arriba y sin el bajo.
        practicadas = [{**n, "p": n["p"] + 12} for n in partitura.asignar_manos(vals()) if n["p"] > 50]
        xml, datos = partitura.crear(vals(), "Vals", escritas=practicadas)
        self.comprobar_compases(xml, 12)
        self.assertEqual(datos["compases"], partitura.crear(vals(), "Vals")[1]["compases"])

        escritas = {n.get("id"): n for n in ET.fromstring(xml).iter("note") if n.get("id")}
        self.assertEqual(len(datos["ids"]), len(practicadas))
        for n, nombre in zip(practicadas, datos["ids"]):
            figura = escritas[nombre]
            self.assertEqual(figura.findtext("staff"), "1" if n["m"] == "D" else "2")
            octava = int(figura.findtext("pitch/octave"))
            self.assertEqual(octava, n["p"] // 12 - 1)

    def test_las_notas_ligadas_se_encienden_juntas(self):
        larga = {**nota(60, 0, 3.0), "m": "D"}
        xml, datos = partitura.crear(marcha(), "Larga", escritas=[larga])
        nombres = [n.get("id") for n in ET.fromstring(xml).iter("note") if n.get("id")]
        primera = datos["ids"][0]
        self.assertGreater(len(nombres), 1)
        self.assertEqual(nombres[0], primera)
        self.assertTrue(all(n.startswith(primera + "-") for n in nombres[1:]), nombres)

    def test_la_hoja_de_siempre_no_lleva_nombres(self):
        self.assertNotIn('<note id=', partitura.crear(vals(), "Vals")[0])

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

    def test_la_que_se_sigue_al_practicar(self):
        practicadas = [[n["p"], n["t"], n["d"], n["m"]] for n in partitura.asignar_manos(vals())]
        ruta = f"/api/seguimiento/{self.ID}"
        estado, _, cuerpo = self.pedir("POST", ruta, {"notas": practicadas})
        datos = json.loads(cuerpo)
        self.assertEqual((estado, len(datos["ids"])), (200, len(practicadas)))
        for nombre in datos["ids"]:
            self.assertIn(f'id="{nombre}"', datos["svg"])
        self.assertNotIn("Vals de prueba", datos["svg"])

        for malas in (None, [], [[60, 0, 1]], [[200, 0, 1, "D"]], [[60, -1, 1, "D"]], [[60, 0, 1, "X"]],
                      [["60", 0, 1, "D"]], [[60, float("nan"), 1, "D"]]):
            self.assertEqual(self.pedir("POST", ruta, {"notas": malas})[0], 400, malas)
        self.assertEqual(self.pedir("POST", "/api/seguimiento/noexiste000", {"notas": practicadas})[0], 404)

    def test_de_una_cancion_que_no_existe(self):
        self.assertEqual(self.pedir("GET", "/api/canciones/noexiste000/partitura")[0], 404)


if __name__ == "__main__":
    unittest.main()
