//! PDF pages drawn by PDFKit into a Core Graphics bitmap and encoded as PNG
//! (macOS). Each call opens the document again from its bytes, so it runs on
//! any thread without sharing PDFKit objects.
use std::ffi::c_void;

use objc2::{AnyThread, rc::autoreleasepool};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGBitmapContextCreate, CGColorSpace, CGContext, CGImageAlphaInfo};
use objc2_foundation::NSData;
use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPage};

/// The widest page this renders, in pixels.
const MAX_WIDTH: u32 = 3000;

fn document(bytes: &[u8]) -> Result<objc2::rc::Retained<PDFDocument>, String> {
    let data = NSData::with_bytes(bytes);
    // SAFETY: `data` is a valid NSData for the call.
    unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }
        .ok_or_else(|| "The file is not a readable PDF.".to_string())
}

/// The page's crop box in points, turned as the page is.
fn size(page: &PDFPage) -> (f64, f64) {
    // SAFETY: plain getters on a live page.
    let (bounds, rotation) =
        unsafe { (page.boundsForBox(PDFDisplayBox::CropBox), page.rotation()) };
    match rotation.rem_euclid(180) {
        90 => (bounds.size.height, bounds.size.width),
        _ => (bounds.size.width, bounds.size.height),
    }
}

/// Each page's width and height in points.
pub fn pages(bytes: &[u8]) -> Result<Vec<(f64, f64)>, String> {
    autoreleasepool(|_| {
        let doc = document(bytes)?;
        // SAFETY: indexes below the document's page count.
        let count = unsafe { doc.pageCount() };
        Ok((0..count)
            .map(|i| unsafe { doc.pageAtIndex(i) }.map_or((612.0, 792.0), |p| size(&p)))
            .collect())
    })
}

/// Page `index` drawn `width` pixels wide on white, as PNG bytes.
pub fn render(bytes: &[u8], index: usize, width: u32) -> Result<Vec<u8>, String> {
    let rgb = autoreleasepool(|_| -> Result<(Vec<u8>, u32, u32), String> {
        let doc = document(bytes)?;
        // SAFETY: the index is checked against the page count first.
        let page = (index < unsafe { doc.pageCount() })
            .then(|| unsafe { doc.pageAtIndex(index) })
            .flatten()
            .ok_or_else(|| format!("The document has no page {}.", index + 1))?;
        let (points_w, points_h) = size(&page);
        let w = width.clamp(16, MAX_WIDTH);
        let h = ((w as f64) * points_h / points_w).round().max(1.0) as u32;
        let stride = w as usize * 4;
        let mut pixels = vec![0u8; stride * h as usize];
        let space = CGColorSpace::new_device_rgb().ok_or("No RGB color space.")?;
        // SAFETY: `pixels` holds `stride * h` bytes and outlives the context,
        // which is dropped at the end of this closure.
        let context = unsafe {
            CGBitmapContextCreate(
                pixels.as_mut_ptr().cast::<c_void>(),
                w as usize,
                h as usize,
                8,
                stride,
                Some(&space),
                CGImageAlphaInfo::NoneSkipLast.0,
            )
        }
        .ok_or("The page could not be drawn.")?;
        let full = CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(w as f64, h as f64));
        CGContext::set_rgb_fill_color(Some(&context), 1.0, 1.0, 1.0, 1.0);
        CGContext::fill_rect(Some(&context), full);
        CGContext::scale_ctm(Some(&context), w as f64 / points_w, h as f64 / points_h);
        // SAFETY: draws a live page into a live context; PDFKit applies the
        // crop box's origin and the page's rotation.
        unsafe { page.drawWithBox_toContext(PDFDisplayBox::CropBox, &context) };
        drop(context);
        let rgb: Vec<u8> = pixels
            .chunks_exact(4)
            .flat_map(|p| [p[0], p[1], p[2]])
            .collect();
        Ok((rgb, w, h))
    })?;
    let (rgb, w, h) = rgb;
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, w, h);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&rgb).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out)
}
