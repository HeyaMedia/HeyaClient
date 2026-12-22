"""Check that every DLL the packaged app imports can load, and that libmpv does."""
import ctypes
import os
from pathlib import Path
import re
import subprocess
import sys


def dumpbin():
    vswhere = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio" / "Installer" / "vswhere.exe"
    found = subprocess.check_output(
        [str(vswhere), "-latest", "-find", r"VC\Tools\MSVC\**\bin\Hostx64\x64\dumpbin.exe"], text=True
    )
    return found.splitlines()[-1]


def main(app):
    tool = dumpbin()
    os.add_dll_directory(str(app))
    for binary in [app / "Heya.exe", app / "libmpv-2.dll"]:
        listing = subprocess.check_output([tool, "/nologo", "/dependents", str(binary)], text=True)
        for name in re.findall(r"^\s+(\S+\.dll)\s*$", listing, re.MULTILINE | re.IGNORECASE):
            try:
                ctypes.WinDLL(name)
            except OSError as error:
                sys.exit(f"{binary.name} needs {name}: {error}")
    version = ctypes.CDLL(str(app / "libmpv-2.dll")).mpv_client_api_version()
    print(f"All imports resolve; libmpv client API {version >> 16}.{version & 0xFFFF}")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
