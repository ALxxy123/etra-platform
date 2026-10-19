# StreamPay production acceptance — 1.40.2

The owner explicitly chose bounded production validation instead of waiting for Sandbox. This supersedes the earlier no-provider-call boundary for these tests only; historical1.40.1freeze evidence remains unchanged. Production validation is not proof of zero vulnerabilities or of all provider edge cases.

Observed on18October2026UTC (18–19OctoberAsia/Riyadh), using the existing merchant's API-key authentication without printing/storing credentials:

| Check | Observed result |
| --- | --- |
| Organization list/details/insights | HTTP200; details top-level status/valid_until; insights top-level decimal-string amount_collected |
| Dedicated1SAR ONE_OFF product and unpaid link | HTTP200; explicit expiry accepted and read back exactly; no charge attempted |
| Deactivate a still-valid dedicated link | PATCH200INACTIVE; independent GETINACTIVE; insights zero |
| Natural expiry on a second dedicated link | Browser refused checkout with “Payment link has expired”; authenticated GET later reported COMPLETED, elapsed valid_until and zero collection |
| PATCHINACTIVE on that naturally expired link | HTTP403; not interpreted as closure or authentication proof by itself |
| Historical paid sample | Insights were positive and matched the local SAR amount; local settlement was not pending; no identifiers/customer details disclosed |
| Initial scheduled LIVE cycle | Ran and flagged one missing historical subscription link404; reservation retained, no checkout released. The reference could not be matched across all58provider links. Requires manual reconciliation; no automatic deletion/reassignment. |

The1.40.2fix treats COMPLETED as unpaid expiry only with exact zero collection and a past provider expiry. No new payment is inferred from a link status alone. The final release still requires fresh closure/zero evidence and the configured grace; contradictory evidence clears old proof. Before PATCH, an already closed link is inspected. If expiry races with PATCH403, one fresh inspection must independently prove closure; unresolved/unauthorized states retain holds and incident handling.

Activation was first applied with LIVE, expiry enabled,60minuteTTL,24hourgrace and batch1per5minutes. A new durable backup was confirmed before the change. The lifecycle was subsequently returned to OFF while the observed COMPLETED compatibility defect was fixed; expiry remained enabled. Do not mistake the activation receipt for final deployment verification of1.40.2.

The obsolete TEST service1.32.1shared the production database/key and was stopped; its endpoint then returned502. The other application sharing the database runs1.40.1frommain and uses the database singleton lock. It must receive the same forward patch before LIVE is re-enabled; do not run incompatible workers together. Do not restart TEST until isolated and upgraded.

Residual boundaries: no new end-to-end capture/refund or signed-webhook delivery was executed, no maximum late-settlement bound was established, and zero current collection cannot prove money will never arrive. Preserve all financial history and handle late settlement. Existing trusted-proxy and database-CA configuration risks are separate and remain unresolved. Keep the historical sandbox checklist for broader acceptance; production probes do not authorize uncontrolled customer-payment experiments.
