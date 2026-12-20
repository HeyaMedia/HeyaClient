//! Optional HE-AAC packet decoding through Fraunhofer FDK AAC.

use fdk_aac::dec::{Decoder, Transport};
use symphonia::core::{
    audio::{
        AsGenericAudioBufferRef, Audio, AudioBuffer, AudioMut, AudioSpec, GenericAudioBufferRef,
        layouts,
    },
    errors::Error,
    packet::Packet,
};

pub struct HeAac {
    decoder: Decoder,
    config: Box<[u8]>,
    output: AudioBuffer<i16>,
    pcm: Vec<i16>,
}

impl HeAac {
    pub fn new(config: Box<[u8]>) -> Result<Self, String> {
        let decoder = Self::configured_decoder(&config)?;
        Ok(Self {
            decoder,
            config,
            output: AudioBuffer::new(
                AudioSpec::new(48000, layouts::CHANNEL_LAYOUT_STEREO.into()),
                2048,
            ),
            pcm: vec![0; 4096],
        })
    }

    fn configured_decoder(config: &[u8]) -> Result<Decoder, String> {
        let mut decoder = Decoder::new(Transport::Raw);
        decoder
            .config_raw(config)
            .map_err(|e| format!("Unsupported HE-AAC configuration: {e}"))?;
        decoder
            .set_max_output_channels(2)
            .map_err(|e| format!("HE-AAC downmix: {e}"))?;
        Ok(decoder)
    }

    pub fn reset(&mut self) -> Result<(), String> {
        self.decoder = Self::configured_decoder(&self.config)?;
        Ok(())
    }

    pub fn decode(&mut self, packet: &Packet) -> Result<GenericAudioBufferRef<'_>, Error> {
        let consumed = self
            .decoder
            .fill(&packet.data)
            .map_err(|e| Error::DecodeError(e.message()))?;
        if consumed != packet.data.len() {
            return Err(Error::DecodeError("Incomplete HE-AAC packet"));
        }
        self.decoder
            .decode_frame(&mut self.pcm)
            .map_err(|e| Error::DecodeError(e.message()))?;
        let info = self.decoder.stream_info();
        let frames = info.frameSize as usize;
        let (channels, layout) = match info.numChannels {
            1 => (1, layouts::CHANNEL_LAYOUT_MONO),
            2 => (2, layouts::CHANNEL_LAYOUT_STEREO),
            _ => return Err(Error::DecodeError("Invalid HE-AAC output channels")),
        };
        if frames > self.pcm.len() / channels || !(8000..=768000).contains(&info.sampleRate) {
            return Err(Error::DecodeError("Invalid HE-AAC output format"));
        }
        let spec = AudioSpec::new(info.sampleRate as u32, layout.into());
        if self.output.spec() != &spec {
            self.output = AudioBuffer::new(spec, self.pcm.len() / channels);
        }
        self.output.clear();
        self.output.render_uninit(Some(frames));
        self.output
            .copy_from_slice_interleaved(&&self.pcm[..frames * channels]);
        let packet_frames = packet.block_dur().get();
        if packet_frames != 0 {
            let trim =
                |count: u64| (count as u128 * frames as u128 / u128::from(packet_frames)) as usize;
            self.output
                .trim(trim(packet.trim_start.get()), trim(packet.trim_end.get()));
        }
        Ok(self.output.as_generic_audio_buffer_ref())
    }
}
