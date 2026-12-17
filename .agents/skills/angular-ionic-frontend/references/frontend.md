# Frontend implementation

## Trace the feature

Follow the route to the standalone component, template, injected services, and backend contract. Check the library's public exports before adding shared code. Match nearby lazy routes, guards, shared Lit controls, and dependency injection patterns. Keep business decisions in TypeScript and the template focused on rendering.

## State and identity

- Keep components focused on rendering and view interactions. Provide a workflow service at the page or shell that owns it. Use a plain composable for state driven by inputs or shared rules.
- Read signals in templates. Derive values with `computed`, use `resource` or `rxResource` for reads keyed by signals, and bind a live stream once with `toSignal`. Keep RxJS for ordered transitions, cancellation and shared listeners. An identity change must invalidate pending work even if the same account signs back in before the next render.
- Distinguish loading, empty, unavailable, and failed states. Preserve meaningful zero and false values. Bind subscription cleanup to the owning lifetime. Stop page-only work when its route is destroyed.
- Invalidate stale reads after a query or account change. Prevent duplicate submits and preserve a draft after recoverable failures. Reuse a retry identifier only for the same logical operation when supported by the backend.
- Keep authorization in the backend and security rules as well as guarding navigation. Trace callable writes and follow-on triggers before changing a persistence contract.

## Forms and interaction

Give controls accessible names and associate errors with the relevant fields. Check native Enter submission, text composition, disabled states, and focus recovery after overlays close. Translate labels without replacing pending edits. Use explicit business time zones for appointments and preserve date-only values.

Check the result with a keyboard and at narrow and wide widths. Cover independent failures in the [rule](logic.md), the [rendered interaction](storybook.md) and the [saved result](journeys.md).
