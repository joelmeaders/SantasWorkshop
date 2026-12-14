# Frontend implementation

## Trace the feature

Follow the route to the standalone component, template, injected services, and backend contract. Check the library's public exports before adding shared code. Match nearby lazy routes, guards, standalone Ionic imports, and dependency injection patterns. Keep business decisions in TypeScript and the template focused on rendering.

## State and identity

- Keep asynchronous streams observable where cancellation and ordering matter. Derive local values with computed signals. Give a stream an explicit initial state when the first value can arrive later.
- Distinguish loading, empty, unavailable, and failed states. Preserve meaningful zero and false values. Bind subscription cleanup to the owning lifetime. Ionic may retain a page after navigation, so stop page-only work when leaving it.
- Invalidate stale reads after a query or account change. Prevent duplicate submits and preserve a draft after recoverable failures. Reuse a retry identifier only for the same logical operation when supported by the backend.
- Keep authorization in the backend and security rules as well as guarding navigation. Trace callable writes and follow-on triggers before changing a persistence contract.

## Forms and interaction

Give controls accessible names and associate errors with the relevant fields. Check native Enter submission, text composition, disabled states, and focus recovery after overlays close. Translate labels without replacing pending edits. Use explicit business time zones for appointments and preserve date-only values.

Check the result with a keyboard and at narrow and wide widths. Cover independent failures in the [rule](logic.md), the [rendered interaction](storybook.md) and the [saved result](journeys.md).
