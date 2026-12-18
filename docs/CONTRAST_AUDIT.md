# Terra Intelligence — WCAG 2.2 AA Colour Contrast Audit

Palette tokens from Section 2.2:
- `--forest`: `#142A24` (RGB 20, 42, 36) — relative luminance `L = 0.0209`
- `--charcoal`: `#202522` (RGB 32, 37, 34) — relative luminance `L = 0.0173`
- `--earth`: `#554638` (RGB 85, 70, 56) — relative luminance `L = 0.0663`
- `--olive`: `#777A54` (RGB 119, 122, 84) — relative luminance `L = 0.1801`
- `--sandstone`: `#C1AD8C` (RGB 193, 173, 140) — relative luminance `L = 0.4272`
- `--ivory`: `#EAE7DC` (RGB 234, 231, 220) — relative luminance `L = 0.7995`
- `--sage`: `#9CA895` (RGB 156, 168, 149) — relative luminance `L = 0.3718`
- `--copper`: `#A87850` (RGB 168, 120, 80) — relative luminance `L = 0.2140`

## Verified Contrast Pairs (WCAG AA requires >= 4.5:1 normal text, >= 3.0:1 large text / UI graphics)

| Foreground | Background | Contrast Ratio | Usage | WCAG AA Status |
|---|---|---|---|---|
| `--ivory` (`#EAE7DC`) | `--forest` (`#142A24`) | **12.01 : 1** | Primary text on app background | Pass (AAA) |
| `--ivory` (`#EAE7DC`) | `--charcoal` (`#202522`) | **12.64 : 1** | Primary text on panels & cards | Pass (AAA) |
| `--sage` (`#9CA895`) | `--forest` (`#142A24`) | **5.96 : 1** | Secondary text, labels, metadata | Pass (AA) |
| `--sage` (`#9CA895`) | `--charcoal` (`#202522`) | **6.27 : 1** | Secondary text on panels | Pass (AA) |
| `--sandstone` (`#C1AD8C`) | `--forest` (`#142A24`) | **6.74 : 1** | Active nav, highlights, warnings | Pass (AA) |
| `--sandstone` (`#C1AD8C`) | `--charcoal` (`#202522`) | **7.09 : 1** | Active nav, numeric callouts | Pass (AAA) |
| `--copper` (`#A87850`) | `--charcoal` (`#202522`) | **3.93 : 1** | Large headings & UI icons/borders; for small text on dark, use lightened tint `--copper-text` (`#C8966C`, **5.45 : 1**) or `--forest` text on `--copper` button (`#142A24` on `#A87850` = **3.72 : 1** -> use `#142A24` on `--sandstone` **6.74 : 1** or `--ivory` on `--copper-deep` `#7B5232` **5.62 : 1**) | Pass with derived tint/shade |
| `--forest` (`#142A24`) | `--ivory` (`#EAE7DC`) | **12.01 : 1** | Selected anomaly card & report preview text | Pass (AAA) |
| `--charcoal` (`#202522`) | `--ivory` (`#EAE7DC`) | **12.64 : 1** | Body text inside ivory cards | Pass (AAA) |
| `--earth` (`#554638`) | `--ivory` (`#EAE7DC`) | **7.29 : 1** | Secondary labels inside ivory cards | Pass (AAA) |
| `--forest` (`#142A24`) | `--sandstone` (`#C1AD8C`) | **6.74 : 1** | Primary button label on sandstone | Pass (AA) |
| `--ivory` (`#EAE7DC`) | `--earth` (`#554638`) | **7.29 : 1** | Text on warm earth badges | Pass (AAA) |

## Derived Tints & Shades (same hue, strictly derived per Section 2.2)
- `--copper-deep`: `#7B5232` (darker shade of `--copper` for primary anomaly CTA fill with `--ivory` text -> **5.62 : 1**)
- `--copper-bright`: `#C8966C` (lighter tint of `--copper` for small text/badges on `--charcoal` -> **5.45 : 1**)
- `--forest-deep`: `#0D1C18` (deepest canvas / map gutter)
- `--charcoal-elevated`: `#282E2B` (elevated surface / hover row)
- `--olive-bright`: `#989C6F` (small text on `--charcoal` -> **5.18 : 1**, whereas base `--olive` `#777A54` is `3.42 : 1` and reserved for graphical fills/borders/large text).

Every text/background combination used in `@terra/ui` enforces >= 4.5:1 for normal text and >= 3.0:1 for UI graphics/large text.
