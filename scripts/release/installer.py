"""Add what Heya needs to the Inno Setup script that `nsh package` wrote.

Usage: installer.py SCRIPT VERSION
"""
from pathlib import Path
import sys

ID = "media.heya.client"

# An update of the app replaces its whole folder, so the program that removes
# Heya lies beside it. And Windows shows who made the app, and where help is.
SETUP = """AppPublisher=Heya
AppPublisherURL=https://github.com/HeyaMedia/HeyaClient
AppSupportURL=https://github.com/HeyaMedia/HeyaClient/issues
VersionInfoVersion={version}
UninstallFilesDir={{localappdata}}\\Programs\\Heya Uninstall
"""

# Files that an update brought are not in the installer's list. Name them one by
# one: the folder can be one that the person chose.
REMOVE = """
[UninstallDelete]
Type: filesandordirs; Name: "{app}\\nsh"
Type: filesandordirs; Name: "{app}\\licenses"
Type: files; Name: "{app}\\Heya.exe"
Type: files; Name: "{app}\\libmpv-2.dll"
Type: files; Name: "{app}\\LICENSE"
Type: files; Name: "{app}\\LICENSES.md"
Type: dirifempty; Name: "{app}"

[Code]
<event('CurUninstallStepChanged')>
procedure HeyaOfferToDeleteData(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usPostUninstall then
    Exit;
  if SuppressibleMsgBox('Also delete your settings and the downloaded songs on this computer?' + #13#10 + #13#10 +
    'Choose No to keep them for a later installation. Nothing on your server changes.',
    mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
  begin
    DelTree(ExpandConstant('{userappdata}\\@ID@'), True, True, True);
    DelTree(ExpandConstant('{localappdata}\\@ID@'), True, True, True);
  end;
end;
""".replace("@ID@", ID)


def main(script, version):
    # With a mark at the start Inno Setup reads the file as UTF-8.
    text = script.read_text(encoding="utf-8-sig")
    names = [line.partition("=")[0] for line in SETUP.splitlines()]
    for wanted in ["[Setup]", f"AppId={ID}", "PrivilegesRequired=lowest", "CloseApplications="]:
        if wanted not in text:
            sys.exit(f"The script of nsh package has no {wanted}. Read what changed in Native Shell.")
    for name in names:
        if f"\n{name}=" in text:
            sys.exit(f"nsh package now sets {name} itself.")
    text = text.replace("[Setup]\n", "[Setup]\n" + SETUP.format(version=version), 1)
    script.write_text(text.rstrip() + "\n" + REMOVE, encoding="utf-8-sig", newline="\r\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2])
