# Interface design

These rules help you to design and review a screen of the Heya client. Help people find a title, start playback, and return to their place.

## Contract

### Put the next action beside the content

Give each screen a clear purpose. Use one prominent action when the next step is clear.
If someone paused a film, show **Resume at 42:16** and keep **Play from start** nearby.
Show the episode title and number before resuming a series.

Group each title with its artwork, progress, and actions.
Use the same control for the same action across screens.
Use spacing to separate groups before adding borders or panels.

| Screen | Keep visible | Show on request |
| --- | --- | --- |
| Library | Current library, search, active filters, and results | Filter choices and sort options |
| Series | Next episode, progress, and seasons | Episodes in the selected season |
| Artist | Albums, singles, and other releases, newest first | Editions and provider details |
| Album | Track list, track numbers, titles, and durations | Credits and source details |
| Player | Media and enabled subtitles | Playback controls, queue, audio tracks, and subtitle settings |

Keep album tracks visible without a disclosure control.
Show one entry for equivalent editions. Keep materially different cuts or track lists identifiable.

### Preserve the route back

Use familiar platform navigation and playback controls.
Keep the search text, filters, selected item, and scroll position when someone opens a title.
On return, restore focus to the same item, even if the list has changed order.
If the item disappeared, focus the nearest remaining item.

Open menus near their controls. Use a dialog for a short task, such as selecting a subtitle track.
When the dialog closes, return focus to the control that opened it.

### Keep controls reachable

Give each control an accessible name. Include the visible label in that name.
Make keyboard focus visible over both bright and dark artwork.
Distinguish focus, selection, and playback with shape, text, or icons as well as color.

Provide a keyboard path for every action. Give hover and drag actions a visible alternative.
For example, provide skip buttons beside the playback timeline.
Keep shortcuts inactive while someone types in a search field.

Keep playback controls visible while they have keyboard focus.
Keep subtitles clear of controls and progress messages.
Respect the system settings for text size and reduced motion.

## Defaults

- Use the platform's standard control sizes. Aim for touch targets at least 44 by 44 logical units.
- Reserve space for artwork before it loads. Keep titles readable when artwork is missing.
- Acknowledge input immediately. If a task takes longer than 400 milliseconds, show its state near the action.
- Show measured progress when available. Use a short status message when the duration is unknown.
- Use the [documentation style](STYLE.md) for labels, messages, and instructions.

## Failure modes

| Condition | Response |
| --- | --- |
| Empty library | Explain how to add media or how to contact the server owner. |
| No search results | Keep the query visible. Offer to clear active filters. |
| Refresh failed | Keep the last results visible. Mark them as out of date and offer a retry. |
| Playback stalled | Show buffering. Keep pause and exit available. |
| Playback failed | Name the affected title. Keep the last position and offer a retry. |
| Removal affects files | Name the files before confirmation. Use distinct labels for **Remove from queue** and **Delete from disk**. |

## Verification

1. Search for a title with the keyboard.
2. Open a result below the first screen.
3. Start playback.
4. Change the subtitle track.
5. Check focus after closing the dialog.
6. Return to the results.
7. Verify the query, filters, scroll position, and selection.
8. Repeat the flow with the other supported input methods.

Check narrow and wide windows, enlarged text, long translated titles, missing artwork, and reduced motion.
Test a slow response, an unavailable server, and a failed playback attempt.
Check the native player surface for obscured controls and subtitles.

## Source

These rules apply Jon Yablonski's [Laws of UX](https://lawsofux.com/) to Heya.
The examples and checks are choices of Heya.

| Decision | Principles |
| --- | --- |
| Group artwork, titles, and actions | [Proximity](https://lawsofux.com/law-of-proximity/), [similarity](https://lawsofux.com/law-of-similarity/), [chunking](https://lawsofux.com/chunking/) |
| Emphasize the next action | [Selective attention](https://lawsofux.com/selective-attention/), [Hick's law](https://lawsofux.com/hicks-law/) |
| Preserve familiar controls and context | [Jakob's law](https://lawsofux.com/jakobs-law/), [cognitive load](https://lawsofux.com/cognitive-load/) |
| Make controls reachable | [Fitts's law](https://lawsofux.com/fittss-law/) |
| Show progress and support recovery | [Doherty threshold](https://lawsofux.com/doherty-threshold/), [peak-end rule](https://lawsofux.com/peak-end-rule/) |

## Panes over the page

Menus, dialogs, popovers, toasts and the path bar take their surface from `pane()` in `theme.ts`.
A panel that opens from the player bar or the top bar uses `panelSurface()` and `PanelHead` from `components/Panel.tsx`, so that all of them look the same.
Controls in it take their accent from `toneScope()`: the cover's in the player, the theme's in the top bar.
A popover adds `popupMacos={popupGlass()}`: on macOS it is a window of its own, and the system blurs there.

The **Transparency** slider in **Settings** → **Appearance** sets how much of the page shows through.
Text on a pane keeps a contrast of 4.5:1 over a white and a black page up to the default. At the clearest end it keeps 3:1. `tests/Glass.test.tsx` checks both. Without blur a pane is solid.
