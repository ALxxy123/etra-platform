# 01 · Verification (before the video was approved)

Checked on **2026-12-09** against the live platform API (`/api/courses/bootcamps/enterprise-networking-fundamentals-bootcamp`), the student-verification programme (`/api/student-verification/program`), the wallet cashback settings and the web app's design tokens (`apps/web/styles/tokens.css`). Every on-screen fact lives in `src/campaigns/five-day-roadmap/config/campaign.json`.

## Facts used on screen

| Item | On screen | Source / note |
|---|---|---|
| Bootcamp | معسكر إترا لأساسيات شبكات المؤسسات | API `title` |
| Start | يبدأ 13 ديسمبر | API `startsAt` 2026-12-13T17:00Z (8 pm Riyadh); ends 2026-12-17 |
| Length | 5 أيام · 15 ساعة تدريبية · عن بُعد | API `durationMinutes` 900; features: «15 ساعة تدريبية مباشرة عن بُعد على مدار 5 أيام»; `deliveryMode` LIVE |
| Price | 285.95 ⃁, was 390 (struck) | API `price` 285.95, `compareAtPrice` 390 |
| Student offer | خصم 20% للطلاب الجامعيين | student-verification programme, 20 %, after university-email verification (fine print) |
| Cashback | كاش باك 5% في محفظة إترا | wallet cashback `rateBps` 500, on the amount paid (fine print) |
| Offers | shown as **two separate pills**, never added into one number | stacking was not assumed |
| CTA | سجّل الآن · etra.sa | platform button style (brand gradient, radius 10) |
| «المقاعد محدودة» | **not shown** | `seats` = null and `seatsLeft` = null (6 enrolled): the bootcamp has no seat cap, so the claim would be false |

## The daily schedule — on-screen days follow the official plan

The brief's day mapping (Day 1 labs, Day 2 IP/subnetting, Day 3 VLANs, Day 4 OSPF/security) differs from the bootcamp's own **«خطة المعسكر»** (API description). The video follows the official plan:

| Station | Official day | Shown |
|---|---|---|
| 01 | أساسيات الشبكات وتصميم عناوين IP | the real Cisco IOL lab in the browser, then 192.168.1.0/24 → four /26 |
| 02 | VLANs, Access/Trunk, 802.1Q, isolation | 2 switches, VLAN 10/20/30, an 802.1Q trunk, a tagged frame reaching only its own VLAN |
| 03 | Inter-VLAN Routing, SVI, static and OSPF | SVI routing VLAN 10 → VLAN 20; R1/R2/DSW1 in OSPF area 0 reaching FULL |
| 04 | STP, Root Bridge, PortFast, BPDU Guard | root election, a blocked redundant link, a guarded edge port going err-disabled |
| 05 | Three-Tier project | Core R1/R2 · Distribution DSW1/DSW2 · Access ASW1/ASW2 · 12 hosts on VLAN 10/20/30 (the FAQ's final project) |

- The voice-over was kept word for word. It follows the same order and never names a day number, so it agrees with the official plan.
- ACL is not named in the official plan, so no ACL is shown. Day 4 is labelled «استقرار الشبكة وحمايتها», and its security content is STP and BPDU Guard.
- No lock or shield icons are used.

## Lab UI
- The lab browser on day 01 shows the real ETRA lab (`/student/network-labs`, Cisco IOL) from captured states.
- The command is the real «show ip interface brief», and the output is the real output.
- Only the device tabs, the terminal and the input are shown. The page header, which names the exercise «اليوم 4», is outside the crop, so it cannot contradict «اليوم الأول».

## Inconsistency to fix on the platform (not in the video)
- The description and features say labs run on ETRA servers with Cisco IOL and that **no Packet Tracer is needed**.
- The **FAQ** still says to install Packet Tracer and that the final project is built in it.
- The video follows the description: labs in the browser.
- The FAQ should be updated.

## Colours — official identity, two documented derivations
From `apps/web/styles/tokens.css`:
- `--color-primary` #5234B7 and `--color-secondary` #9E59CD (with the 135° gradient between them);
- lavender #C59BEF, paper #F6F3ED, ink #111016;
- `--color-success` #16A34A;
- button radius 10px;
- fonts Thmanyah Sans and JetBrains Mono.

The identity has **no navy and no "royal green"**, so two derivations were needed:
- **Navy #090B1D** is the brand indigo hue at very low lightness, used only as the background.
- **Progress green #16A34A** is the platform's own success token (light variant #4ADE80). It is used only for progress and completed states, never as a brand colour.

## Voice
- The voice is ElevenLabs "Lama - Youthful", the same voice as the previous ETRA ad (voice ID `2RafFuS0Cw1Tg2XUL2au`), with model Eleven v4. No substitute voice was used.
- The voice library describes Lama as neutral Saudi rather than pure Najdi.
- The delivery uses the requested colloquial phrasing (ودّك، وش، الحين، اللي).
- Pronunciations were checked with Scribe word transcripts of every take: سيسكو، آي بي، VLANs, OSPF (أو إس بي إف).
- Six full takes were generated: seeds 11, 37, 59, 137, 23 and 211.
- Every take mispronounced the brand name at the very end, and seeds 11 and 137 also swapped one word. Final edit:
  - **seed 59** supplies every word up to «مع»;
  - the single word «إترا» comes from an end-sentence regeneration with `previous_text` context (`end-b-seed59`).
- The edit is joined at a natural word gap, with no time-stretching and no speed-up. Its Scribe transcript matches the script (`docs/vo-final-edit-transcript.json`).
- The edit lasts 27.06 s, and speech ends at 26.97 s on the timeline, so the video was extended to **28 s**, within the 28 s limit.
