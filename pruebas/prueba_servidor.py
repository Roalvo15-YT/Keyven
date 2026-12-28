"""Comprueba los enlaces admitidos y las protecciones del servidor. No toca internet."""

import http.client
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

CASA = tempfile.mkdtemp()
os.environ["PIANOGUIA_HOME"] = CASA
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402

import biblioteca  # noqa: E402
import motor  # noqa: E402
import partitura  # noqa: E402
import servidor  # noqa: E402

# Estas pruebas escriben y borran en la carpeta de Keyven. Si otra importó motor antes, este
# seguiría apuntando a la de verdad (pasa con "unittest discover"): se fuerza la temporal.
motor.BASE = Path(CASA)
motor.CANCIONES = motor.BASE / "canciones"


class Enlaces(unittest.TestCase):
    def test_formatos_de_youtube(self):
        for url in ("https://www.youtube.com/watch?v=abcdefghijk&t=3", "youtu.be/abcdefghijk?si=x",
                    "https://m.youtube.com/shorts/abcdefghijk", "https://music.youtube.com/watch?v=abcdefghijk"):
            self.assertEqual(motor.id_youtube(url), "abcdefghijk", url)

    def test_rechaza_lo_demas(self):
        for url in ("", "https://example.com/watch?v=abcdefghijk", "file:///C:/x",
                    "https://youtube.com.malo.com/watch?v=abcdefghijk", "https://youtu.be/../../etc", "--exec"):
            self.assertIsNone(motor.id_youtube(url), url)


class ServidoresDeReserva(unittest.TestCase):
    URL = "https://rr2---sn-caida.googlevideo.com/videoplayback?itag=140&mn=sn-caida%2Csn-buena&sig=x"

    def test_salta_al_de_reserva_si_el_principal_no_contesta(self):
        with mock.patch.object(motor, "_responde", lambda host: "buena" in host):
            self.assertEqual(motor.servidor_accesible(self.URL),
                             self.URL.replace("rr2---sn-caida.", "rr2---sn-buena."))

    def test_no_cambia_nada_si_contesta_o_si_no_contesta_ninguno(self):
        for responde in (True, False):
            with mock.patch.object(motor, "_responde", lambda host: responde):
                self.assertEqual(motor.servidor_accesible(self.URL), self.URL)

    def test_ignora_otras_direcciones(self):
        url = "https://example.com/a?mn=sn-buena"
        self.assertEqual(motor.servidor_accesible(url), url)


