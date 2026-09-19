# National Day campaign visual QA

Final result: passed for the supplied desktop campaign composition and requested flag correction.

Reference: user attachment `codex-clipboard-bb0c013e-3fb4-4386-b162-c877694c8425.png` (1450 × 627). Local comparison: in-app browser, 1450 × 627, homepage, top of page. The original campaign artwork is reused, excluding its captured announcement/outer scrollbar. The announcement is live HTML with the explicitly requested ET96 code and corrected 30 × 20 Saudi flag.

Resolved: approximate map and logo fallback replaced with supplied posters/map/lettering; extra floating offer card removed; desktop navigation excluded from the pictured campaign composition. Typography, spacing, colors and artwork in the campaign body come directly from the supplied image. Existing theme remains available through the seasonal switch.

Interaction checks: browse-programmes link navigates to /store/products; support trigger opens its real dialog; screen-reader heading and labelled keyboard-focusable campaign links remain available. 390 × 844 mobile check: readable HTML content and original poster artwork, correct flag proportions, no horizontal overflow. Mobile is a responsive adaptation because no mobile reference was supplied.

Validation: TypeScript passed; 26 existing landing, shell and header tests passed. Catalogue APIs are unavailable in local preview; existing error states below the campaign remain and are unrelated to this visual change. Raster campaign text does not reflow or update from the live catalogue on desktop; this intentionally follows the user's request to use the supplied image for exact artwork fidelity.
