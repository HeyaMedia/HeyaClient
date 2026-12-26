import { effect, signal, untracked, View } from "nsh";
import { Button } from "../../components/Controls";
import { row } from "../../theme";
import {
  type AdminLibrary,
  libraries,
  type LibraryPath,
  type LibraryPathInput,
} from "../../api/admin";
import { failure } from "../../api/client";
import { FolderBrowser } from "./Folders";
import { Choices, Field, Notice } from "./parts";

type Storage = LibraryPathInput["storage"];
type SignIn = "keep" | "credentials" | "guest";
const storages = [{ id: "local", label: "Local folder" }, { id: "smb", label: "SMB share" }];

export function storageLabel(library: AdminLibrary) {
  const local = library.paths.some((path) => path.storage === "local");
  const smb = library.paths.some((path) => path.storage === "smb");
  return local && smb ? "Local and SMB" : smb ? "SMB" : "Local";
}

export function pathLabel(path: LibraryPath) {
  if (path.storage === "local") return path.path;
  const host = path.host ?? "";
  const address = host.includes(":") ? "[" + host + "]" : host;
  const port = path.port && path.port !== 445 ? ":" + path.port : "";
  return "smb://" + address + port + "/" + path.share + (path.path ? "/" + path.path : "");
}

/** Where the server reads the folder: its own path of a share when that is in use, or the address. */
export const readLabel = (path: LibraryPath) =>
  path.local?.in_use && path.local_path ? path.local_path : pathLabel(path);

/** Names the other address of a share, and why that one is not read. */
export function localPathNote(path: LibraryPath) {
  if (!path.local_path) return "";
  const now = path.local;
  if (!now) return "Local path " + path.local_path + " is not checked yet. Heya reads the share.";
  return now.in_use
    ? pathLabel(path)
    : "Reads the share, not " + path.local_path + ". " + (now.reason ?? "");
}

/** Why the server refused a folder. `share` is what was sent for a shared folder. */
export function pathProblem(error: unknown, share?: { local_path?: string | null }) {
  const { code, detail } = failure(error);
  switch (code) {
    case "invalid_input":
      return "Check the folder and storage settings.";
    case "root_not_allowed":
      return share?.local_path
        ? "The local path must be inside one of the server's approved folders."
        : "Choose a folder inside one of the server's approved folders.";
    case "already_exists":
      return "A library with this name already exists.";
    case "library_path_exists":
      return "This folder is already in the library.";
    case "folder_in_use":
      return typeof detail.library === "string"
        ? "The library " + detail.library + " already reads this folder."
        : "Another library already reads this folder.";
    case "library_path_in_use":
      return "The folder has indexed files or an unfinished scan. You can update its SMB sign-in without moving it.";
    case "library_last_path":
      return "Add another folder before removing the last one.";
    case "scan_active":
      return "Wait for the current scan to finish, then try again.";
    case "smb_unreachable":
      return "Heya could not reach the SMB server. Check the host and port.";
    case "smb_denied":
      return "The SMB server refused access. Check the sign-in and share permissions.";
    case "smb_not_found":
      return "The SMB server could not find the share or folder.";
    case "smb_failed":
      return "The SMB connection failed.";
    case "not_found":
      return "This library or folder no longer exists.";
    default:
      return "Heya could not save the storage change. Try again.";
  }
}

