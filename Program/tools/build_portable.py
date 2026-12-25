"""Add Python and the packages to the release ZIP, so it starts without an installation or a network.

Run tools/package_release.py first. This needs 64-bit Windows, Python 3.13 with pip, and a network connection.
"""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile

PYTHON = "3.13.14"
PYTHON_SHA256 = "90b4e5b9898b72d744650524bff92377c367f44bd5fbd09e3148656c080ad907"
# The app folder is one level above the runtime folder.
SEARCH_PATH = "python313.zip\n.\nLib\\site-packages\n..\n"
# Files from a downloaded ZIP carry a mark from Windows, and .NET refuses to load marked assemblies
# unless the program that loads them allows it. This only applies to the bundled python.exe.
DOTNET_CONFIG = """<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <runtime>
    <loadFromRemoteSources enabled="true"/>
  </runtime>
</configuration>
"""
UNUSED = ("bin/", "webview/lib/pywebview-android.jar")


def main():
    if sys.version_info[:2] != (3, 13):
        raise SystemExit("Use Python 3.13, the version of the bundled runtime.")
    root = Path(__file__).resolve().parent.parent
    name = "EDM Studio v" + (root / "VERSION").read_text(encoding="utf-8").strip()
    folder = root.parent / "Download"
    small = folder / f"{name.replace(chr(32), chr(45))}.zip"
    large = folder / f"{small.stem}-Portable.zip"
    if large.exists():
        raise SystemExit(f"{large} already exists.")
    with TemporaryDirectory() as folder:
        runtime = Path(folder) / "runtime"
        with urlopen(f"https://www.python.org/ftp/python/{PYTHON}/python-{PYTHON}-embed-amd64.zip") as response:
            data = response.read()
        if sha256(data).hexdigest() != PYTHON_SHA256:
            raise SystemExit("The downloaded Python does not match the expected file.")
        package = Path(folder) / "python.zip"
        package.write_bytes(data)
        with ZipFile(package) as archive:
            archive.extractall(runtime)
        (runtime / "python313._pth").write_text(SEARCH_PATH, encoding="ascii")
        (runtime / "python.exe.config").write_text(DOTNET_CONFIG, encoding="utf-8")
        packages = runtime / "Lib" / "site-packages"
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--no-deps", "--no-compile",
                        "--target", str(packages), "-r", str(root / "tools" / "requirements-portable.txt")], check=True)
        draft = large.with_suffix(".tmp")
        try:
            draft.write_bytes(small.read_bytes())
            with ZipFile(draft, "a", ZIP_DEFLATED, compresslevel=9) as archive:
                for path in sorted(runtime.rglob("*")):
                    inside = path.relative_to(packages).as_posix() if packages in path.parents else ""
                    if path.is_file() and "__pycache__" not in path.parts and not inside.startswith(UNUSED):
                        archive.write(path, f"{name}/Program/runtime/{path.relative_to(runtime).as_posix()}")
            draft.replace(large)
        finally:
            draft.unlink(missing_ok=True)
    print(large)


if __name__ == "__main__":
    main()
