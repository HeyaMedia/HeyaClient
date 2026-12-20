use ::windows::{
    Foundation::{TimeSpan, TypedEventHandler, Uri},
    Media::{
        MediaPlaybackStatus, MediaPlaybackType, Playback::MediaPlayer,
        PlaybackPositionChangeRequestedEventArgs, SystemMediaTransportControls,
        SystemMediaTransportControlsButton as Button,
        SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsDisplayUpdater, SystemMediaTransportControlsTimelineProperties,
    },
    Storage::Streams::{DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference},
    Win32::{
        Foundation::RPC_E_CHANGED_MODE,
        System::WinRT::{
            RO_INIT_MULTITHREADED, RO_INIT_SINGLETHREADED, RoInitialize, RoUninitialize,
        },
    },
    core::{HSTRING, Ref, Result},
};

use super::{Command, NowPlayingInfo, Sender};

pub(super) struct Session {
    controls: SystemMediaTransportControls,
    player: MediaPlayer,
    button: i64,
    seek: Option<i64>,
    info: Option<NowPlayingInfo>,
    _apartment: Apartment,
}

struct Apartment;

impl Apartment {
    fn new() -> Result<Self> {
        // SAFETY: Initialization and its matching drop run on the same thread.
        unsafe {
            match RoInitialize(RO_INIT_SINGLETHREADED) {
                Err(error) if error.code() == RPC_E_CHANGED_MODE => {
                    RoInitialize(RO_INIT_MULTITHREADED)?
                }
                result => result?,
            }
        }
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: A successful RoInitialize on this thread created this guard.
        unsafe { RoUninitialize() };
    }
}

impl Session {
    pub(super) fn new(sender: Sender) -> std::result::Result<Self, String> {
        Self::open(sender).map_err(|error| error.to_string())
    }

    fn open(sender: Sender) -> Result<Self> {
        let apartment = Apartment::new()?;
        // This player only supplies the system controls. Heya retains audio and video playback.
        let player = MediaPlayer::new()?;
        player.CommandManager()?.SetIsEnabled(false)?;
        let controls = player.SystemMediaTransportControls()?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsStopEnabled(true)?;

        let buttons = sender.clone();
        let button = controls.ButtonPressed(&TypedEventHandler::new(
            move |_, args: Ref<SystemMediaTransportControlsButtonPressedEventArgs>| {
                let Some(args) = args.as_ref() else {
                    return Ok(());
                };
                let action = match args.Button()? {
                    Button::Play => Command::Play,
                    Button::Pause => Command::Pause,
                    Button::Stop => Command::Stop,
                    Button::Next => Command::Next,
                    Button::Previous => Command::Previous,
                    Button::FastForward => Command::Skip(10.0),
                    Button::Rewind => Command::Skip(-10.0),
                    _ => return Ok(()),
                };
                let _ = buttons.unbounded_send(action);
                Ok(())
            },
        ))?;
        let mut session = Self {
            controls,
            player,
            button,
            seek: None,
            info: None,
            _apartment: apartment,
        };
        session.seek = Some(session.controls.PlaybackPositionChangeRequested(
            &TypedEventHandler::new(
                move |_, args: Ref<PlaybackPositionChangeRequestedEventArgs>| {
                    if let Some(args) = args.as_ref() {
                        let seconds =
                            args.RequestedPlaybackPosition()?.Duration as f64 / 10_000_000.0;
                        let _ = sender.unbounded_send(Command::Seek(seconds));
                    }
                    Ok(())
                },
            ),
        )?);
        Ok(session)
    }

    pub(super) fn update(&mut self, info: NowPlayingInfo) {
        if self.publish(&info).is_ok() {
            self.info = Some(info);
        }
    }

