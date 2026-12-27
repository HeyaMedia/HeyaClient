"""Install, start, renew and remove Heya on this Windows, as a person would.

Usage: check-installer.py SETUP ZIP VERSION
It changes the account that runs it. Run it on a machine for tests only.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import winreg
import zipfile

ID = "media.heya.client"
KEY = rf"Software\Microsoft\Windows\CurrentVersion\Uninstall\{ID}_is1"
LOCAL = Path(os.environ["LOCALAPPDATA"])
ROAMING = Path(os.environ["APPDATA"])
APP = LOCAL / "Programs" / "Heya"
ENTRY = ROAMING / "Microsoft/Windows/Start Menu/Programs/Heya.lnk"
SILENT = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]


def value(name):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY) as key:
            return winreg.QueryValueEx(key, name)[0]
    except FileNotFoundError:
        return None


def until(what, test, seconds=60):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            print("ok:", what, flush=True)
            return
        time.sleep(0.5)
    sys.exit(f"failed: {what}")


def install(setup):
    log = Path(os.environ.get("RUNNER_TEMP", ".")) / "setup.log"
    code = subprocess.run([str(setup), *SILENT, f"/LOG={log}"], timeout=300).returncode
    if code:
        print(log.read_text(encoding="utf-8-sig", errors="replace")[-4000:])
        sys.exit(f"failed: the installer ended with {code}")


def main(setup, archive, version):
    if value("DisplayVersion") or APP.exists():
        sys.exit("Heya is installed here already. This test would remove it.")
    install(setup)
    until("the program and libmpv are there", lambda: (APP / "Heya.exe").is_file() and (APP / "libmpv-2.dll").is_file())
    until("the start menu names it", ENTRY.is_file)
    until("Installed apps names the version", lambda: value("DisplayVersion") == version)

    # An update of the app leaves the old version in Installed apps. The app
    # mends that when it starts, which also shows that it starts.
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY, 0, winreg.KEY_SET_VALUE) as key:
        winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, "0.0.1")
    app = subprocess.Popen([str(APP / "Heya.exe")])
    until("the app starts and mends its version", lambda: value("DisplayVersion") == version, 90)
    time.sleep(10)
    if app.poll() is not None:
        sys.exit(f"failed: the app ended by itself with {app.returncode}")
    print("ok: the app still runs after ten seconds")

    install(setup)
    until("installing again closes the running app", lambda: app.poll() is not None)

    # What the app's own update does: another folder takes the place.
    old = APP.with_name(".old-heya")
    APP.rename(old)
    with zipfile.ZipFile(archive) as files:
        files.extractall(APP.parent)
    shutil.rmtree(old)
    data = [folder for folder in (ROAMING / ID, LOCAL / ID) if folder.exists()]
    print("data folders:", *data)
    if not data:
        sys.exit("failed: the app has its data in another place than the installer thinks")
    remove = value("UninstallString").strip('"')
    subprocess.run([remove, *SILENT], check=True, timeout=300)
    until("the program is gone after an update too", lambda: not APP.exists())
    until("Installed apps does not name it", lambda: value("DisplayVersion") is None)
    until("the start menu does not name it", lambda: not ENTRY.exists())
    if not all(folder.exists() for folder in data):
        sys.exit("failed: the settings are gone without a question")
    print("ok: the settings stay")
    print("left beside it:", *[p.name for p in APP.parent.iterdir()])


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3])