class Servidor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        carpeta = motor.CANCIONES / "abcdefghijk"
        carpeta.mkdir(parents=True)
        (carpeta / "meta.json").write_text(json.dumps({"id": "abcdefghijk", "titulo": "t", "duracion": 1}))
        (carpeta / "notas.json").write_text("[]")
        (carpeta / "audio.m4a").write_bytes(bytes(range(100)))
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), servidor.Peticion)
        cls.puerto = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def pedir(self, metodo, ruta, cuerpo=None, **cabeceras):
        c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=5)
        c.request(metodo, ruta, cuerpo, {k.replace("_", "-"): v for k, v in cabeceras.items()})
        r = c.getresponse()
        datos = r.read()
        c.close()
        return r.status, r, datos

    def test_pagina_y_biblioteca(self):
        self.assertEqual(self.pedir("GET", "/")[0], 200)
        self.assertEqual(self.pedir("GET", "/logica.js")[0], 200)
        self.assertEqual(json.loads(self.pedir("GET", "/api/canciones")[2])[0]["id"], "abcdefghijk")

    def vigilar_apagado(self, margen=0.1, espera=10):
        """Sustituye el apagado por uno falso y devuelve una función para abrir pestañas."""
        apagar = mock.patch.object(self.srv, "shutdown").start()
        mock.patch.object(servidor, "ESPERA_SALIDA", espera).start()
        mock.patch.object(servidor, "MARGEN_CIERRE", margen).start()
        abiertas = []

        def abrir():
            c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=5)
            c.request("GET", "/api/salida")
            abiertas.append(c)
            time.sleep(0.2)  # que el servidor la tenga ya esperando
            return c

        def recoger():
            for c in abiertas:
                c.close()
            time.sleep(0.8)
            if servidor.cierre:
                servidor.cierre.cancel()
            mock.patch.stopall()

        self.addCleanup(recoger)
        return apagar, abrir

    def test_cerrar_la_ultima_pestana_apaga_el_programa(self):
        apagar, abrir = self.vigilar_apagado()
        una, otra = abrir(), abrir()
        una.close()
        time.sleep(1)
        apagar.assert_not_called()  # queda la otra
        otra.close()
        time.sleep(1)
        apagar.assert_called_once()

    def test_recargar_la_pagina_no_apaga_el_programa(self):
        apagar, abrir = self.vigilar_apagado(margen=1.5)
        abrir().close()
        time.sleep(0.8)  # el servidor ya ha visto el corte
        abrir()
        time.sleep(1.2)
        apagar.assert_not_called()

    def test_que_se_acabe_la_espera_no_apaga_el_programa(self):
        apagar, abrir = self.vigilar_apagado(espera=0.1)
        self.assertEqual(json.loads(abrir().getresponse().read()), {"salir": False})
        time.sleep(0.6)
        apagar.assert_not_called()

    def test_no_se_apaga_a_mitad_de_una_conversion(self):
        with mock.patch.dict(servidor.trabajos, {"v": {"estado": "transcribiendo"}}, clear=True):
            apagar, abrir = self.vigilar_apagado()
            abrir().close()
            time.sleep(1)
            apagar.assert_not_called()
            servidor.trabajos["v"] = {"estado": "listo"}
            time.sleep(0.5)
            apagar.assert_called_once()

    def test_salir_avisa_a_las_paginas_abiertas(self):
        recibido = []
        pagina = threading.Thread(target=lambda: recibido.append(json.loads(self.pedir("GET", "/api/salida")[2])))
        pagina.start()
        time.sleep(0.2)  # que la página ya esté esperando
        self.assertEqual(self.pedir("POST", "/api/salir", "{}", Content_Type="application/json")[0], 200)
        pagina.join(timeout=5)
        self.assertEqual(recibido, [{"salir": True}])
        # Después ya no queda activado: una página nueva no se cierra nada más abrirse.
        with mock.patch.object(servidor, "ESPERA_SALIDA", 0.1):
            self.assertEqual(json.loads(self.pedir("GET", "/api/salida")[2]), {"salir": False})

    def test_otra_web_no_puede_cerrar_las_paginas(self):
        self.assertEqual(self.pedir("POST", "/api/salir", "{}", Content_Type="application/json",
                                    Origin="http://otra.example")[0], 403)
        self.assertFalse(servidor.despedida.is_set())

    def test_sirve_la_fuente_del_nombre(self):
        estado, respuesta, cuerpo = self.pedir("GET", "/keyven.woff2")
        self.assertEqual((estado, respuesta.getheader("Content-Type"), cuerpo[:4]), (200, "font/woff2", b"wOF2"))

    def test_audio_por_rangos(self):
        estado, r, datos = self.pedir("GET", "/api/canciones/abcdefghijk/audio", Range="bytes=10-19")
        self.assertEqual((estado, datos, r.headers["Content-Range"]), (206, bytes(range(10, 20)), "bytes 10-19/100"))
        self.assertEqual(self.pedir("GET", "/api/canciones/abcdefghijk/audio", Range="bytes=500-")[0], 416)

    def test_no_sirve_ficheros_de_fuera(self):
        for ruta in ("/../motor.py", "/..%2fmotor.py", "/..\\motor.py", "/web/../servidor.py",
                     "/api/canciones/..%2f..%2fx"):
            self.assertEqual(self.pedir("GET", ruta)[0], 404, ruta)

    def test_otras_webs_no_pueden_usarlo(self):
        cuerpo = json.dumps({"url": "https://youtu.be/abcdefghijk"})
        json_ = "application/json"
        self.assertEqual(self.pedir("POST", "/api/canciones", cuerpo, Content_Type=json_)[0], 200)
        self.assertEqual(self.pedir("POST", "/api/canciones", cuerpo, Content_Type=json_,
                                    Origin="http://otra.example")[0], 403)
        self.assertEqual(self.pedir("POST", "/api/canciones", cuerpo, Content_Type="text/plain")[0], 415)
        self.assertEqual(self.pedir("GET", "/api/canciones", Host="otra.example")[0], 403)


