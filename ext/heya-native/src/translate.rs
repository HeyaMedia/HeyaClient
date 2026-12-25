//! Lyrics translation by macOS on this machine (`translate.swift`). The text stays here.
//! Where the file is not built in (other systems, no swiftc) it answers "unavailable".
use nsh_core::prelude::*;

/// Translation of lyrics by this Mac.
#[module]
pub struct Translator;

#[module]
impl Translator {
    /// "installed", "supported" (the language has to be downloaded first) or "unavailable".
    pub async fn status(source: String, target: String) -> String {
        #[cfg(heya_translation)]
        {
            if let Some(answer) = mac::status(&source, &target).await {
                return answer;
            }
        }
        #[cfg(not(heya_translation))]
        let _ = (source, target);
        "unavailable".into()
    }

    /// The lines in the target language, row for row, or none when it failed or was canceled.
    /// A new request cancels the one before.
    pub async fn translate(source: String, target: String, lines: Vec<String>) -> Vec<String> {
        #[cfg(heya_translation)]
        {
            let count = lines.len();
            let rows: Vec<String> = lines.iter().map(|l| l.replace('\n', " ")).collect();
            if let Some(answer) = mac::translate(&source, &target, &rows.join("\n")).await {
                let found: Vec<String> = answer.split('\n').map(str::to_owned).collect();
                if found.len() == count {
                    return found;
                }
            }
        }
        #[cfg(not(heya_translation))]
        let _ = (source, target, lines);
        Vec::new()
    }

    /// Ends the request that runs.
    pub async fn cancel() {
        #[cfg(heya_translation)]
        mac::cancel();
    }
}

#[cfg(heya_translation)]
mod mac {
    use std::ffi::{CStr, CString, c_char, c_void};

    use futures_channel::oneshot;

    type Answer = extern "C" fn(*mut c_void, *const c_char);
    type Sender = oneshot::Sender<Option<String>>;

    unsafe extern "C" {
        fn heya_translation_status(
            source: *const c_char,
            target: *const c_char,
            context: *mut c_void,
            done: Answer,
        );
        fn heya_translate(
            source: *const c_char,
            target: *const c_char,
            lines: *const c_char,
            context: *mut c_void,
            done: Answer,
        );
        fn heya_translate_cancel();
    }

    extern "C" fn done(context: *mut c_void, text: *const c_char) {
        // SAFETY: `context` is the box made in `ask`, and Swift answers each call exactly once.
        let sender = unsafe { Box::from_raw(context.cast::<Sender>()) };
        // SAFETY: a text that is given is NUL-terminated and lives for this call.
        let text = (!text.is_null()).then(|| {
            unsafe { CStr::from_ptr(text) }
                .to_string_lossy()
                .into_owned()
        });
        let _ = sender.send(text);
    }

    fn text(value: &str) -> CString {
        CString::new(value.replace('\0', "")).unwrap_or_default()
    }

    async fn ask(call: impl FnOnce(*mut c_void)) -> Option<String> {
        let (sender, answer) = oneshot::channel();
        call(Box::into_raw(Box::new(sender)).cast());
        answer.await.ok().flatten()
    }

    pub async fn status(source: &str, target: &str) -> Option<String> {
        let (source, target) = (text(source), text(target));
        // SAFETY: the strings are read before the call returns.
        ask(|context| unsafe {
            heya_translation_status(source.as_ptr(), target.as_ptr(), context, done)
        })
        .await
    }

    pub async fn translate(source: &str, target: &str, lines: &str) -> Option<String> {
        let (source, target, lines) = (text(source), text(target), text(lines));
        // SAFETY: the strings are read before the call returns.
        ask(|context| unsafe {
            heya_translate(
                source.as_ptr(),
                target.as_ptr(),
                lines.as_ptr(),
                context,
                done,
            )
        })
        .await
    }

    pub fn cancel() {
        // SAFETY: takes nothing.
        unsafe { heya_translate_cancel() }
    }
}
