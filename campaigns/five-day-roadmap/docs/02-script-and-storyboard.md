# 02 · Script & storyboard — THE FIVE-DAY ROADMAP · خمسة أيام تصنع الفرق

**Core message:** «خمسة أيام تفصلك عن بناء أول شبكة مؤسسات لك.»
**Format:** 28.0 s · 60 fps · 9:16 master, 16:9 and 1:1 recomposed · one continuous camera, no cuts.

**Voice-over** (exact brief script; ElevenLabs Lama - Youthful, Eleven v4):
> ودّك تدخل مجال الشبكات؟ شوف وش بتبني خلال خمسة أيام. تبدأ بمختبرات سيسكو من متصفحك، وبعدها تتعلّم عناوين الآي بي وتقسيم الشبكات. تقسّم الشبكة بالـ VLANs، وتضبط التوجيه بالـ OSPF، وتتعلّم كيف تحمي شبكتك. وفي اليوم الخامس، تجمع كل اللي تعلّمته، وتبني شبكة مؤسسات متكاملة بيدك. نبدأ يوم ثلاثة عشر ديسمبر. احجز مقعدك الحين، وابدأ رحلتك مع إترا.

All times below come from `config/timeline.json`, which `scripts/build-timeline.py` builds from the measured VO word times plus a 0.30 s offset.

| Time | VO | Picture (world position → camera) | Sound |
|---|---|---|---|
| 0.0–0.75 | — | **Line reveal**: the road draws down out of darkness; the ETRA logo opens the corner | air rise, sub pulse, 8th clock tick |
| 0.45–2.2 | ودّك تدخل مجال الشبكات؟ | **«5»** rises out of its mask, then «أيام» | soft impact, Fm(add9) haze |
| 2.2 | شوف وش بتبني | «لبناء أول شبكة مؤسسات لك.» | text swish |
| 3.33 | خمسة أيام | a 5-stop preview (01→05) lights in sequence; a light pulse runs down the whole road | five rising mallet notes |
| 3.86–4.5 | تبدأ | the camera travels down; node 01 → **Active**; the HUD «DAY 01 / 05» takes the logo's corner | air move, node chime (F5); the beat starts (kick + bass) |
| 4.5–7.4 | بمختبرات سيسكو من متصفحك | **Station 01**: the real ETRA lab in a browser (etra.sa/student/network-labs). «show ip interface brief» is typed into the real input, and the real output prints | real key clicks, enter, data |
| 6.35–8.5 | وبعدها تتعلّم عناوين الآي بي | the IP rows (Vlan10/20/30 → 10.10.x.1) are ringed; the camera eases lower; **192.168.1.0/24** drops in, octet by octet | highlight chime, digit swish |
| 8.99–10.0 | وتقسيم الشبكات | the 256-address block **splits into four /26**: .0–.63, .64–.127, .128–.191, .192–.255, 62 hosts each | four split ticks |
| 10.0–12.0 | تقسّم الشبكة بالـ VLANs | node 01 → **Completed** (green); progress runs on to **Station 02**: two switches, VLAN 10/20/30, an 802.1Q trunk drawn as three tagged lanes; a frame tagged «10» reaches only VLAN 10 | done chime, node G5, + **16th mallet arpeggio** |
| 12.0–14.1 | وتضبط التوجيه بالـ OSPF | **Station 03**: VLAN 10 → SVI → VLAN 20 (the packet changes colour at the hop); R1/R2/DSW1 in OSPF area 0 exchange hellos and read **FULL** | node Ab5, + **hats and rim** |
| 14.1–16.0 | وتتعلّم كيف تحمي شبكتك | **Station 04**: ROOT BRIDGE elected, the redundant link goes BLOCKING, an unauthorised switch's BPDU hits a PortFast edge port and it goes **BPDU GUARD · ERR-DISABLED** | node Bb5, block, guard, + **bell counter-line** |
| 16.1–17.4 | وفي اليوم الخامس | **Station 05** title; the music breaks down for one bar | node C6, riser |
| 17.4–19.1 | تجمع كل اللي تعلّمته | **isometric Three-Tier network** built tier by tier: CORE (R1, R2) → DISTRIBUTION (DSW1, DSW2) → ACCESS (ASW1, ASW2), each plane, device drop and link | the **groove drops** on «تجمع»; a sub thud per tier |
| 19.1–20.7 | وتبني شبكة مؤسسات | 12 hosts on VLAN 10/20/30; traffic crosses every tier | host ticks, data |
| 20.7 | متكاملة | node 05 **Completed**; a green completion wave runs core → access | **F MAJOR success bloom** |
| 20.8–22.2 | بيدك | **pull-back**: the camera rises to show the whole road, all five nodes completed, every station visible as one map | swell |
| 22.0–23.8 | نبدأ يوم 13 ديسمبر | the map fades behind the end card; the logo, the bootcamp name, «5 أيام · 15 ساعة تدريبية · عن بُعد», then «يبدأ **13 ديسمبر**» | brand reveal, pop |
| 23.6–24.4 | — | **285.95 ⃁** (390 struck, muted); the two offers as separate pills | pop, strike, chips |
| 24.1–25.2 | احجز مقعدك الحين | the **سجّل الآن** button arrives and is pressed on «الحين» | tap |
| 25.4 | وابدأ رحلتك | etra.sa + fine print (offer terms) | url swish |
| 26.59 | مع إترا | **ETRA signature**: a light sheen crosses the logo while five points light in turn | the ETRA five-bell signature |
| 27.0–28.0 | — | hold on the end card (on screen from 22.0, so held for more than 4 s) | F6 tail |

## Recomposition per format (not crops)

| | 9:16 | 16:9 | 1:1 |
|---|---|---|---|
| Road | spine on the right; titles left of each node; content under the title | spine on the right; a title column beside the node; content to its left | compact column, as 9:16 |
| Day 01 | lab window full width, then the /26 blocks | lab window left of the title; /26 row across the frame | lab window full width |
| Camera | push-in on the lab (×1.14), ×1.06 on days 2–4 | push-ins ×1.08–1.10 | ×1.04–1.08 |
| End card | one centred column | two columns: identity and date on the right, price, offers and CTA on the left | name across the top; date and price side by side; offers in one row |
| Safe areas | HUD under y 260; content above y 1560 (bottom UI); nodes clear of the right rail | ≥ 70 px margins | ≥ 60 px margins |

Frames per station (exported masters) are in `docs/qa/frames-*.jpg`.