class Progreso(unittest.TestCase):
    def test_el_titulo_se_conserva_en_las_fases_siguientes(self):
        visto = []

        def convertir(video_id, avisar, preferencia):
            avisar("descargando", 0.5)
            avisar("preparando", titulo="Mi canción")
            avisar("preparando", con="Mi tarjeta")
            avisar("transcribiendo", 0.25)
            visto.append(servidor.trabajos[video_id])
            avisar("anotando")
            visto.append(servidor.trabajos[video_id])
            raise SystemExit  # termina el hilo de prueba

        with mock.patch.object(motor, "procesar", convertir):
            servidor.cola.put(("cancion", "zzzzzzzzzzz"))
            hilo = threading.Thread(target=servidor.trabajador, daemon=True)
            hilo.start()
            hilo.join(timeout=5)

        servidor.trabajos.pop("zzzzzzzzzzz", None)
        self.assertEqual([(t["estado"], t["progreso"], t["titulo"], t["con"]) for t in visto],
                         [("transcribiendo", 0.25, "Mi canción", "Mi tarjeta"),
                          ("anotando", None, "Mi canción", "Mi tarjeta")])

    def test_recuerda_con_que_se_pidio_convertir(self):
        for pedido, guardado in (("cpu", "cpu"), ("grafica", "grafica"), (None, "grafica"), ("otra", "grafica")):
            srv = ThreadingHTTPServer(("127.0.0.1", 0), servidor.Peticion)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            c.request("POST", "/api/canciones", json.dumps({"url": "https://youtu.be/nueva000000",
                                                            "dispositivo": pedido}),
                      {"Content-Type": "application/json"})
            respuesta = c.getresponse()
            respuesta.read()
            self.assertEqual(respuesta.status, 200)
            c.close()
            srv.shutdown()
            srv.server_close()
            self.assertEqual(servidor.preferencias.pop("nueva000000"), guardado, pedido)
            self.assertEqual(servidor.cola.get_nowait(), ("cancion", "nueva000000"))
            servidor.trabajos.pop("nueva000000")


