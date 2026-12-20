use std::ptr::NonNull;

use block2::RcBlock;
use objc2::{AnyThread, rc::Retained, runtime::AnyObject};
use objc2_app_kit::NSImage;
use objc2_foundation::{NSArray, NSData, NSDictionary, NSNumber, NSString};
use objc2_media_player::{
    MPChangePlaybackPositionCommandEvent, MPMediaItemArtwork, MPMediaItemPropertyAlbumTitle,
    MPMediaItemPropertyArtist, MPMediaItemPropertyArtwork, MPMediaItemPropertyPlaybackDuration,
    MPMediaItemPropertyTitle, MPNowPlayingInfoCenter, MPNowPlayingInfoMediaType,
    MPNowPlayingInfoPropertyElapsedPlaybackTime, MPNowPlayingInfoPropertyIsLiveStream,
    MPNowPlayingInfoPropertyMediaType, MPNowPlayingInfoPropertyPlaybackRate,
    MPNowPlayingPlaybackState, MPRemoteCommand, MPRemoteCommandCenter, MPRemoteCommandEvent,
    MPRemoteCommandHandlerStatus,
};

use super::{Command, NowPlayingInfo, Sender};

type Dictionary = NSDictionary<NSString, AnyObject>;

pub(super) struct Session {
    center: Retained<MPNowPlayingInfoCenter>,
    handlers: Vec<Handler>,
    info: Option<NowPlayingInfo>,
    cover: Option<Retained<MPMediaItemArtwork>>,
}

struct Handler {
    command: Retained<MPRemoteCommand>,
    token: Retained<AnyObject>,
}

impl Handler {
    fn new(
        command: Retained<MPRemoteCommand>,
        sender: Sender,
        decode: impl Fn(&MPRemoteCommandEvent) -> Option<Command> + 'static,
    ) -> Self {
        let block = RcBlock::new(move |event: NonNull<MPRemoteCommandEvent>| {
            // SAFETY: MediaPlayer supplies a valid event for this callback's lifetime.
            if let Some(action) = decode(unsafe { event.as_ref() })
                && sender.unbounded_send(action).is_ok()
            {
                return MPRemoteCommandHandlerStatus::Success;
            }
            MPRemoteCommandHandlerStatus::CommandFailed
        });
        // SAFETY: The block has MediaPlayer's signature and captures a thread-safe sender.
        let token = unsafe { command.addTargetWithHandler(&block) };
        Self { command, token }
    }
}

impl Drop for Handler {
    fn drop(&mut self) {
        // SAFETY: This token came from this command's addTargetWithHandler call.
        unsafe {
            self.command.setEnabled(false);
            self.command.removeTarget(Some(&self.token));
        }
    }
}

impl Session {
    pub(super) fn new(sender: Sender) -> Result<Self, String> {
        // SAFETY: Session creation runs on the main thread. All getters return framework commands.
        let (center, mut handlers, seek) = unsafe {
            let remote = MPRemoteCommandCenter::sharedCommandCenter();
            let forward = remote.skipForwardCommand();
            let backward = remote.skipBackwardCommand();
            let intervals = NSArray::from_retained_slice(&[NSNumber::numberWithDouble(10.0)]);
            forward.setPreferredIntervals(&intervals);
            backward.setPreferredIntervals(&intervals);
            let handlers: Vec<_> = [
                (remote.playCommand(), Command::Play),
                (remote.pauseCommand(), Command::Pause),
                (remote.togglePlayPauseCommand(), Command::Toggle),
                (remote.stopCommand(), Command::Stop),
                (remote.nextTrackCommand(), Command::Next),
                (remote.previousTrackCommand(), Command::Previous),
                (forward.into_super(), Command::Skip(10.0)),
                (backward.into_super(), Command::Skip(-10.0)),
            ]
            .into_iter()
            .map(|(command, action)| {
                Handler::new(command, sender.clone(), move |_| Some(action.clone()))
            })
            .collect();
            (
                MPNowPlayingInfoCenter::defaultCenter(),
                handlers,
                remote.changePlaybackPositionCommand(),
            )
        };
        handlers.push(Handler::new(seek.into_super(), sender, |event| {
            let event = event.downcast_ref::<MPChangePlaybackPositionCommandEvent>()?;
            // SAFETY: The dynamic class check verifies the seek event type.
            Some(Command::Seek(unsafe { event.positionTime() }))
        }));
        Ok(Self {
            center,
            handlers,
            info: None,
            cover: None,
        })
    }

