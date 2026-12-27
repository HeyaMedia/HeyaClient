// The app with parties, against a sample in place of a server.
// A test answers "http://friends.test/" with what friends do, such as "invite message".
import "../../App";
import { Storage, untracked } from "nsh";
import { asked, friends, openParties } from "./partySample";

openParties();
setInterval(async () => {
  const words = await fetch("http://friends.test/").then((r) => r.text()).catch(() => "");
  for (const word of words.split(" ")) friends[word]?.();
  await Storage.setItem("test.asked", untracked(asked).join("\n"));
}, 100);
