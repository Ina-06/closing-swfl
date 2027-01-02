@AGENTS.md

# Design rule: every new feature looks like it was always part of this app

**First, always: a clean, high quality, very premium feel, taking inspiration from Apple and iOS.** That means calm screens with one clear thing to do, generous space, crisp type with a clear order of importance, soft rounded shapes, restrained colour, and quick, smooth motion that responds to the touch. Take the feel and the care from iOS, not a copy of its controls: it still has to look like this app.

Before building any UI, open the closest existing screen and match it, on phone and laptop.

- **Reuse before inventing.** Buttons are `components/ui/Button.tsx` (primary, secondary, ghost, arrived). Fields, warnings and errors are `Field.tsx`; one-of-several choices are `Segmented`; waves are `WaveBubble`. Do not hand-style a button in a form when `Button` does the job.
- **One look for what folds.** Anything in a form or a tab that opens and closes is `ui/Fold`: a quiet line of text with its count and a small arrow ("Workshops · 3 ⌄"), its form in a card underneath. Lists like it sit at the top of their tab. Never a boxed header or a browser triangle.
- **Tokens only.** Colours and radii come from `src/app/globals.css`. Never a raw hex in a component. Blue is the main action, green is done, amber is a soft warning, red is a problem, task yellow is a BUD's job.
- **Actions look like buttons.** Never a bare line of text to tap in a form. One primary button per question, the alternative beside it as secondary, the same height.
- **Bottom sheets match each other.** Same handle, title, close button, spacing and full-size buttons at the end as `TaskSheet` and `OpenerRowSheet`.
- **Plain, complete wording.** Ask in a full sentence with the real name in it: "Did you mean Bella Brown?", never "Did you mean…" above a list. Short button labels that say what happens.
- **Nothing cramped or misaligned.** Controls on one row share a height, tap targets are at least 40px, and nothing runs off a 390px phone.
- **Look before calling it done.** Take phone and laptop screenshots, put them next to an existing screen, and fix whatever looks out of place.

# Keyboard rule: what is being typed, and what it finds, is never under the phone's keyboard

This kept coming back with every new search bar, so it is handled in one place and tested every time.

- `ui/KeyboardGuard` (mounted in both root layouts) and `lib/viewport.ts` do it for every screen: a search goes to the top with its results under it, any other field is brought wholly into view, a box of several lines grows to show them all, and sheets sit on top of the keyboard. Do not write a second version of this inside a screen.
- The layouts set `interactiveWidget: "resizes-content"`, which makes Android and iPhones from iOS 27.3 shrink the page above the keyboard themselves. Older iPhones are measured, never guessed: a guess lifted the sheet twice and threw it off the screen.
- **A search bar** is `type="search"`. A box that finds names any other way has `role="combobox"` or `data-finds=""`. What it finds comes straight under it.
- **A bottom sheet** uses `ui/BottomSheet`, or at least the `animate-sheet` class: that is what lifts it. Something stuck to the bottom of the screen with a field in it has `above-keyboard`.
- **A sheet for writing in one box** has the `fits-keyboard` class beside `animate-sheet`, and `not-while-typing` on what is only there to be read. The browser sizes the box (`field-sizing: content`), only its text scrolls, and Save stays on show above the keyboard.
- **Field text is 16px on a phone**, or the iPhone zooms in.
- **Mandatory test.** After adding or moving anything that brings up the keyboard (a search bar, a field, a text box, a sheet with one in it), run `local-testing/keyboard-one.sh` on that screen first, then `keyboard-all.sh`, and do not call the work done until it passes. It taps every field under a pretend iPhone keyboard. If the new field is behind a button, add the step that opens it to `keyboard.test.cjs`. Then look at its `shots/keyboard-*.png`.