class Conversion(unittest.TestCase):
    """Si una forma de convertir falla, se sigue con la siguiente."""

    FORMAS = [("directml", "Mi tarjeta", 0), ("onnx", "Procesador", None), ("cpu", "Procesador", None)]

    def convertir(self, fallan):
        nombres = []

        def inferir(clase, audio, ruta_midi, avisar):
            if clase in fallan:
                raise RuntimeError(f"{clase} no puede")
            return {"est_note_events": []}

        with mock.patch.object(motor, "MODELO", Path(__file__)), \
                mock.patch.object(motor, "formas_de_convertir", lambda preferencia: self.FORMAS), \
                mock.patch.object(motor, "_cargar", lambda clase, tarjeta: clase), \
                mock.patch.object(motor, "_inferir", inferir), \
                mock.patch.object(motor.traceback, "print_exc"):
            motor.transcribir([], avisar=lambda estado, progreso=None, con=None: nombres.append(con))
        return nombres

    def test_orden_de_preferencia(self):
        import onnx_modelo
        import torch

        tarjeta = {"nombre": "Mi tarjeta", "indice": 1, "fabricante": 0x10DE, "memoria": 1}
        for cuda, esperado in ((True, ["cuda", "directml", "onnx", "cpu"]), (False, ["directml", "onnx", "cpu"])):
            with mock.patch.object(torch.cuda, "is_available", lambda: cuda), \
                    mock.patch.object(torch.cuda, "get_device_name", lambda i: "Mi tarjeta"), \
                    mock.patch.object(motor.equipo, "tarjetas", lambda: [tarjeta]), \
                    mock.patch.object(onnx_modelo, "hay_directml", lambda: True), \
                    mock.patch.object(onnx_modelo, "disponible", lambda: True):
                self.assertEqual([f[0] for f in motor.formas_de_convertir("grafica")], esperado)
                self.assertEqual([f[0] for f in motor.formas_de_convertir("cpu")], ["onnx", "cpu"])

    def test_usa_la_tarjeta_si_va_bien(self):
        self.assertEqual(self.convertir(fallan=()), ["Mi tarjeta"])

    def test_sigue_con_el_procesador_si_la_tarjeta_falla(self):
        self.assertEqual(self.convertir(fallan={"directml", "onnx"}),
                         ["Mi tarjeta", "Procesador (Mi tarjeta ha fallado)",
                          "Procesador (Mi tarjeta ha fallado)"])

    def test_si_todo_falla_avisa_del_error(self):
        with self.assertRaises(RuntimeError):
            self.convertir(fallan={"directml", "onnx", "cpu"})


