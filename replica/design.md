# Design tokens (original)
- Font: Inter Variable (self-hosted via @fontsource). Icons: Lucide.
- Brand: emerald `#10b981` (500), `#059669` (600, buttons), `#047857` (700 hover/text). Neutrals: Tailwind slate.
- Status: amber (pending/warning), red (owes/error), emerald (gets back/OK).
- Radius 8px inputs/buttons, 12px cards, 16px sheets. Shadow: `sm` only.
- Layout: mobile-first; bottom nav < md, 240px sidebar ≥ md; content max 1024px.
- Contrast: white on brand-600 = 4.8:1 (AA). Dark mode via `.dark` class, persisted.
- Components: Button(primary/secondary/ghost/danger), Input/Select/Textarea, Card, Badge, Modal (bottom sheet on mobile).
