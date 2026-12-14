# Vitest and fast-check

## Define a property

Pick a public invariant such as round-trip fidelity, idempotence, ordering, conservation of totals, or isolation between accounts. Build inputs with domain bounds and include relevant absent, empty, duplicate, and boundary values. Derive expectations independently of the implementation.

For example, if a service worker URL must carry exactly one release value, test the parsed request across release strings.

```ts
fc.assert(
  fc.property(fc.string(), (release) => {
    const url = new URL(getServiceWorkerScriptUrl(release), origin);
    expect([...url.searchParams]).toEqual([['v', release]]);
  }),
  { examples: [['a+b&c'], ['']] },
);
```

Use this property only when those strings are supported. Keep a focused example for a unique scenario with no useful input variation. Avoid wrapping a list of unrelated examples in a generator.

## Isolate logic

Inject the class or call the pure function. Supply narrow doubles for external services. For signal inputs, bind through the project's template-free helper. Keep DOM access, fake elements, template inspection and clicks out of unit tests. Verify how a rule appears on screen in [Storybook](storybook.md).

Use controlled subjects and deferred promises to drive late responses and retries. Reset mutable state on every generated run. Await async properties, restore timers and spies, and complete or dispose subscriptions. Check public results and effects rather than private calls.

## Investigate and consolidate

Replay a failure with the seed and path from fast-check. Confirm the smallest counterexample and retain important cases as explicit examples. Before deleting tests, map each distinct failure to a surviving assertion. Compare the same package's full coverage on both revisions, including totals for all four metrics. Include new helpers and stories when measuring code reduction.
