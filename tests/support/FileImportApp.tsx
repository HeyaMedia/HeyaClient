// The app with a file that is picked already.
import { pickImportFile } from "../../pages/settings/FileImport";
import "../../App";

const picked = { name: "Playlist1.json", file: new Blob(["{}"]) };
pickImportFile.set(() => Promise.resolve(picked));
