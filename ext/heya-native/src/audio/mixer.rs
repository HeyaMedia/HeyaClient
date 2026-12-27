//! Mixes the active deck, and the outgoing one during a crossfade, into the
//! output. Ported from Hibiki's `output/mixer.rs`.

use super::deck::DeckState;

pub fn mix_decks(
    active: &mut DeckState,
    pending: &mut DeckState,
    output: &mut [f32],
    output_channels: u16,
    is_crossfading: bool,
    rate: f64,
) {
    let out_ch = output_channels as usize;
    if out_ch == 0 {
        return;
    }
    let outgoing_frames = if is_crossfading && pending.has_started_playing {
        pending.renderable(rate)
    } else {
        0
    };
    for (frame_number, frame) in output.chunks_mut(out_ch).enumerate() {
        let a_fade = active
            .fade_curve
            .as_ref()
            .and_then(|c| c.current_gain())
            .unwrap_or(active.fade_gain);
        let a_gain = a_fade * active.next_normalization_gain();
        let b_active = frame_number < outgoing_frames;
        let b_gain = if b_active {
            let b_fade = pending
                .fade_curve
                .as_ref()
                .and_then(|c| c.current_gain())
                .unwrap_or(pending.fade_gain);
            b_fade * pending.next_normalization_gain()
        } else {
            0.0
        };
        let a = next_frame(active, rate);
        let b = if b_active {
            next_frame(pending, rate)
        } else {
            [0.0; 2]
        };
        for (i, sample) in frame.iter_mut().enumerate() {
            let ch = usize::from(i == 1);
            *sample = a[ch] * a_gain + b[ch] * b_gain;
        }
        if let Some(curve) = &mut active.fade_curve {
            curve.advance_frame();
            if curve.is_finished() {
                active.fade_gain = curve.values.last();
            }
        }
        if is_crossfading {
            if let Some(curve) = &mut pending.fade_curve {
                curve.advance_frame();
                if curve.is_finished() {
                    pending.fade_gain = curve.values.last();
                }
            }
        }
    }
    if active.fade_curve.as_ref().is_some_and(|c| c.is_finished()) {
        active.fade_curve = None;
    }
    if pending.fade_curve.as_ref().is_some_and(|c| c.is_finished()) {
        pending.fade_curve = None;
    }
}

fn next_frame(deck: &mut DeckState, rate: f64) -> [f32; 2] {
    if !deck.loaded || deck.position >= deck.samples.len() || deck.channels == 0 {
        return [0.0; 2];
    }
    deck.played_frames = deck.played_frames.saturating_add(1);
    let frame = deck.stretch.next(
        &deck.samples,
        deck.sample_offset,
        &mut deck.position,
        usize::from(deck.channels),
        deck.sample_rate,
        deck.blend.as_ref().map_or(rate, |b| rate * b.speed()),
    );
    let Some(blend) = &mut deck.blend else {
        return frame;
    };
    let frame = blend.next(frame, rate, deck.sample_rate);
    if blend.finished() {
        deck.blend = None;
    }
    frame
}

#[cfg(test)]
mod tests {
    use super::super::crossfade::fade_in;
    use super::super::deck::FadeCurve;
    use super::*;

    fn deck(samples: Vec<f32>, channels: u16) -> DeckState {
        let mut d = DeckState::new();
        d.samples = samples.into();
        d.channels = channels;
        d.loaded = true;
        d.has_started_playing = true;
        d.fully_decoded = true;
        d
    }

    #[test]
    fn a_single_deck_mixes_through() {
        let mut active = deck(vec![0.5, -0.5, 0.3, -0.3], 2);
        let mut pending = DeckState::new();
        let mut out = vec![0.0; 4];
        mix_decks(&mut active, &mut pending, &mut out, 2, false, 1.0);
        assert_eq!(out, vec![0.5, -0.5, 0.3, -0.3]);
    }

    #[test]
    fn a_crossfade_sums_both_decks_with_their_gains() {
        let mut active = deck(vec![1.0, 1.0], 2);
        active.fade_gain = 0.7;
        let mut pending = deck(vec![0.5, 0.5], 2);
        pending.fade_gain = 0.3;
        let mut out = vec![0.0; 2];
        mix_decks(&mut active, &mut pending, &mut out, 2, true, 1.0);
        assert!((out[0] - 0.85).abs() < 1e-5);
    }

    #[test]
    fn mono_plays_on_both_sides_and_empty_decks_are_silent() {
        let mut active = deck(vec![0.5, 0.3], 1);
        let mut pending = DeckState::new();
        let mut out = vec![0.0; 4];
        mix_decks(&mut active, &mut pending, &mut out, 2, false, 1.0);
        assert_eq!(out, vec![0.5, 0.5, 0.3, 0.3]);
        let mut empty = DeckState::new();
        let mut out = vec![9.0; 4];
        mix_decks(&mut empty, &mut pending, &mut out, 2, false, 1.0);
        assert!(out.iter().all(|s| *s == 0.0));
    }

    #[test]
    fn a_fade_curve_ramps_the_gain() {
        let mut active = deck(vec![1.0; 8], 2);
        active.fade_curve = Some(FadeCurve::new(fade_in(4, 1.0), 4));
        let mut pending = DeckState::new();
        let mut out = vec![0.0; 8];
        mix_decks(&mut active, &mut pending, &mut out, 2, false, 1.0);
        assert!(out[0].abs() < 0.01);
        assert!((out[6] - 1.0).abs() < 0.05);
    }
}
