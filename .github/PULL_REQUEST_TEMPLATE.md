## Summary

Describe what this pull request changes and why.

## Verification Checklist

- [ ] `cd web && npm test && npm run build` passes with 0 errors and 0 warnings
- [ ] `cargo fmt --all -- --check` passes
- [ ] `cargo clippy --all-targets -- -D warnings` passes with 0 warnings
- [ ] `cargo test --all-targets` passes
- [ ] Zero emojis added to UI files (`web/index.html`, `web/src/*.ts`, `web/src/*.css`)
- [ ] Pure logic changes include unit tests in `web/tests/astro_core.test.ts` or `tests/integration_tests.rs`
- [ ] `README.md` / `CHANGELOG.md` updated if user-facing behavior changed
