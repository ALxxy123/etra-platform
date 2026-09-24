# Project instructions

## Versioning

The user requires a version increment whenever a completed change set modifies, adds, fixes, or improves the platform.

- Use SemVer: PATCH for fixes and visual refinements, MINOR for new compatible features, MAJOR for breaking changes.
- Keep the root package.json, apps/web/package.json, and apps/api/package.json versions synchronized for each platform release.
- Add a concise release note under docs/releases/<version>.md describing the change and validation.
- The footer reads the web package version at build time. Do not hardcode a separate version in UI components.
- Preserve unrelated uncommitted work. Do not include another task's changes merely to make the working tree clean.
