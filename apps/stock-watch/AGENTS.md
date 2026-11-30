# S5 Stock Watch Implementation Notes

- Buildable project at `apps/stock-watch/`; this repository can include other apps as siblings, each with its own manifest, dependencies and release.
- Target **Xiaomi Watch S5**, VelaOS 5.x, 480 × 480 round screen. The working diagnostic proved that `src/pages/index/index.ux` + `manifest.router.entry = "pages/index"`, `minPlatformVersion:1000`, `deviceTypeList:["watch"]` render on real hardware; never silently regress these.
- Preserve the restrained visual system: background #0E1116, card #151B24, text #F3F6FA, secondary #94A0B2, up #E85C67, down #35B27A. Avoid gradients, glows, glassmorphism and fake market data.
- S5 testing reference uses `scroll` with `div for="{{items}}"` rather than `list/list-item`. Place narrow controls toward the top/bottom center of the round safe area.
- Do not introduce a different account or quotation API. Use production prefix https://api.hqzs.top/apis only; never switch to a testing URL. Follow the production API contract: POST https://api.hqzs.top/apis/account/login with {account,password}, then GET https://api.hqzs.top/apis/position/info?type=1 with a token header. Parse data.curGroup and data.groups[].position (only stocks), use EastMoney for quotes. Never call the cloud backup restore endpoint for watchlist.
- Never commit credentials, personal watchlists, tokens, or real backups to this public repo.
- Test with `npm test`, compile `npm run release`, and check successful GitHub Actions artifact production. Those checks are not proof of on-device rendering.
- Every new UI route must have a matching `src/<route>/<component>.ux` path and at least one structural test.

- Public repository and public Releases: never embed account passwords, test credentials, tokens, real watchlists or backups in source or published RPKs. A nonsecret username may be prefilled; persist a token only after successful login.
- Push and pull request checks must not receive account or signing secrets. The `Stock Watch S5 CI and Release` workflow defaults to `test`; `real-test` runs only the read-only production smoke tests, while `release` runs all gates and publishes. Only a manual dispatch from `main` can access the Environment secrets or publish. A formal Release requires application tests, read-only production account smoke tests from the `STOCK_E2E_ACCOUNT` GitHub Environment, and successful Vela navigation on the same source SHA. A successful preflight alone is not navigation evidence; unavailable navigation blocks publication.
- Configure these Environment secrets under `STOCK_E2E_ACCOUNT`: `STOCK_E2E_ACCOUNT`, `STOCK_E2E_PASSWORD`, `VELA_SIGN_PRIVATE_PEM`, and `VELA_SIGN_CERTIFICATE_PEM`. Formal releases require a valid, matching, stable signing key and certificate. Missing, expired, or mismatched signing material must fail closed; never fall back to an ephemeral signing key. Releases use `stock-watch-v<version>` tags.
- Diagnostic workflows may upload disposable diagnostic artifacts, but must not create public GitHub Releases. Temporary signing is only for such non-release diagnostic artifacts.
- Never log or write any account password, token, real position codes, or full API response into public GitHub artifacts or logs.
- Keep page interaction mocks and failure/retry/logout edge cases covered; do not infer hardware compatibility from a successful build.

- Vela @system.storage.get returns the raw stored string, NOT necessarily {data:value}. All session/flag reads must use readStoredValue from services/session.js; tests must use raw-string returns.
- Authentication navigation must be deterministic: verify token readback, then router.replace('/pages/index') exactly once. Add a cross-page lifecycle regression before editing login/session logic.

- Each app source change must run the Vela native navigation workflow. It uses a fake token and programmatic route lifecycle, not actual hardware touch. Do not claim a full hardware E2E pass from it.
