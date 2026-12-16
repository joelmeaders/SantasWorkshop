# Storybook interactions and visuals

## Choose a state

Extend the nearest story for the real component. If the outcome depends on a real permission check or a persisted write, cover that outcome in a [browser journey](journeys.md). Use deterministic fixtures and explicit providers for authentication, data, time, permissions, and hardware. Avoid real credentials, camera prompts, or outbound requests. Give each story a useful visible state.

## Exercise the interaction

- Use a play function and scope queries to the canvas. Prefer accessible roles and names. Locate an overlay outside the canvas by its named dialog in the owning document, then query within that dialog.
- Drive input through user events. Check the intended state before the next action. For example, wait for a role checkbox to change, switch language, and verify the pending choice before canceling. Then check that the saved role is unchanged.
- Exercise meaningful transitions such as retry, keyboard submit, validation, and focus restoration. Assert the observable outcome. Avoid sleeps and direct manipulation of component internals to force a pass.
- Clean up opened overlays and modified providers, clocks, language, and spies even on failure. Keep the final visible state consistent with the story's name.

## Validate

Run the interaction and accessibility checks. Build a fresh catalog before comparing desktop and mobile screenshots. Confirm that existing story IDs remain discoverable after refactoring shared variants.

Investigate differences using the same browser, platform, viewport, locale, and fixture state on the base revision. Inspect focus, fonts, and unfinished transitions. Preserve intentional focus indicators. Change a baseline only for a reviewed visual change and keep platform references separate.
