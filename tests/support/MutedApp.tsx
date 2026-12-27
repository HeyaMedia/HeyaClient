// The app without sound, for tests that play real media in the native player.
import "../../App";
import { volume } from "../../store";

const mute = () => volume.set(0);
mute();
// Signing in restores the account's settings.
setInterval(mute, 50);
