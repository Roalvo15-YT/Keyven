"""Comprueba el desinstalador sobre instalaciones de pega en la carpeta temporal."""

import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import desinstalar  # noqa: E402


class Desinstalar(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(temporal.cleanup)
        self.raiz = Path(temporal.name)
        self.base = self.raiz / "datos"
        for fichero in ("app/servidor.py", "canciones/abc/audio.m4a", "modelos/piano_transcription.pth",
                        "venv/Lib/x.pyd", "cache/youtube/x.json", "carpetas.json", "registro.txt", "piano.ico",
                        "python/cpython/python.exe", "herramientas/uv.exe", "instalado.txt", "Keyven.exe"):
            self.crear(self.base / fichero)
        self.exe = self.crear(self.raiz / "Keyven.exe")

    def crear(self, ruta):
        ruta.parent.mkdir(parents=True, exist_ok=True)
        ruta.write_text("x")
        return ruta

    def test_borra_todo_lo_de_keyven(self):
        os.chmod(self.base / "venv/Lib/x.pyd", 0o400)  # los de solo lectura también
        self.assertEqual(desinstalar.desinstalar(self.base, self.exe, paciencia=2), [])
        self.assertFalse(self.base.exists())
        self.assertFalse(self.exe.exists())

    def test_puede_conservar_las_canciones_y_el_ejecutable(self):
        self.assertEqual(desinstalar.desinstalar(self.base, self.exe, conservar=True, paciencia=2), [])
        self.assertFalse(self.exe.exists())
        self.assertEqual(sorted(p.name for p in self.base.iterdir()), ["Keyven.exe", "canciones", "carpetas.json"])
        self.assertTrue((self.base / "canciones/abc/audio.m4a").is_file())

    def test_deja_para_el_final_el_python_con_el_que_corre(self):
        propio = str(self.base / "python" / "cpython" / "python.exe")
        with mock.patch.object(desinstalar.sys, "executable", propio):
            self.assertEqual(desinstalar.desinstalar(self.base, self.exe, paciencia=2), [])
        self.assertEqual([p.name for p in self.base.iterdir()], ["python"])

    @unittest.skipUnless(os.name == "nt", "usa cmd")
    def test_borrar_al_salir_quita_la_carpeta_y_la_base_vacia(self):
        base = self.raiz / "con espacios ñ" / ".pianoguia"
        self.crear(base / "python" / "cpython" / "python.exe")
        desinstalar.borrar_al_salir(base / "python", base)
        limite = time.monotonic() + 20
        while base.exists() and time.monotonic() < limite:
            time.sleep(0.5)
        self.assertFalse(base.exists())

    def test_no_toca_lo_que_no_creo(self):
        ajeno = self.crear(self.base / "mis-cosas" / "nota.txt")
        quedan = desinstalar.desinstalar(self.base, self.exe, paciencia=2)
        self.assertEqual(len(quedan), 1)
        self.assertIn("Keyven no creó", quedan[0])
        self.assertTrue(ajeno.exists())
        self.assertEqual([p.name for p in self.base.iterdir()], ["mis-cosas"])

    def test_rechaza_una_carpeta_que_no_es_una_instalacion(self):
        otra = self.raiz / "documentos"
        cancion = self.crear(otra / "canciones" / "mia.mp3")
        with self.assertRaises(ValueError):
            desinstalar.desinstalar(otra, self.exe, paciencia=2)
        self.assertTrue(cancion.exists())
        self.assertTrue(self.exe.exists())

    @unittest.skipUnless(os.name == "nt", "solo en Windows se bloquean los ficheros abiertos")
    def test_dice_lo_que_no_ha_podido_borrar(self):
        with (self.base / "registro.txt").open("a"):
            quedan = desinstalar.desinstalar(self.base, self.exe, paciencia=1)
        self.assertEqual(quedan, [str(self.base / "registro.txt")])
        self.assertFalse((self.base / "canciones").exists())

    @unittest.skipUnless(os.name == "nt", "enlaces de carpeta de Windows")
    def test_no_sigue_un_enlace_hasta_otra_carpeta(self):
        fuera = self.crear(self.raiz / "mi-musica" / "importante.mp3")
        enlace = self.base / "cache" / "enlace"
        subprocess.run(["cmd", "/c", "mklink", "/J", str(enlace), str(fuera.parent)],
                       check=True, capture_output=True)
        desinstalar.desinstalar(self.base, self.exe, paciencia=2)
        self.assertTrue(fuera.exists())


if __name__ == "__main__":
    unittest.main()
