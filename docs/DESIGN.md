# Design

The browser demo is designed for a 390px phone first. Wider screens get the same single column, up to 34rem.

## Layout

- Four tabs, always in this order: **Simulator** (default, clean URL), **Coach** (`#coach`), **Replay** (`#replay`), **Compare** (`#compare`).
- The page never scrolls sideways, down to 320px. A wide table scrolls inside its own box (`.table-scroll`).
- Everything you can tap is at least 44px high, source links included. Inputs use text of 16px or more, so iOS does not zoom in.
- Light and dark follow the system. Colors are the CSS variables at the top of `demo/styles.css`; reuse them.
- Errors sit under their field, and results wait until the value is fixed.

## Charts

- Inline SVG, drawn by our own code. No chart library, web font or external request; the page's CSP blocks them.
- Color never stands alone: series also have a dash pattern or a label at the line end.
- Axis labels must fit with the longest currency label (`CHF `), not only `$`.
- Downloads are 1200×675, made in the browser as SVG or PNG (`demo/export.js`).
- The bot's charts are separate: QuickChart.io URLs built in `index.js`.

## Private by default

- The Simulator image is indexed (money put in = 100) and shows no amounts until the visitor turns them on. The contribution schedule image follows the same rule; its goal is shown only with amounts.
- `#preset=` links carry a built-in preset ID only, never typed values.
- Simulator plan links (`#plan=1:…`) include private amounts, active schedule and goal. Warn before copying and require explicit consent for each copy.
- The CSV, the Compare card, the Replay chart, and `#compare=` and `#replay=` links do contain the typed amounts, and the page says so next to them.
- Compare's contribution plans put nothing in a link or a file.
- Compare's Start dates put nothing in a file, and nothing in the address until a window is opened, which is an ordinary comparison link with the amount.
- Nothing is stored: no cookies, local storage or analytics.

## Paths

Asset paths stay relative, because the site lives under `/dca-shock-bot/`.
