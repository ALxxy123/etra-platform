# ETRA Presentation Design System

## Brand foundation

The system follows `هوية اترا البصرية.pdf` and uses the official logo without reconstruction.

| Token | Value | Use |
|---|---:|---|
| `--etra-primary` | `#5234B7` | Primary emphasis, active flow, dark-light bridge |
| `--etra-secondary` | `#9E59CD` | Secondary emphasis, editorial accents |
| `--etra-dark` | `#0C0914` | Hero backgrounds |
| `--etra-dark-2` | `#120C21` | Dark surfaces |
| `--etra-dark-3` | `#191126` | Elevated dark surfaces |
| `--etra-paper` | `#FFFFFF` | Light slides |
| `--etra-surface` | `#F8F7FB` | Editorial light surface |
| `--etra-soft` | `#F1EEF8` | Secondary light surface |
| `--etra-ink` | `#17141F` | Primary light-slide text |

No unrelated accent colors are introduced. Neutral gray differentiates “not now” states; labels, line treatment, and icons ensure meaning never depends on color alone.

## Canvas and grid

- Logical canvas: 1920×1080, 16:9.
- Safe area: 118 px horizontally, 86 px vertically.
- Global chrome: logo at physical top-left; two-digit slide number at physical top-right.
- Content does not reflow at viewport breakpoints. The canvas scales as one object.
- Common columns: 12-column mental grid with 36–72 px internal gaps.
- Spacing rhythm: 8, 12, 18, 24, 36, 54, 72, 96, 118 px.

## Typography

Primary font: locally hosted Thmanyah Sans. JetBrains Mono is reserved for Latin technical labels, slide numbers, entity names, and numeric sequencing.

- Display XL: 116–146 px, 800.
- Display L: 78–96 px, 800.
- Heading: 54–72 px, 750–800.
- Subheading: 30–42 px, 650–750.
- Body: 22–31 px, 400–650.
- Caption/micro: 13–18 px, 500–700.

Arabic lines remain short and natural. English is limited to established technical terms.

## Shape and depth

- Editorial corners: 18–38 px.
- Circular systems express focus, scope, or identity.
- Shadows are soft and used only for coded mockups, documents, and elevated editorial objects.
- Thin contour rings echo the visual identity and create depth without decorative noise.

## Light and dark rhythm

Dark slides introduce chapters, frame decisions, and create impact. Light slides explain, compare, or facilitate workshop activity. Switching is chapter-based rather than decorative.

## Motion

- Entry: opacity + 24 px translate, 620 ms.
- Stagger: 90 ms increments.
- Easing: `cubic-bezier(0.22, 1, 0.36, 1)`.
- No looping, bouncing, spinning, glitch, or particle effects.
- `prefers-reduced-motion` and print mode disable animations and force final states.

## Illustration and icon rules

- Storyset Amico is the single illustration family.
- Illustration colors are placed on ETRA-neutral or purple surfaces to harmonize with the brand.
- Lucide outline icons use consistent stroke weight and never substitute emoji.
- No real photos, AI portraits, personal names, family or tribal names, or fake profiles.

## Accessibility

- Light text on dark slides and ink text on light slides meet strong projector contrast.
- Body copy is at least 22 px on the 1920×1080 canvas.
- Every control has an Arabic accessible label and keyboard focus style.
- Diagrams pair color with ordering, labels, icons, and connectors.
