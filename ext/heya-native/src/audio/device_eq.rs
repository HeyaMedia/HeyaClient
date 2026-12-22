//! Selects the EQ for the route the output thread is opening.

use std::collections::HashMap;

use super::dsp::{EqScene, NUM_BANDS};
use super::{AudioCorrection, AudioDeviceEq, AudioOutputDevice, AudioToneEq};

#[derive(Default)]
pub(super) struct DeviceEq {
    pub output: Option<AudioOutputDevice>,
    pub default_tone: AudioToneEq,
    pub bass: f32,
    pub profiles: HashMap<String, AudioDeviceEq>,
}

impl DeviceEq {
    fn selected(&self) -> (&AudioToneEq, Option<&AudioCorrection>) {
        let local = self
            .output
            .as_ref()
            .filter(|device| device.stable)
            .and_then(|device| self.profiles.get(&device.id));
        (
            local
                .and_then(|profile| profile.tone.as_ref())
                .unwrap_or(&self.default_tone),
            local.and_then(|profile| profile.correction.as_ref()),
        )
    }

    pub fn scene(&self, rate: u32) -> Result<EqScene, String> {
        let (tone, correction) = self.selected();
        let mut gains = [0.0; NUM_BANDS];
        for (band, gain) in gains.iter_mut().zip(&tone.gains) {
            *band = *gain as f32;
        }
        let scene = EqScene::prepare(gains, tone.on, self.bass, rate)?;
        Ok(match correction {
            Some(profile) => scene.with_correction(profile, rate),
            None => scene,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_profiles_follow_stable_ids_and_fall_back_to_the_default() {
        let default_tone = AudioToneEq {
            gains: vec![1.0; NUM_BANDS],
            on: true,
        };
        let saved_tone = AudioToneEq {
            gains: vec![2.0; NUM_BANDS],
            on: true,
        };
        let correction = AudioCorrection {
            preamp_db: -6.0,
            filters: Vec::new(),
        };
        let mut eq = DeviceEq {
            default_tone: default_tone.clone(),
            ..DeviceEq::default()
        };
        eq.profiles.insert(
            "headphones".into(),
            AudioDeviceEq {
                id: "headphones".into(),
                tone: Some(saved_tone.clone()),
                correction: Some(correction.clone()),
            },
        );
        eq.profiles.insert(
            "usb".into(),
            AudioDeviceEq {
                id: "usb".into(),
                tone: None,
                correction: Some(correction.clone()),
            },
        );
        for (id, stable, tone, expected_correction) in [
            ("headphones", true, &saved_tone, Some(&correction)),
            ("headphones", false, &default_tone, None),
            ("usb", true, &default_tone, Some(&correction)),
            ("speakers", true, &default_tone, None),
            ("headphones", true, &saved_tone, Some(&correction)),
        ] {
            eq.output = Some(AudioOutputDevice {
                id: id.into(),
                name: "Same name".into(),
                stable,
                transport: None,
            });
            assert_eq!(eq.selected(), (tone, expected_correction));
        }
        eq.output = None;
        assert_eq!(eq.selected(), (&default_tone, None));
    }
}
