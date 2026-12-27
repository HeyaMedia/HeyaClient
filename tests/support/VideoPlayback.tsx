import { mount, signal, Text, View } from "nsh";
import { restore, signOut } from "../../api/client";
import { webPlaybackProfile } from "../../api/files";
import { openPlay, type ServerPlayback } from "../../api/library";
import { streamStart } from "../../api/play";
import { Button } from "../../components/Controls";
import { currentVideoLoad } from "../../player/NativeVideo";
import { endWebVideo, webSession } from "../../player/WebVideo";
import { position, repeat } from "../../store";

function Loaded(p: { remote: ServerPlayback }) {
  const { remote } = p;
  const web = webSession(remote);
  const source = remote.source();
  const old = { remote, playbackId: source.playback.id, generation: 1 };
  return (
    <View>
      <Text>
        {remote.source().playback.id + " at " + streamStart(remote.source().playback.plan)}
      </Text>
      <Text>{remote.warning()}</Text>
      <Button id="advance" label="Advance" press={() => void remote.next(false)} />
      <Button id="cancel" label="Cancel Next" press={remote.cancelNext} />
      <Button
        id="end"
        label="Send browser EOF"
        press={() => endWebVideo(remote, remote.source().duration)}
      />
      <Button id="repeat" label="Set music repeat one" press={() => repeat.set("one")} />
      <Button
        id="old-time"
        label="Report late native time"
        press={() => {
          if (currentVideoLoad(old, 1)) remote.update(58);
          if (
            currentVideoLoad({ ...old, playbackId: remote.source().playback.id, generation: 2 }, 1)
          ) remote.update(59);
        }}
      />
      <Button
        id="progress"
        label="Report progress"
        press={() => {
          position.set(17);
          remote.update(17);
        }}
      />
      <Button id="retry" label="Retry browser playback" press={web.retry} />
      <Button id="close" label="Close" press={() => void remote.close()} />
      <Button id="sign-out" label="Sign out" press={() => void signOut()} />
    </View>
  );
}

function VideoPlayback() {
  const remote = signal<ServerPlayback | undefined>(undefined);
  void restore().then(() => openPlay({ item: "film", intent: "resume" }, webPlaybackProfile()))
    .then(remote.set);
  return <View>{remote() ? <Loaded remote={remote()!} /> : null}</View>;
}

mount(VideoPlayback);