class Gestor(unittest.TestCase):
    """Cambiar nombre, carpetas y borrado, a través del servidor."""

    ID = "gestor00001"

    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), servidor.Peticion)
        cls.puerto = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def setUp(self):
        self.carpeta = motor.CANCIONES / self.ID
        self.carpeta.mkdir(parents=True, exist_ok=True)
        (self.carpeta / "meta.json").write_text(
            json.dumps({"id": self.ID, "titulo": "Original", "duracion": 2}), encoding="utf-8")
        (self.carpeta / "notas.json").write_text("[]")
        (self.carpeta / "audio.m4a").write_bytes(b"x" * 10)
        (motor.BASE / "carpetas.json").unlink(missing_ok=True)

    def pedir(self, metodo, ruta, datos=None, **cabeceras):
        c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=5)
        if datos is not None:
            cabeceras.setdefault("Content_Type", "application/json")
        c.request(metodo, ruta, None if datos is None else json.dumps(datos),
                  {k.replace("_", "-"): v for k, v in cabeceras.items()})
        r = c.getresponse()
        cuerpo = json.loads(r.read())
        c.close()
        return r.status, cuerpo

    def cancion(self):
        canciones = self.pedir("GET", "/api/biblioteca")[1]["canciones"]
        return next((c for c in canciones if c["id"] == self.ID), None)

    def test_cambiar_nombre(self):
        ruta = f"/api/canciones/{self.ID}"
        self.assertEqual(self.pedir("PATCH", ruta, {"titulo": "  Nuevo   nombre "})[0], 200)
        self.assertEqual(self.cancion()["titulo"], "Nuevo nombre")
        self.assertEqual(self.pedir("PATCH", ruta, {"titulo": "   "})[0], 400)
        self.assertEqual(self.cancion()["titulo"], "Nuevo nombre")

    def test_pedir_las_manos_del_video(self):
        self.assertEqual(self.pedir("POST", "/api/manos/noexiste000", {})[0], 404)
        estado, trabajo = self.pedir("POST", f"/api/manos/{self.ID}", {})
        self.assertEqual((estado, trabajo["estado"]), (200, "en_cola"))
        self.assertEqual(servidor.cola.get_nowait(), ("manos", self.ID))
        # Mientras tanto no se puede deshacer.
        self.assertEqual(self.pedir("DELETE", f"/api/manos/{self.ID}")[0], 400)
        servidor.trabajos.pop(self.ID)

    def test_volver_al_reparto_automatico(self):
        notas = [{"p": p, "t": t, "d": 0.4, "v": 80, "mv": "I"} for p, t in ((40, 0), (72, 0.5))]
        (self.carpeta / "notas.json").write_text(json.dumps(notas))
        (self.carpeta / "meta.json").write_text(json.dumps(
            {"id": self.ID, "titulo": "Original", "duracion": 2, "manos": "video"}), encoding="utf-8")
        estado, ficha = self.pedir("DELETE", f"/api/manos/{self.ID}")
        self.assertEqual((estado, ficha.get("manos")), (200, None))
        self.assertFalse(any("mv" in n for n in motor.leer_cancion(self.ID)["notas"]))

    def test_las_notas_del_video_se_pueden_deshacer(self):
        audio = [{"p": p, "t": t, "d": 0.4, "v": 80} for p, t in ((40, 0.0), (72, 0.5), (84, 0.5))]
        video = [{**n, "mv": m} for n, m in zip(audio[:2], "ID")]  # el vídeo no enseña la tercera
        (self.carpeta / "notas.json").write_text(json.dumps(audio))
        meta = biblioteca.guardar_manos(self.ID, None, del_video=video)
        self.assertEqual((meta["manos"], meta["notas_del_video"]), ("video", True))
        self.assertEqual(motor.leer_cancion(self.ID)["notas"], video)
        # Volver a mirar parte de las del audio, no de las que ya salieron del vídeo.
        self.assertEqual(motor.notas_del_audio(self.ID), audio)
        estado, ficha = self.pedir("DELETE", f"/api/manos/{self.ID}")
        self.assertEqual((estado, ficha.get("manos"), ficha.get("notas_del_video")), (200, None, None))
        self.assertEqual(motor.leer_cancion(self.ID)["notas"], audio)
        self.assertFalse((self.carpeta / motor.NOTAS_AUDIO).exists())

    def cambiar_manos(self, cambios):
        return self.pedir("PATCH", f"/api/reparto/{self.ID}", {"cambios": cambios})

    def test_las_manos_elegidas_se_guardan_y_se_quitan(self):
        audio = [{"p": p, "t": t, "d": 0.4, "v": 80} for p, t in ((40, 0.0), (72, 0.5), (84, 0.5))]
        (self.carpeta / "notas.json").write_text(json.dumps(audio))
        manos = lambda: [n.get("me") for n in motor.leer_cancion(self.ID)["notas"]]

        self.assertEqual(self.cambiar_manos([[40, 0.0, "D"], [72, 0.5, "I"]])[0], 200)
        self.assertEqual(manos(), ["D", "I", None])
        self.cambiar_manos([[40, 0.0, "I"]])  # lo último que se elige es lo que vale
        self.assertEqual(manos(), ["I", "I", None])
        # Las notas guardadas no se tocan: la elección va aparte.
        self.assertEqual(json.loads((self.carpeta / "notas.json").read_text()), audio)

        # Pasar a las notas del vídeo, que empiezan unos milisegundos distintos, no la pierde.
        video = [{**n, "t": n["t"] + 0.02, "mv": "D"} for n in audio[:2]]
        biblioteca.guardar_manos(self.ID, None, del_video=video)
        self.assertEqual(manos(), ["I", "I"])
        repartidas = partitura.asignar_manos(motor.leer_cancion(self.ID)["notas"])
        self.assertEqual([n["m"] for n in repartidas], ["I", "I"])  # manda sobre la del vídeo

        self.assertEqual(self.pedir("DELETE", f"/api/reparto/{self.ID}")[0], 200)
        self.assertEqual(manos(), [None, None])

    def test_rechaza_manos_mal_puestas_y_admite_canciones_grandes(self):
        for cambios in (None, [], [[40, 0.0, "X"]], [[40.5, 0.0, "I"]], [[40, -1, "I"]], [[40, 0.0]]):
            self.assertEqual(self.cambiar_manos(cambios)[0], 400, cambios)
        self.assertFalse((self.carpeta / motor.REPARTO).exists())
        muchos = [[60, i / 10, "I"] for i in range(5000)]  # pasa de largo el límite de las demás órdenes
        self.assertEqual(self.cambiar_manos(muchos)[0], 200)
        self.assertEqual(len(motor.leer_reparto(self.ID)), 5000)
        biblioteca.quitar_reparto(self.ID)

    def test_quitar_las_notas_inventadas(self):
        ataques = np.zeros((300, 88))
        notas = []
        for p, t, v, seguro in ((60, 0.0, 80, 0.9), (72, 0.0, 40, 0.35), (64, 0.5, 80, 0.5),
                                (67, 1.0, 45, 0.95), (60, 1.5, 80, 0.9), (60, 2.0, 30, 0.4)):
            notas.append({"p": p, "t": t, "d": 0.5, "v": v})
            ataques[round(t * 100), p - 21] = seguro
        quedan = motor.quitar_dudosas(notas, ataques)
        # Se va la floja y dudosa; se quedan la floja pero segura y la dudosa pero fuerte.
        self.assertEqual([(n["p"], n["t"]) for n in quedan], [(60, 0.0), (64, 0.5), (67, 1.0), (60, 1.5)])
        self.assertEqual(quedan[-1]["d"], 1.0)  # lo que la partía en dos le devuelve su duración

    def test_si_duda_de_toda_la_cancion_baja_el_liston(self):
        def cancion(seguridad):
            ataques = np.zeros((900, 88))
            notas = []
            for i, seguro in enumerate([seguridad] * 6 + [0.35]):
                notas.append({"p": 60 + i, "t": i * 1.0, "d": 0.5, "v": 80 if i < 6 else 60})
                ataques[i * 100, 60 + i - 21] = seguro
            return len(motor.quitar_dudosas(notas, ataques))

        # La misma nota dudosa sobra si las demás son claras y se queda si ninguna lo es.
        self.assertEqual((cancion(0.92), cancion(0.55)), (6, 7))

    def test_el_pedal_no_deja_las_teclas_pulsadas(self):
        notas = [{"p": p, "t": t, "d": 6.0, "v": 80} for p, t in ((40, 0.0), (76, 0.02), (79, 0.5), (43, 2.0), (77, 2.0))]
        motor.soltar(notas)
        # La derecha suelta al tocar lo siguiente; la izquierda aguanta el bajo hasta su próxima nota.
        self.assertEqual([n["d"] for n in notas], [2.0, 0.48, 1.5, 6.0, 6.0])

    def test_guardar_el_avance_del_entrenamiento(self):
        ruta = f"/api/canciones/{self.ID}"
        for nivel, hechos in (("completa", "1100"), ("sencilla", "10"), ("completa", "1110")):
            self.assertEqual(self.pedir("PATCH", ruta, {"progreso": {"nivel": nivel, "hechos": hechos}})[0], 200)
        self.assertEqual(self.pedir("GET", ruta)[1]["progreso"], {"completa": "1110", "sencilla": "10"})
        for malo in (None, "1", {"nivel": "otro", "hechos": "1"}, {"nivel": "completa", "hechos": "12"},
                     {"nivel": "completa", "hechos": ["1"]}, {"nivel": "completa", "hechos": "1" * 4001}):
            self.assertEqual(self.pedir("PATCH", ruta, {"progreso": malo})[0], 400, repr(malo)[:60])
        self.assertEqual(self.pedir("GET", ruta)[1]["progreso"]["completa"], "1110")

    def test_carpetas_y_mover(self):
        ruta = f"/api/canciones/{self.ID}"
        estado, carpeta = self.pedir("POST", "/api/carpetas", {"nombre": "Clásica"})
        self.assertEqual(estado, 200)
        self.assertEqual(self.pedir("POST", "/api/carpetas", {"nombre": "CLÁSICA"})[0], 400)

        self.assertEqual(self.pedir("PATCH", ruta, {"carpeta": carpeta["id"]})[0], 200)
        self.assertEqual(self.cancion()["carpeta"], carpeta["id"])
        self.assertEqual(self.pedir("PATCH", ruta, {"carpeta": "no-existe"})[0], 404)

        self.assertEqual(self.pedir("PATCH", f"/api/carpetas/{carpeta['id']}", {"nombre": "Otra"})[0], 200)
        self.assertEqual(self.pedir("GET", "/api/biblioteca")[1]["carpetas"][0]["nombre"], "Otra")

        # Borrar la carpeta no borra la canción.
        self.assertEqual(self.pedir("DELETE", f"/api/carpetas/{carpeta['id']}")[0], 200)
        self.assertEqual(self.pedir("GET", "/api/biblioteca")[1]["carpetas"], [])
        self.assertIsNone(self.cancion()["carpeta"])

    def test_borrar_cancion(self):
        ruta = f"/api/canciones/{self.ID}"
        self.assertEqual(self.pedir("DELETE", ruta)[0], 200)
        self.assertIsNone(self.cancion())
        self.assertFalse(self.carpeta.exists())
        self.assertEqual(self.pedir("DELETE", ruta)[0], 404)

    def test_no_borra_fuera_de_la_biblioteca(self):
        testigo = motor.BASE / "testigo.txt"
        testigo.write_text("sigo aquí")
        for ruta in ("/api/canciones/..", "/api/canciones/%2e%2e", "/api/canciones/..%2f..",
                     "/api/canciones/..\\..\\x"):
            self.assertEqual(self.pedir("DELETE", ruta)[0], 404, ruta)
        self.assertTrue(testigo.exists())
        self.assertTrue(self.carpeta.exists())

    def test_datos_del_sistema(self):
        estado, datos = self.pedir("GET", "/api/sistema")
        self.assertEqual(estado, 200)
        self.assertEqual(datos["carpeta"], str(motor.BASE))
        self.assertGreaterEqual(datos["canciones"], 1)
        self.assertGreater(datos["bytes"], 0)

    def test_abrir_la_carpeta_solo_desde_la_propia_pagina(self):
        with mock.patch.object(servidor.sistema.os, "startfile", create=True) as abrir:
            self.assertEqual(self.pedir("POST", "/api/sistema/carpeta", {}, Origin="http://otra.example")[0], 403)
            abrir.assert_not_called()
            self.assertEqual(self.pedir("POST", "/api/sistema/carpeta", {})[0], 200)
            abrir.assert_called_once_with(motor.BASE)

    def test_otras_webs_no_pueden_cambiar_nada(self):
        ruta = f"/api/canciones/{self.ID}"
        ajena = "http://otra.example"
        self.assertEqual(self.pedir("DELETE", ruta, Origin=ajena)[0], 403)
        self.assertEqual(self.pedir("DELETE", ruta, Host="otra.example")[0], 403)
        self.assertEqual(self.pedir("PATCH", ruta, {"titulo": "x"}, Origin=ajena)[0], 403)
        self.assertEqual(self.pedir("PATCH", ruta, {"titulo": "x"}, Content_Type="text/plain")[0], 415)
        self.assertEqual(self.cancion()["titulo"], "Original")