    fn publish(&self, info: &NowPlayingInfo) -> Result<()> {
        if self.info.as_ref().is_none_or(|old| {
            (
                old.id.as_str(),
                old.title.as_str(),
                old.artist.as_str(),
                old.album.as_str(),
                old.video,
                &old.artwork,
            ) != (
                info.id.as_str(),
                info.title.as_str(),
                info.artist.as_str(),
                info.album.as_str(),
                info.video,
                &info.artwork,
            )
        }) {
            let display = self.controls.DisplayUpdater()?;
            if self
                .info
                .as_ref()
                .is_none_or(|old| old.artwork != info.artwork || old.video != info.video)
            {
                display.ClearAll()?;
                if let Some(url) = info
                    .artwork
                    .as_deref()
                    .filter(|url| url.starts_with("https://") || url.starts_with("http://"))
                    && let Ok(uri) = Uri::CreateUri(&HSTRING::from(url))
                    && let Ok(cover) = RandomAccessStreamReference::CreateFromUri(&uri)
                {
                    let _ = display.SetThumbnail(&cover);
                }
            }
            metadata(&display, info)?;
            display.Update()?;
        }

        self.controls.SetIsNextEnabled(info.next)?;
        self.controls.SetIsPreviousEnabled(info.previous)?;
        self.controls
            .SetIsFastForwardEnabled(info.skip && info.can_seek())?;
        self.controls
            .SetIsRewindEnabled(info.skip && info.can_seek())?;
        self.controls.SetPlaybackStatus(if info.paused {
            MediaPlaybackStatus::Paused
        } else {
            MediaPlaybackStatus::Playing
        })?;
        self.controls.SetPlaybackRate(info.rate)?;
        let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
        let end = ticks(info.duration.unwrap_or_default());
        timeline.SetStartTime(ticks(0.0))?;
        timeline.SetMinSeekTime(ticks(0.0))?;
        timeline.SetEndTime(end)?;
        timeline.SetMaxSeekTime(end)?;
        timeline.SetPosition(ticks(info.position))?;
        self.controls.UpdateTimelineProperties(&timeline)?;
        self.controls.SetIsEnabled(true)
    }

    pub(super) fn artwork(&mut self, source: String, data: Vec<u8>) {
        if self.info.as_ref().and_then(|info| info.artwork.as_deref()) != Some(&source) {
            return;
        }
        let _ = (|| -> Result<()> {
            let stream = InMemoryRandomAccessStream::new()?;
            let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
            writer.WriteBytes(&data)?;
            writer.StoreAsync()?.join()?;
            writer.DetachStream()?;
            let cover = RandomAccessStreamReference::CreateFromStream(&stream)?;
            let display = self.controls.DisplayUpdater()?;
            display.SetThumbnail(&cover)?;
            display.Update()
        })();
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.controls.SetPlaybackStatus(MediaPlaybackStatus::Closed);
        let _ = self.controls.SetIsEnabled(false);
        let _ = self.controls.RemoveButtonPressed(self.button);
        if let Some(seek) = self.seek {
            let _ = self.controls.RemovePlaybackPositionChangeRequested(seek);
        }
        let _ = self.player.Close();
    }
}

fn metadata(
    display: &SystemMediaTransportControlsDisplayUpdater,
    info: &NowPlayingInfo,
) -> Result<()> {
    if info.video {
        display.SetType(MediaPlaybackType::Video)?;
        let video = display.VideoProperties()?;
        video.SetTitle(&HSTRING::from(&info.title))?;
        let subtitle = [info.artist.as_str(), info.album.as_str()]
            .into_iter()
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        video.SetSubtitle(&HSTRING::from(subtitle))
    } else {
        display.SetType(MediaPlaybackType::Music)?;
        let audio = display.MusicProperties()?;
        audio.SetTitle(&HSTRING::from(&info.title))?;
        audio.SetArtist(&HSTRING::from(&info.artist))?;
        audio.SetAlbumTitle(&HSTRING::from(&info.album))
    }
}

fn ticks(seconds: f64) -> TimeSpan {
    TimeSpan {
        Duration: (seconds * 10_000_000.0).round() as i64,
    }
}
