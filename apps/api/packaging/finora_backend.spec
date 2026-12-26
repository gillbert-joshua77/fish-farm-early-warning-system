# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for the FINORA bundled demo backend (one-folder bundle).

Build from ``apps/desktop`` with::

    ../../.venv/Scripts/python.exe -m PyInstaller --noconfirm --clean \
        --distpath pyi/backend --workpath pyi/work \
        ../api/packaging/finora_backend.spec

The bundle is written to ``pyi/backend/finora-backend/`` and is copied into the
packaged Electron application as ``resources/backend/finora-backend``.
"""

import os

from PyInstaller.utils.hooks import collect_submodules

SPECPATH_ABS = os.path.abspath(SPECPATH)
API_DIR = os.path.abspath(os.path.join(SPECPATH_ABS, ".."))

# Uvicorn selects its loop and protocol implementations at import time, so its
# submodules are not visible to static analysis.
hiddenimports = collect_submodules("uvicorn") + collect_submodules("app")

a = Analysis(
    [os.path.join(SPECPATH_ABS, "finora_backend.py")],
    pathex=[API_DIR],
    binaries=[],
    datas=[],
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    # Build-only and dataset tooling are never part of the packaged runtime.
    excludes=["tkinter", "pytest", "alembic", "tests", "data_prep"],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="finora-backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="finora-backend",
)