class Desinstalacion(unittest.TestCase):
    """El desinstalador nunca se lanza de verdad: se sustituye en todas las pruebas."""

    def setUp(self):
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), servidor.Peticion)
        self.puerto = self.srv.server_address[1]
        self.hilo = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.hilo.start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.addCleanup(servidor.desinstalacion.clear)
        (motor.BASE / "app").mkdir(parents=True, exist_ok=True)
        (motor.BASE / "app" / "servidor.py").write_text("")

    def pedir(self, datos, **cabeceras):
        c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=5)
        c.request("POST", "/api/desinstalar", json.dumps(datos),
                  {"Content-Type": "application/json", **cabeceras})
        r = c.getresponse()
        r.read()
        c.close()
        return r.status

    def test_solo_con_confirmacion_y_desde_la_propia_pagina(self):
        borrar = {"confirmar": "desinstalar", "conservar": False}
        with mock.patch.object(servidor, "lanzar_desinstalador") as lanzar:
            self.assertEqual(self.pedir({}), 400)
            # Sin decir qué hacer con las canciones no se toca nada.
            self.assertEqual(self.pedir({"confirmar": "desinstalar"}), 400)
            self.assertEqual(self.pedir({"confirmar": "desinstalar", "conservar": "no"}), 400)
            self.assertEqual(self.pedir(borrar, Origin="http://otra.web"), 403)
            self.assertEqual(self.pedir(borrar, Host="otra.web"), 403)
        lanzar.assert_not_called()

    def test_no_con_una_cancion_a_medias(self):
        with mock.patch.dict(servidor.trabajos, {"abcdefghijk": {"estado": "descargando"}}), \
                mock.patch.object(servidor, "lanzar_desinstalador") as lanzar:
            self.assertEqual(self.pedir({"confirmar": "desinstalar", "conservar": True}), 400)
        lanzar.assert_not_called()

    def test_lanza_el_desinstalador_y_se_apaga(self):
        with mock.patch.object(servidor, "lanzar_desinstalador") as lanzar:
            self.assertEqual(self.pedir({"confirmar": "desinstalar", "conservar": True}), 200)
        lanzar.assert_called_once_with(True)
        self.assertEqual(servidor.desinstalacion, {"desinstalado": True, "conservar": True})
        self.hilo.join(5)
        self.assertFalse(self.hilo.is_alive())

    def test_las_paginas_abiertas_se_enteran(self):
        recibido = []

        def esperar():
            c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=10)
            c.request("GET", "/api/salida")
            recibido.append(json.loads(c.getresponse().read()))
            c.close()

        pagina = threading.Thread(target=esperar)
        pagina.start()
        time.sleep(0.3)
        with mock.patch.object(servidor, "lanzar_desinstalador"):
            self.pedir({"confirmar": "desinstalar", "conservar": False})
        pagina.join(5)
        self.assertEqual(recibido, [{"salir": True, "desinstalado": True, "conservar": False}])

    def test_el_desinstalador_se_ejecuta_desde_una_copia(self):
        with mock.patch.object(servidor.subprocess, "Popen") as popen, \
                mock.patch.dict(os.environ, {"KEYVEN_EXE": r"C:\x\Keyven.exe"}):
            servidor.lanzar_desinstalador(False)
        orden = popen.call_args.args[0]
        copia = Path(orden[2])
        self.addCleanup(shutil.rmtree, copia.parent, ignore_errors=True)
        self.assertEqual(orden[0], sys._base_executable)
        self.assertTrue(copia.is_file())
        self.assertNotEqual(copia.parent, Path(servidor.__file__).parent)
        self.assertEqual(orden[3:], ["--base", str(motor.BASE), "--ejecutable", r"C:\x\Keyven.exe"])
        self.assertEqual(popen.call_args.kwargs["stdout"], servidor.subprocess.DEVNULL)

    def test_pide_conservar_al_desinstalador(self):
        with mock.patch.object(servidor.subprocess, "Popen") as popen:
            servidor.lanzar_desinstalador(True)
        orden = popen.call_args.args[0]
        self.addCleanup(shutil.rmtree, Path(orden[2]).parent, ignore_errors=True)
        self.assertIn("--conservar", orden)

    def test_sin_ejecutable_conocido_no_toca_el_escritorio(self):
        with mock.patch.dict(os.environ, {"KEYVEN_EXE": ""}):  # con PIANOGUIA_HOME puesto
            self.assertIsNone(servidor._ejecutable())

if __name__ == "__main__":
    unittest.main()