    pub(super) fn update(&mut self, info: NowPlayingInfo) {
        if self.info.as_ref().and_then(|i| i.artwork.as_ref()) != info.artwork.as_ref() {
            self.cover = None;
        }
        let enabled = |info: &NowPlayingInfo| {
            let seek = info.can_seek();
            [
                true,
                true,
                true,
                true,
                info.next,
                info.previous,
                seek && info.skip,
                seek && info.skip,
                seek,
            ]
        };
        if self.info.as_ref().map(enabled) != Some(enabled(&info)) {
            for (handler, on) in self.handlers.iter().zip(enabled(&info)) {
                // SAFETY: These commands and their handlers were obtained from the shared center.
                unsafe { handler.command.setEnabled(on) };
            }
        }
        let paused = info.paused;
        self.publish(&info);
        if self.info.as_ref().map(|previous| previous.paused) != Some(paused) {
            // SAFETY: Runs on the main thread with one of MediaPlayer's playback states.
            unsafe {
                self.center.setPlaybackState(if paused {
                    MPNowPlayingPlaybackState::Paused
                } else {
                    MPNowPlayingPlaybackState::Playing
                })
            };
        }
        self.info = Some(info);
    }

    pub(super) fn artwork(&mut self, source: String, data: Vec<u8>) {
        let Some(info) = self
            .info
            .as_ref()
            .filter(|info| info.artwork.as_deref() == Some(&source))
        else {
            return;
        };
        let Some(image) = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(&data))
        else {
            return;
        };
        let size = image.size();
        if size.width <= 0.0 || size.height <= 0.0 {
            return;
        }
        let request = RcBlock::new(move |_| NonNull::from(&*image));
        // SAFETY: The copied block retains its NSImage and returns a valid pointer on every call.
        self.cover = Some(unsafe {
            MPMediaItemArtwork::initWithBoundsSize_requestHandler(
                MPMediaItemArtwork::alloc(),
                size,
                &request,
            )
        });
        self.publish(info);
    }

    fn publish(&self, info: &NowPlayingInfo) {
        let dictionary = dictionary(info, self.cover.as_deref());
        // SAFETY: The dictionary uses the documented property keys and value types.
        unsafe { self.center.setNowPlayingInfo(Some(&dictionary)) };
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        // SAFETY: The shared center is used on the main thread. Nil clears its dictionary.
        unsafe {
            self.center.setNowPlayingInfo(None);
            self.center
                .setPlaybackState(MPNowPlayingPlaybackState::Stopped);
        }
    }
}

