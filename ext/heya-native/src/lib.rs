//! Native page gestures, adapted from the Postroom window.
use nsh_core::prelude::*;

mod reader;
pub use reader::BookFile;
mod video;
pub use video::{Video, VideoEvents};

#[cfg(target_os = "macos")]
#[native_components(macos)]
fn video_components(components: &nsh_platform_macos::Components) {
    video::edr::register(components);
}
mod audio;
pub use audio::{Audio, AudioEvents};
mod songs;
pub use songs::SongStore;
mod power;
pub use power::Power;
mod proof;
pub use proof::ServerProof;
mod nearby;
pub use nearby::{Nearby, NearbyScan};
mod discord;
pub use discord::Discord;
#[cfg(target_os = "windows")]
mod installed;
mod translate;
pub use translate::Translator;
mod media_session;
pub use media_session::{MediaSession, MediaSessionEvents};

#[native_module("heya-native")]
fn native(registry: &mut Registry) {
    #[cfg(target_os = "windows")]
    installed::renew_version();
    registry.register::<HistorySwipes>().module::<Trackpad>();
    registry.module::<BookFile>();
    registry.module::<SongStore>();
    registry.module::<Nearby>();
    registry.class::<NearbyScan>();
    registry.module::<Power>();
    registry.module::<ServerProof>();
    registry.module::<Discord>();
    registry.module::<Translator>();
    registry.module::<Accessibility>();
    video::register(registry);
    audio::register(registry);
    media_session::register(registry);
}

/// The props of [`HistorySwipes`]: none.
#[derive(Debug, Clone, PartialEq, Props)]
pub struct HistorySwipesProps {}

/// The events of a [`HistorySwipes`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum HistorySwipesEvent {
    /// A page swipe to go back.
    Back,
    /// A page swipe to go forward.
    Forward,
}

/// Reports the system's page swipes (macOS: "Swipe between pages" with three fingers, or two
/// and three) while it is mounted, anywhere in the window. It shows nothing.
#[component]
pub fn HistorySwipes(
    _props: HistorySwipesProps,
    cx: Scope<HistorySwipesEvent>,
) -> impl IntoElement {
    #[cfg(target_os = "macos")]
    mac::watch(cx);
    #[cfg(not(target_os = "macos"))]
    let _ = cx;
    view()
}

/// The system's own choices for people who see or move differently.
#[module]
pub struct Accessibility;

#[module]
impl Accessibility {
    /// Whether macOS's "Reduce transparency" is on. False elsewhere.
    pub async fn reduces_transparency() -> bool {
        #[cfg(target_os = "macos")]
        {
            run_on_main_thread(mac::reduces_transparency)
                .await
                .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            false
        }
    }
}

/// The trackpad's settings that decide how the app reads swipes.
#[module]
pub struct Trackpad;

#[module]
impl Trackpad {
    /// Whether a two-finger sideways scroll swipes between pages (macOS's "Swipe between pages" with
    /// two fingers, or two and three). False elsewhere.
    pub async fn swipes_from_scrolls() -> bool {
        #[cfg(target_os = "macos")]
        {
            run_on_main_thread(mac::swipes_from_scrolls)
                .await
                .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            false
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::{
        cell::RefCell,
        ptr::NonNull,
        sync::atomic::{AtomicU64, Ordering},
    };

    use super::HistorySwipesEvent;
    use block2::RcBlock;
    use futures_util::StreamExt;
    use nsh_core::prelude::*;
    use objc2::{rc::Retained, runtime::AnyObject};
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};
    thread_local! {
        /// The monitors installed on the main thread, by the watch that installed each.
        static MONITORS: RefCell<Vec<(u64, Retained<AnyObject>)>> = const { RefCell::new(Vec::new()) };
    }
    static NEXT: AtomicU64 = AtomicU64::new(1);

    pub fn swipes_from_scrolls() -> bool {
        NSEvent::isSwipeTrackingFromScrollEventsEnabled()
    }

    pub fn reduces_transparency() -> bool {
        // SAFETY: both messages take no arguments, and the shared workspace lives forever.
        unsafe {
            let workspace: *mut AnyObject =
                objc2::msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
            objc2::msg_send![workspace, accessibilityDisplayShouldReduceTransparency]
        }
    }

    /// Installs a local monitor for swipe gestures on the main thread and emits each on the
    /// engine thread, until the component goes. A swipe's `deltaX` is positive for a swipe to the
    /// right, which goes back, as Safari's does.
    pub fn watch(cx: Scope<HistorySwipesEvent>) {
        let (sender, mut swipes) = futures_channel::mpsc::unbounded::<f64>();
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        drop(run_on_main_thread(move || {
            let handler = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
                // SAFETY: AppKit hands the monitor a valid event for the duration of the call.
                let swipe = unsafe { event.as_ref() };
                if swipe.r#type() == NSEventType::Swipe && swipe.deltaX() != 0.0 {
                    let _ = sender.unbounded_send(swipe.deltaX());
                }
                event.as_ptr()
            });
            // SAFETY: the handler returns the event it was given, a valid pointer.
            let monitor = unsafe {
                NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::Swipe, &handler)
            };
            if let Some(monitor) = monitor {
                MONITORS.with(|monitors| monitors.borrow_mut().push((id, monitor)));
            }
        }));
        spawn(async move {
            while let Some(delta) = swipes.next().await {
                cx.emit(if delta > 0.0 {
                    HistorySwipesEvent::Back
                } else {
                    HistorySwipesEvent::Forward
                });
            }
        });
        cleanup(move || {
            drop(run_on_main_thread(move || {
                MONITORS.with(|monitors| {
                    monitors.borrow_mut().retain(|(watch, monitor)| {
                        if *watch == id {
                            // SAFETY: the monitor came from addLocalMonitorForEventsMatchingMask.
                            unsafe { NSEvent::removeMonitor(monitor) };
                        }
                        *watch != id
                    });
                });
            }));
        });
    }
}
