# 0015: Workshop features (labels, offcut reuse, room layout, laminate, site measure)

Status: accepted, 2026-12-17

## Context

The feature gap analysis listed five "should have" items that let workshops move off spreadsheets and other planners: part labels, offcut reuse, room layout, laminate costing, and site measurement on a phone.

## Decisions

- **Contract stays additive (ADR 0014).** New fields (`finish`, `blindWidthMm`, `blindSide`, `layout`, `stockOffcuts`) all have defaults, so designs saved before engine 0.5.0 still parse and plan the same.
- **Laminate is a material, not a new concept.** Any catalog material up to 3 mm can be a finish. This covers decorative laminate, liners, acrylic and veneer sheets without new tables or prices. Thicker materials are refused as finish to catch mistakes.
- **Offcuts are nested first, on the server's terms.** The client may send offcut ids to try, but "Mark as cut" re-plans the saved revision on the server and checks each offcut is still available (or reserved for this project) inside a row lock, so inventory quantities are never taken from the client. Offcuts are used for a material only when they lower its new-sheet count, and the saving shown is the sheets avoided × sheet price, so the figure is money actually not spent. Cutting parts onto an offcut without saving a sheet would only move waste around and use up stock.
- **Room layout is linear runs, not free placement.** Cabinets keep their order; the engine places them along walls, adds fillers and computes the countertop. This keeps every output reproducible from the plan input and avoids a 2D drag editor for now.
- **Site measurements stay on the device.** No new tables or sync protocol; a production-only service worker caches the app shell (never `/v1/`). Projects are created only through the normal authenticated API.
- **Labels are made on the server** with pdfkit and `qrcode`, the same audited export path as other files, with a fixed creation date so the same revision gives the same file.
