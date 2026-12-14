# Canyon header and install mark

December 15, 2026. Local verification on Windows for the existing app. The selected landscape concept uses a generated sunset illustration and a matching geometric mark. It retains the navy/coral palette and existing navigation positions. See [behavior](../USER_GUIDE.md#screens-and-navigation), [implementation](../PROJECT_GUIDE.md#navigation-and-theme) and [asset maintenance](../OPERATIONS.md#deployment).

- `npm run build` and `npm test` passed, including 195 Node tests and the project check.
- `check-navigation-browser.mjs` passed in Chromium, Firefox and WebKit. Firefox needed a run outside the Windows sandbox after a registry error at launch.
- Chromium passed `check-inputs-browser.mjs --group=navigation`, `check-theme-browser.mjs` and `check-pwa-browser.mjs`. The offline check decoded the cover and 192px mark at both root and subdirectory scope.
- In an isolated preview with the local trip configuration and no backend, the header measured 212 CSS px at 390px wide and 176 CSS px at 1366px wide. Width checks from 320 to 1920px found no page overflow or overlap between the heading, theme control and date strip.
- These checks did not install the app on a physical device, verify launcher refresh, run the full release gate or deploy to Pages.
