// The app with the import from Plex and writing to it open.
import { plexOpen, plexWrites } from "../../api/imports";
import "../../App";

plexOpen.set(true);
plexWrites.set(true);
