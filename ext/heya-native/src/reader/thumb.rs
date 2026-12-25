//! Small copies of comic pages for the strip (macOS), made by ImageIO. It reads
//! a JPEG at a fraction of its size, so a large page costs little time and memory.
use objc2::rc::autoreleasepool;
use objc2_core_foundation::{
    CFBoolean, CFData, CFDictionary, CFMutableData, CFNumber, CFString, CFType,
};
use objc2_image_io::{
    CGImageDestination, CGImageSource, kCGImageSourceCreateThumbnailFromImageAlways,
    kCGImageSourceCreateThumbnailWithTransform, kCGImageSourceThumbnailMaxPixelSize,
};

/// The image as a JPEG whose longer side has at most `longest` pixels.
pub fn small(bytes: &[u8], longest: u32) -> Result<Vec<u8>, String> {
    autoreleasepool(|_| {
        let data = CFData::from_bytes(bytes);
        let yes: &CFType = CFBoolean::new(true).as_ref();
        let size = CFNumber::new_i32(longest.clamp(16, 4000) as i32);
        // SAFETY: constant strings that ImageIO exports.
        let keys: [&CFString; 3] = unsafe {
            [
                kCGImageSourceCreateThumbnailFromImageAlways,
                kCGImageSourceCreateThumbnailWithTransform,
                kCGImageSourceThumbnailMaxPixelSize,
            ]
        };
        let options = CFDictionary::<CFString, CFType>::from_slices(&keys, &[yes, yes, &size]);
        // SAFETY: the data is live for both calls, and the options hold the types
        // that ImageIO documents for these keys.
        let image = unsafe {
            CGImageSource::with_data(&data, None)
                .and_then(|source| source.thumbnail_at_index(0, Some(options.as_opaque())))
        }
        .ok_or("The page has no readable image.")?;
        let out = CFMutableData::new(None, 0).ok_or("No memory for the page.")?;
        // SAFETY: a live buffer that this function owns, with room for one image.
        let done = unsafe {
            CGImageDestination::with_data(&out, &CFString::from_static_str("public.jpeg"), 1, None)
                .map(|to| {
                    to.add_image(&image, None);
                    to.finalize()
                })
        };
        if done != Some(true) {
            return Err("The small page could not be written.".into());
        }
        Ok(out.to_vec())
    })
}
