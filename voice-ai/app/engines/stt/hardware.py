"""Hardware and runtime capability detection for CPU/GPU STT inference."""

from __future__ import annotations

import ctypes
import importlib.util
import os
import platform
import shutil
import sys
from pathlib import Path
from typing import Any

from pydantic import BaseModel


class HardwareProfile(BaseModel):
    cpu_architecture: str
    cpu_name: str | None = None
    logical_cores: int
    total_ram_mb: int | None = None
    available_ram_mb: int | None = None
    disk_free_gb: float
    python_version: str
    os_platform: str
    cuda_available: bool = False
    supported_backends: list[str]
    recommended_model: str
    recommended_compute_type: str


def _get_memory_info_mb() -> tuple[int | None, int | None]:
    """Read total and available physical RAM without requiring psutil."""
    if sys.platform == "win32":

        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        stat = MEMORYSTATUSEX()
        stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
            return (
                int(stat.ullTotalPhys // (1024 * 1024)),
                int(stat.ullAvailPhys // (1024 * 1024)),
            )
        return None, None

    try:
        meminfo: dict[str, int] = {}
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                parts = line.split(":")
                if len(parts) == 2:
                    key = parts[0].strip()
                    val = parts[1].strip().split()[0]
                    meminfo[key] = int(val)
        total = meminfo.get("MemTotal")
        avail = meminfo.get("MemAvailable")
        return (
            total // 1024 if total is not None else None,
            avail // 1024 if avail is not None else None,
        )
    except OSError:
        return None, None


def _module_installed(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def detect_hardware(disk_path: str | Path = ".") -> HardwareProfile:
    """Inspect current host capabilities safely without downloading any models."""
    total_ram_mb, available_ram_mb = _get_memory_info_mb()
    disk_usage = shutil.disk_usage(str(disk_path))
    disk_free_gb = round(disk_usage.free / (1024**3), 2)

    backends: list[str] = ["cpu-energy-vad"]
    if _module_installed("faster_whisper"):
        backends.append("faster-whisper-cpu")
    if _module_installed("ctranslate2"):
        backends.append("ctranslate2")
    if _module_installed("onnxruntime"):
        backends.append("onnxruntime")

    cuda_available = False
    if _module_installed("ctranslate2"):
        try:
            import ctranslate2

            cuda_available = int(ctranslate2.get_cuda_device_count()) > 0
            if cuda_available:
                backends.append("faster-whisper-cuda")
        except Exception:
            cuda_available = False

    if cuda_available:
        recommended_model = "small"
        recommended_compute_type = "float16"
    elif available_ram_mb is not None and available_ram_mb < 1500:
        recommended_model = "tiny"
        recommended_compute_type = "int8"
    else:
        recommended_model = "base"
        recommended_compute_type = "int8"

    return HardwareProfile(
        cpu_architecture=platform.machine() or "unknown",
        cpu_name=platform.processor() or None,
        logical_cores=os.cpu_count() or 1,
        total_ram_mb=total_ram_mb,
        available_ram_mb=available_ram_mb,
        disk_free_gb=disk_free_gb,
        python_version=platform.python_version(),
        os_platform=platform.platform(),
        cuda_available=cuda_available,
        supported_backends=backends,
        recommended_model=recommended_model,
        recommended_compute_type=recommended_compute_type,
    )


def summarize_hardware_dict(disk_path: str | Path = ".") -> dict[str, Any]:
    return detect_hardware(disk_path).model_dump()
