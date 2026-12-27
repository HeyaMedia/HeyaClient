//! What the engine did and will do at a change of songs, and why, for listeners who want
//! to know. The callback fills these in where it decides, so nothing is guessed later.

use super::beats::Plan;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Way {
    Cut,
    Gapless,
    Seconds,
    MixRamp,
    Dj,
}

impl Way {
    pub fn name(self) -> &'static str {
        match self {
            Self::Cut => "cut",
            Self::Gapless => "gapless",
            Self::Seconds => "seconds",
            Self::MixRamp => "mixramp",
            Self::Dj => "dj",
        }
    }
}

/// Which of the two songs a reason is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Which {
    Song,
    Next,
}

impl Which {
    pub fn name(self) -> &'static str {
        match self {
            Self::Song => "song",
            Self::Next => "next",
        }
    }
}

/// Why the songs do not meet more closely.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Why {
    SameAlbum,
    /// Beats a minute of both.
    TemposApart(f64, f64),
    NoSteadyBeat(Which),
    BeatsNotMeasured(Which),
    NoPlace,
    DjOff,
    EndsNotMeasured(Which),
    /// The listener chose this way.
    Chosen,
    Skipped,
    Off,
}

impl Why {
    pub fn code(self) -> &'static str {
        match self {
            Self::SameAlbum => "same_album",
            Self::TemposApart(..) => "tempos_apart",
            Self::NoSteadyBeat(_) => "no_steady_beat",
            Self::BeatsNotMeasured(_) => "beats_not_measured",
            Self::NoPlace => "no_place",
            Self::DjOff => "dj_off",
            Self::EndsNotMeasured(_) => "ends_not_measured",
            Self::Chosen => "chosen",
            Self::Skipped => "skipped",
            Self::Off => "off",
        }
    }

    pub fn which(self) -> Option<Which> {
        match self {
            Self::NoSteadyBeat(which)
            | Self::BeatsNotMeasured(which)
            | Self::EndsNotMeasured(which) => Some(which),
            _ => None,
        }
    }
}

/// How one song follows another. Small enough to leave the callback by copy.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Change {
    /// The load keys of both songs.
    pub song: u64,
    pub next: u64,
    pub way: Way,
    pub why: Option<Why>,
    /// Seconds in the song that goes, and seconds that both sound.
    pub at: Option<f64>,
    pub overlap: Option<f64>,
    pub mix: Option<Plan>,
}

/// The change that comes next, and the last one.
#[derive(Debug, Default)]
pub struct Changes {
    pub next: Option<Change>,
    pub last: Option<Change>,
    playing: u64,
}

impl Changes {
    /// A song began to sound: on its own, or as the plan said.
    pub fn started(&mut self, key: u64) {
        if key == self.playing {
            return;
        }
        let song = std::mem::replace(&mut self.playing, key);
        self.last = match self.next.take() {
            Some(change) if change.next == key && change.song == song => Some(change),
            _ if song == 0 => None,
            _ => Some(Change {
                song,
                next: key,
                way: Way::Cut,
                why: Some(Why::Skipped),
                at: None,
                overlap: None,
                mix: None,
            }),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_is_last_only_when_it_came_as_planned() {
        let planned = Change {
            song: 1,
            next: 2,
            way: Way::MixRamp,
            why: Some(Why::DjOff),
            at: Some(200.0),
            overlap: Some(3.0),
            mix: None,
        };
        let mut changes = Changes::default();
        changes.started(1);
        assert_eq!(changes.last, None);
        changes.next = Some(planned);
        changes.started(2);
        assert_eq!((changes.last, changes.next), (Some(planned), None));
        changes.next = Some(Change {
            song: 2,
            next: 3,
            ..planned
        });
        changes.started(9);
        assert_eq!(changes.last.unwrap().why, Some(Why::Skipped));
    }
}
