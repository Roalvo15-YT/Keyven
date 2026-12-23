"""El mismo modelo ejecutado con ONNX Runtime: gráficas AMD, Intel y NVIDIA por DirectML,
y el procesador (el doble de rápido que con PyTorch)."""

import importlib.util
import os
import warnings

import torch

SALIDAS = ("reg_onset_output", "reg_offset_output", "frame_output", "velocity_output",
           "reg_pedal_onset_output", "reg_pedal_offset_output", "pedal_frame_output")


def disponible():
    return all(importlib.util.find_spec(m) for m in ("onnxruntime", "onnx"))


def hay_directml():
    if not disponible():
        return False
    import onnxruntime

    return "DmlExecutionProvider" in onnxruntime.get_available_providers()


class _EnTupla(torch.nn.Module):
    """El modelo devuelve un diccionario; ONNX necesita una lista de salidas."""

    def __init__(self, modelo):
        super().__init__()
        self.modelo = modelo

    def forward(self, onda):
        salida = self.modelo(onda)
        return tuple(salida[nombre] for nombre in SALIDAS)


def exportar(modelo, muestras, destino):
    """Convierte el modelo de PyTorch a ONNX. Se hace una vez y queda guardado."""
    temporal = destino.with_name(destino.name + ".tmp")
    envuelto = _EnTupla(modelo).eval()
    with warnings.catch_warnings():
        # El exportador clásico avisa de cosas que aquí no pasan (siempre va un trozo cada vez).
        warnings.simplefilter("ignore")
        torch.onnx.export(envuelto, (torch.zeros(1, muestras),), str(temporal), dynamo=False,
                          opset_version=17, input_names=["onda"], output_names=list(SALIDAS))
    os.replace(temporal, destino)


class Modelo(torch.nn.Module):
    """Se pone en el lugar del modelo de PyTorch: la librería lo usa igual."""

    def __init__(self, ruta, tarjeta=None):
        """`tarjeta`: número de la gráfica para DirectML, o None para el procesador."""
        super().__init__()
        import onnxruntime

        opciones = onnxruntime.SessionOptions()
        opciones.log_severity_level = 3
        if tarjeta is None:
            proveedores = ["CPUExecutionProvider"]
        else:
            # Lo que DirectML exige.
            opciones.enable_mem_pattern = False
            opciones.execution_mode = onnxruntime.ExecutionMode.ORT_SEQUENTIAL
            proveedores = [("DmlExecutionProvider", {"device_id": tarjeta})]
        self.sesion = onnxruntime.InferenceSession(str(ruta), opciones, providers=proveedores)
        # Si la gráfica no arranca, ONNX Runtime sigue con el procesador sin decir nada.
        if tarjeta is not None and "DmlExecutionProvider" not in self.sesion.get_providers():
            raise RuntimeError("DirectML no ha podido usar la tarjeta gráfica.")
        # La librería averigua dónde está el modelo mirando su primer parámetro.
        self.ancla = torch.nn.Parameter(torch.zeros(1), requires_grad=False)

    def forward(self, onda):
        salidas = self.sesion.run(None, {"onda": onda.numpy()})
        return {nombre: torch.from_numpy(valor) for nombre, valor in zip(SALIDAS, salidas)}