export function pathDraft(roots: string[], current?: LibraryPath) {
  const storage = signal<Storage>(current?.storage ?? "local");
  const local = signal(current?.storage === "local" ? current.path : roots[0] ?? "");
  const folder = signal(current?.storage === "smb" ? current.path : "");
  const host = signal(current?.host ?? "");
  const port = signal(String(current?.port ?? 445));
  const share = signal(current?.share ?? "");
  const mirror = signal(current?.local_path ?? "");
  const signIn = signal<SignIn | "">(
    current?.storage === "smb" ? current.has_credentials ? "keep" : "guest" : "",
  );
  const username = signal("");
  const password = signal("");
  const clear = () => {
    username.set("");
    password.set("");
  };
  const keep = () =>
    current?.storage === "smb" && current.has_credentials &&
    host().trim().replace(/^\[|\]$/g, "").toLowerCase() === current.host &&
    Number(port().trim() || 445) === (current.port ?? 445) && share() === current.share;

  function input(): LibraryPathInput {
    if (storage() === "local") {
      const path = local();
      if (!/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(path)) {
        throw new Error("Enter an absolute folder path.");
      }
      return { storage: "local", path };
    }
    const address = host().trim();
    if (!address || /[\s/@?#\\]/.test(address)) {
      throw new Error("Enter an SMB hostname or IP address.");
    }
    const number = port().trim() || "445";
    if (!/^\d+$/.test(number) || Number(number) < 1 || Number(number) > 65535) {
      throw new Error("Enter a port between 1 and 65535.");
    }
    if (!share() || /^[.]{1,2}$/.test(share()) || /[\\/]/.test(share())) {
      throw new Error("Enter the SMB share name.");
    }
    if (folder().split(/[\\/]/).includes("..")) {
      throw new Error("Choose a folder inside the share.");
    }
    const target = {
      storage: "smb" as const,
      host: address,
      port: Number(number),
      share: share(),
      path: folder(),
      local_path: mirror().trim() === (current?.local_path ?? "") ? undefined : mirror().trim(),
    };
    if (target.local_path && !/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(target.local_path)) {
      throw new Error("Enter the local path as an absolute path.");
    }
    if (signIn() === "guest") return { ...target, guest: true };
    if (signIn() === "keep" && keep()) return target;
    if (signIn() !== "credentials") throw new Error("Choose an SMB sign-in option.");
    if (!username().trim()) throw new Error("Enter an SMB username.");
    return { ...target, username: username(), password: password() };
  }
  return {
    storage,
    local,
    folder,
    host,
    port,
    share,
    mirror,
    signIn,
    username,
    password,
    keep,
    clear,
    input,
  };
}

export function PathFields(
  p: { id: string; draft: ReturnType<typeof pathDraft>; roots: string[] },
) {
  const d = p.draft;
  const browsing = signal(false);
  // The server signs in to an SMB server as one of the saved library folders does.
  const saved = signal<LibraryPath[]>([]);
  let asked = false;
  effect(() => {
    if (d.storage() !== "smb" || asked) return;
    asked = true;
    libraries().then(
      (all) => saved.set(all.flatMap((l) => l.paths).filter((x) => x.storage === "smb")),
      () => {},
    );
  });
  const connection = () => {
    const host = d.host().trim().replace(/^\[|\]$/g, "").toLowerCase();
    const same = saved().filter((x) =>
      x.host?.toLowerCase() === host && (x.port ?? 445) === Number(d.port().trim() || 445)
    );
    return (same.find((x) => x.share?.toLowerCase() === d.share().toLowerCase()) ?? same[0])?.id;
  };
  return (
    <View style={{ gap: 12 }}>
      {browsing()
        ? (
          <FolderBrowser
            connection={d.storage() === "smb" ? connection() : undefined}
            start={d.storage() === "smb"
              ? { share: d.share() || undefined, path: d.folder() || undefined }
              : { path: d.local() || undefined }}
            close={() => browsing.set(false)}
            choose={(at) => {
              if (untracked(d.storage) === "smb") {
                d.share.set(at.share ?? "");
                d.folder.set(at.path ?? "");
              } else d.local.set(at.path ?? "");
              browsing.set(false);
            }}
          />
        )
        : null}
      <Choices
        id={p.id + "-storage"}
        label="Storage"
        items={storages}
        value={d.storage()}
        choose={(id) => {
          if (id === d.storage()) return;
          d.clear();
          d.storage.set(id === "smb" ? "smb" : "local");
        }}
      />
      {d.storage() === "local"
        ? (
          <>
            {p.roots.length
              ? (
                <Choices
                  id={p.id + "-root"}
                  label="Approved folder"
                  items={p.roots.map((root) => ({ id: root, label: root }))}
                  value={d.local()}
                  choose={(root) => d.local.set(root)}
                />
              )
              : null}
            <Field
              id={p.id + "-folder"}
              label="Folder"
              value={d.local()}
              change={d.local.set}
              hint={p.roots.length
                ? "Use an approved folder or a folder inside it."
                : "Enter the absolute path on the server."}
            />
            <View style={row}>
              <Button
                small
                id={p.id + "-browse"}
                icon="folder"
                label="Browse"
                press={() => browsing.set(true)}
              />
            </View>
          </>
        )
        : (
          <>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Field
                id={p.id + "-host"}
                label="Host"
                value={d.host()}
                change={d.host.set}
                autoComplete="off"
                placeholder="nas.local"
              />
              <Field
                id={p.id + "-port"}
                label="Port"
                value={d.port()}
                change={d.port.set}
                placeholder="445"
              />
            </View>
            <Field id={p.id + "-share"} label="Share" value={d.share()} change={d.share.set} />
            <Field
              id={p.id + "-share-folder"}
              label="Folder in the share"
              value={d.folder()}
              change={d.folder.set}
              hint="Leave empty to use the whole share."
            />
            <Field
              id={p.id + "-local"}
              label="Local path (optional)"
              value={d.mirror()}
              change={d.mirror.set}
              hint="The same folder on the server's own disks. Heya reads it there when the files match, and from the share otherwise."
            />
            {connection()
              ? (
                <View style={row}>
                  <Button
                    small
                    id={p.id + "-browse"}
                    icon="folder"
                    label="Browse"
                    press={() => browsing.set(true)}
                  />
                </View>
              )
              : null}
            <Choices
              id={p.id + "-sign-in"}
              label="Sign-in"
              items={[
                ...(d.keep() ? [{ id: "keep", label: "Keep stored sign-in" }] : []),
                { id: "credentials", label: "Username and password" },
                { id: "guest", label: "Guest" },
              ]}
              value={d.signIn()}
              choose={(id) => {
                if (id === d.signIn()) return;
                d.clear();
                if (id === "keep" || id === "credentials" || id === "guest") d.signIn.set(id);
              }}
            />
            {d.signIn() === "credentials"
              ? (
                <>
                  <Field
                    id={p.id + "-username"}
                    label="Username"
                    value={d.username()}
                    change={d.username.set}
                    autoComplete="off"
                  />
                  <Field
                    id={p.id + "-password"}
                    label="Password"
                    value={d.password()}
                    change={d.password.set}
                    masked
                    autoComplete="new-password"
                  />
                </>
              )
              : d.signIn() === "guest" && d.keep()
              ? (
                <Notice
                  tone="fair"
                  text="Saving guest access clears this folder's stored sign-in."
                />
              )
              : null}
          </>
        )}
    </View>
  );
}

export const readPath = (draft: ReturnType<typeof pathDraft>) => untracked(draft.input);
