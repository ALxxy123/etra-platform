# Production verification

## Saudi Riyal asset provenance

- Authority: Saudi Central Bank (SAMA)
- Source: https://www.sama.gov.sa/ar-sa/Currency/Documents/Saudi_Riyal_Symbol-2.svg
- Integrity contract: viewBox `0 0 1124.14 1256.39`, two official path elements.
- Policy: do not redraw or replace the asset; re-fetch from SAMA and rerun the integrity test when updating it.

The checked-in file was compared with the SAMA response for its viewBox and both complete path elements before use. The application colors the unchanged geometry through a CSS mask.

## Read-only production checks

Run `pnpm verify:production`. Set `PRODUCTION_URL` only when verifying a different approved environment. The command performs read-only requests for health, database state, public course and blog totals, and required security headers. A real total of zero is valid and is never replaced with sample data.

The verifier prints only the URL, pass/fail state, health/database state, uptime, and public totals. It never prints cookies, authorization data, response bodies, or deployment secrets.

## Cranl dry run and secret handling

Provide `CRANL_API_TOKEN` and `CRANL_APP_ID` to the process through the operator's secret manager, not committed files or copied command history. Then run:

```powershell
$env:DRY_RUN = '1'
node scripts/cranl-deploy.mjs
Remove-Item Env:DRY_RUN
```

The Codex MCP configuration must refer to the environment variable name only:

```toml
[mcp_servers.cranl]
bearer_token_env_var = "CRANL_API_TOKEN"
```

If a token value itself appears in `bearer_token_env_var`, rotate that token, correct the configuration, and restart Codex. Never copy or print the old token.