fn dictionary(info: &NowPlayingInfo, artwork: Option<&MPMediaItemArtwork>) -> Retained<Dictionary> {
    let title = NSString::from_str(&info.title);
    let artist = NSString::from_str(&info.artist);
    let album = NSString::from_str(&info.album);
    let duration = info.duration.map(NSNumber::numberWithDouble);
    let position = NSNumber::numberWithDouble(info.position);
    let rate = NSNumber::numberWithDouble(if info.paused { 0.0 } else { info.rate });
    let live = NSNumber::numberWithBool(info.live);
    let media = if info.video {
        MPNowPlayingInfoMediaType::Video
    } else {
        MPNowPlayingInfoMediaType::Audio
    };
    let media = NSNumber::numberWithUnsignedInteger(media.0);

    // SAFETY: MediaPlayer exports immutable, process-lifetime NSString constants.
    let mut fields: Vec<(&NSString, &AnyObject)> = unsafe {
        vec![
            (MPMediaItemPropertyTitle, &*title),
            (MPMediaItemPropertyArtist, &*artist),
            (MPMediaItemPropertyAlbumTitle, &*album),
            (MPNowPlayingInfoPropertyPlaybackRate, &*rate),
            (MPNowPlayingInfoPropertyIsLiveStream, &*live),
            (MPNowPlayingInfoPropertyMediaType, &*media),
        ]
    };
    // SAFETY: These are also immutable MediaPlayer property keys.
    unsafe {
        if let Some(duration) = duration.as_deref() {
            fields.push((MPMediaItemPropertyPlaybackDuration, duration));
        }
        if !info.live {
            fields.push((MPNowPlayingInfoPropertyElapsedPlaybackTime, &*position));
        }
        if let Some(artwork) = artwork {
            fields.push((MPMediaItemPropertyArtwork, artwork));
        }
    }
    let (keys, values): (Vec<_>, Vec<_>) = fields.into_iter().unzip();
    Dictionary::from_slices(&keys, &values)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item() -> NowPlayingInfo {
        NowPlayingInfo {
            id: "episode".into(),
            title: "Pilot".into(),
            artist: "The Series".into(),
            album: "Season 1".into(),
            artwork: None,
            duration: Some(3000.0),
            position: 11.5,
            rate: 1.25,
            paused: false,
            live: false,
            video: true,
            next: true,
            previous: false,
            skip: true,
        }
    }

    #[test]
    fn dictionary_contains_metadata_and_playing_timeline() {
        let info = dictionary(&item(), None);
        let text = |key| {
            info.objectForKey(key)
                .unwrap()
                .downcast_ref::<NSString>()
                .unwrap()
                .to_string()
        };
        let number = |key| {
            info.objectForKey(key)
                .unwrap()
                .downcast_ref::<NSNumber>()
                .unwrap()
                .as_f64()
        };
        // SAFETY: The framework keys are immutable NSString constants.
        unsafe {
            assert_eq!(text(MPMediaItemPropertyTitle), "Pilot");
            assert_eq!(text(MPMediaItemPropertyArtist), "The Series");
            assert_eq!(text(MPMediaItemPropertyAlbumTitle), "Season 1");
            assert_eq!(number(MPMediaItemPropertyPlaybackDuration), 3000.0);
            assert_eq!(number(MPNowPlayingInfoPropertyElapsedPlaybackTime), 11.5);
            assert_eq!(number(MPNowPlayingInfoPropertyPlaybackRate), 1.25);
            assert_eq!(number(MPNowPlayingInfoPropertyMediaType), 2.0);
        }
    }

    #[test]
    fn paused_live_stream_has_no_timeline() {
        let info = dictionary(
            &NowPlayingInfo {
                paused: true,
                live: true,
                duration: None,
                ..item()
            },
            None,
        );
        // SAFETY: The framework keys are immutable NSString constants.
        unsafe {
            assert!(
                info.objectForKey(MPNowPlayingInfoPropertyElapsedPlaybackTime)
                    .is_none()
            );
            assert!(
                info.objectForKey(MPMediaItemPropertyPlaybackDuration)
                    .is_none()
            );
            assert!(info.objectForKey(MPMediaItemPropertyArtwork).is_none());
            assert_eq!(
                info.objectForKey(MPNowPlayingInfoPropertyPlaybackRate)
                    .unwrap()
                    .downcast_ref::<NSNumber>()
                    .unwrap()
                    .as_f64(),
                0.0
            );
            assert!(
                info.objectForKey(MPNowPlayingInfoPropertyIsLiveStream)
                    .unwrap()
                    .downcast_ref::<NSNumber>()
                    .unwrap()
                    .as_bool()
            );
        }
    }
}
