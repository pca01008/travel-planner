# Trip plan slides · 여행 계획 슬라이드

**Status — Implemented with mini albums.** The selector uses **일정 보기** and **슬라이드** and loads thumbnail images for each album. See [current behavior](USER_GUIDE.md#screens-and-navigation), [build mapping](PROJECT_GUIDE.md#source-modules) and [deck updates](OPERATIONS.md#trip-slides).

The original proposal and checklist below record the design intent. Some labels and image-loading details changed during implementation.

## Hub layout

Keep the trip icon, title, dates, route and departure order. For a trip with slides, show two separate actions.

```text
미국 서부 여행
2027. 1. 21 – 1. 31    Las Vegas → Los Angeles

[ 여행 일정 열기 ]   [ 여행 계획 슬라이드 ]
```

- **여행 일정 열기** keeps the existing trip URL and its date-based opening screen. **여행 계획 슬라이드** opens the presentation directly.
- Keep the current single-link card for a trip without slides. Omit the second action entirely. Each trip can launch independently.
- Use two sibling links styled as buttons. Include the trip title in each accessible name and keep the visible action text. Preserve keyboard focus indicators, light and dark themes, and 44 px touch targets. Stack the actions when the labels no longer fit.
- Leave the trip header, itinerary, tools, sidebar and bottom navigation unchanged. Keep the hub lightweight and load slide media only after navigation.

## Handoff to the slide author

The following paths and same-tab navigation are proposed defaults. The hub and presentation communicate through ordinary relative links.

| Trip | Author's HTML file | Hub link after build |
|---|---|---|
| US West | `src/trips/us-west-2027/slides.html` | `./us-west-2027/slides.html` |
| Bali | `src/trips/bali-2027/slides.html` | `./bali-2027/slides.html` |

- Supply one complete HTML document per trip. A self-contained file is sufficient. Put optional images, CSS and scripts in the adjacent `slide-assets/` folder and reference them as `./slide-assets/…`. Keep paths relative so they work under the GitHub Pages project prefix.
- Fill the visible browser area on portrait phones and landscape displays. Keep controls usable with browser chrome visible. Native fullscreen can be an optional user action.
- Open in the same tab so Back returns to the selector. Include a **여행 목록** link to `../` so visitors who open the slide URL directly can also reach the hub.
- Use only material suitable for public viewing. The presentation is a curated snapshot. Changes to the shared itinerary do not update it automatically. It requires no planner session, Supabase connection, draft access or embedded app.

Slide design, content, transitions and playback controls belong to the separate HTML project. The integration only publishes files and links to them.

## Integration work

1. **Enable each trip when ready.** In [the trip registry](../src/trips/registry.mjs), propose an optional `slides` field. Omit it until the deck is ready. Use `slides: { assets: [] }` for a single file or `slides: { assets: ['cover.webp', 'deck.css'] }` for files relative to `slide-assets/`. Keep these separate from `trip.assets`, which feeds the app's offline cache.
2. **Publish the supplied files.** In [the builder](../scripts/build-app.mjs), copy the enabled trip's `slides.html` and listed assets unchanged from `src/trips/<slug>/` to `<slug>/` with the same layout. Reuse `emitBinary()` for build and check mode. Fail on a missing declared file. Remove obsolete published files when retiring a deck or asset, since removing a link alone leaves its URL public.
3. **Render the actions.** In `renderTripCard()`, replace the enclosing anchor for enabled trips with a non-interactive container holding the two links. Avoid nested controls. Update [hub styles](../src/hub/index.html) and keep the existing generated trip list. No iframe, runtime file probes or changes to the trip app are needed.
4. **Check publication.** Extend [the Pages artifact check](../scripts/check-pages-artifact.mjs) to verify enabled HTML and asset bytes explicitly. These files are outside the service worker's shell list. Follow the [source map](PROJECT_GUIDE.md#source-modules) and [deployment procedure](OPERATIONS.md#deployment).

## Acceptance checklist

- [ ] Test no decks, one deck and both decks. Check trip order, original app destinations and the exact **여행 계획 슬라이드** label. Include missing and stale files in [build tests](../tests/check-ci.test.mjs) and [Pages tests](../tests/deployment-gate.test.mjs).
- [ ] Verify both actions by keyboard and touch at 320 px and desktop widths. Check that the correct trip opens and no slide images load on the selector.
- [ ] Test direct entry, refresh, Back and **여행 목록** under the deployed project prefix. Verify all local media loads and the presentation fills the viewport after rotation.
- [ ] Run `npm run build` and `npm test` during implementation. Review source and generated output together. Confirm the existing trip screens, exports and PWA cache lists are unchanged.
- [ ] Once implemented, document the action in the [user guide](USER_GUIDE.md#screens-and-navigation), the build mapping in the [project guide](PROJECT_GUIDE.md#source-modules) and deck updates in [operations](OPERATIONS.md#new-trip).
