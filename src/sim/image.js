// The Simulator's "Download image": a standalone SVG of one hypothetical plan, as a string.
// Built from a plain model (see simulatorImage in demo.js) that either holds monetary amounts or,
// by default, only indexed values, so a private image cannot leak a contribution or balance.
// No Node or browser APIs: scripts/build-demo.js bundles it for the browser.

const { W, H, FONT, esc, niceStep, compactMoney } = require("../ui/svg");

const COLORS = { balance: "#2563eb", contributed: "#5d6370", noCrash: "#15803d", crash: "#c2410c", text: "#16181d", muted: "#5d6370", soft: "#3f4450" };

/**
 * @param {{title:string, label:string, note:string, headline:string, axisCaption:string,
 *   symbol:string|null, years:number, crashYear:number|null, crashLabel:string|null,
 *   points:Array<{year:number, contributed:number, balance:number, noCrash:number|null}>,
 *   legend:{balance:string, contributed:string, noCrash:string|null},
 *   stats:Array<{label:string, value:string}>, footer:string[], url:string,
 *   subhead?:string, pause?:{from:number, to:number, label:string}|null,
 *   change?:{year:number, label:string}|null}} m
 *   symbol null draws an index axis (plain numbers); otherwise money labels with that symbol.
 *   subhead, pause and change are the contribution schedule's: a second headline line, a shaded
 *   span of years and a marker.
 * @returns {string} A standalone SVG document
 */
function renderSimulatorImageSvg(m) {
  const left = 120, right = W - 60, top = 252, bottom = 486;
  const last = m.points[m.points.length - 1];
  const years = Math.max(m.years, last.year, 0.0001);
  const max = Math.max(1, ...m.points.map((p) => Math.max(p.contributed, p.balance, p.noCrash || 0)));
  const step = niceStep(max, 4);
  const yTop = Math.ceil(max / step) * step;
  const x = (yr) => left + (yr / years) * (right - left);
  const y = (v) => bottom - (v / yTop) * (bottom - top);
  const out = [];
  const text = (tx, ty, str, attrs = "") => out.push(`<text x="${tx}" y="${ty}" ${attrs}>${esc(str)}</text>`);

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">`);
  out.push(`<title>${esc(m.title)}: ${esc(m.label)}</title>`);
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  text(60, 78, m.title, `font-size="38" font-weight="700" fill="${COLORS.text}"`);
  text(W - 60, 78, m.url, 'font-size="17" fill="#2563eb" text-anchor="end"');

  // The label that must always be on the image, as a pill, then the privacy note beside it.
  const pill = Math.round(m.label.length * 10.2 + 32);
  out.push(`<rect x="60" y="96" width="${pill}" height="34" rx="17" fill="#fff4d6" stroke="#e0b44c"/>`);
  text(76, 119, m.label, 'font-size="19" font-weight="600" fill="#6b4a00"');
  if (m.note) text(60 + pill + 16, 119, m.note, `font-size="18" fill="${COLORS.soft}"`);
  // A second headline line moves the rows around it apart.
  const headY = m.subhead ? 160 : 168;
  const legendY = m.subhead ? 212 : 198;
  text(60, headY, m.headline, `font-size="21" fill="${COLORS.soft}"`);
  if (m.subhead) text(60, headY + 26, m.subhead, `font-size="19" font-weight="600" fill="${COLORS.text}"`);
  text(left, top - 14, m.axisCaption, `font-size="16" fill="${COLORS.muted}"`);

  // Under the grid and the lines, so it hides neither.
  if (m.pause) {
    const x1 = x(m.pause.from), x2 = x(Math.min(m.pause.to, years));
    out.push(`<rect x="${x1.toFixed(1)}" y="${top}" width="${Math.max(2, x2 - x1).toFixed(1)}" height="${bottom - top}" fill="#eef0f4"/>`);
  }

  // Index numbers are shown in full until they would no longer fit, then shortened like money.
  const axisLabel = (v) => (m.symbol === null && v < 1e9 ? String(Math.round(v * 10) / 10) : compactMoney(v, m.symbol || ""));
  for (let v = 0; v <= yTop + step / 2; v += step) {
    out.push(`<line x1="${left}" x2="${right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#e3e5ea" stroke-width="1"/>`);
    text(left - 12, (y(v) + 6).toFixed(1), axisLabel(v), `font-size="17" fill="${COLORS.muted}" text-anchor="end"`);
  }
  const yearStep = years <= 5 ? 1 : years <= 12 ? 2 : years <= 25 ? 5 : 10;
  for (let yr = 0; yr <= years + 1e-9; yr += yearStep) {
    const tx = x(yr).toFixed(1);
    out.push(`<line x1="${tx}" x2="${tx}" y1="${bottom}" y2="${bottom + 6}" stroke="#9aa0ab"/>`);
    text(tx, bottom + 28, yr === 0 ? "Start" : `Year ${yr}`, `font-size="17" fill="${COLORS.muted}" text-anchor="${yr === 0 ? "start" : "middle"}"`);
  }

  if (m.crashYear !== null && m.crashLabel) {
    const cx = x(m.crashYear).toFixed(1);
    out.push(`<line x1="${cx}" x2="${cx}" y1="${top}" y2="${bottom}" stroke="${COLORS.crash}" stroke-width="2" stroke-dasharray="6 5"/>`);
    // Left of the line when it would otherwise run off the image (a crash at the end of the plan).
    const end = Number(cx) + 8 + m.crashLabel.length * 10.5 > W - 10;
    text(Number(cx) + (end ? -8 : 8), top + 22, m.crashLabel, `font-size="18" font-weight="600" fill="${COLORS.crash}"${end ? ' text-anchor="end"' : ""}`);
  }
  const path = (key) => m.points.map((p) => `${x(p.year).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  if (m.legend.noCrash) out.push(`<polyline points="${path("noCrash")}" fill="none" stroke="${COLORS.noCrash}" stroke-width="3" stroke-linejoin="round"/>`);
  out.push(`<polyline points="${path("contributed")}" fill="none" stroke="${COLORS.contributed}" stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"/>`);
  out.push(`<polyline points="${path("balance")}" fill="none" stroke="${COLORS.balance}" stroke-width="4" stroke-linejoin="round"/>`);

  // Schedule labels sit at the bottom of the plot, on two rows, clear of the crash label at the top.
  const marker = (mx, my, label) => {
    const end = mx > right - label.length * 9.5 - 8;
    text((end ? mx - 6 : mx + 6).toFixed(1), my, label, `font-size="16" font-weight="600" fill="${COLORS.text}" stroke="#ffffff" stroke-width="4" paint-order="stroke" text-anchor="${end ? "end" : "start"}"`);
  };
  if (m.change) {
    const cx = x(m.change.year);
    out.push(`<line x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${top}" y2="${bottom}" stroke="${COLORS.muted}" stroke-width="2" stroke-dasharray="2 4"/>`);
    marker(cx, bottom - 10, m.change.label);
  }
  if (m.pause) marker(x(m.pause.from), bottom - 32, m.pause.label);

  // Legend: one row above the plot, so it never sits on a line or the crash marker.
  const rows = [[COLORS.balance, 'stroke-width="4"', m.legend.balance], [COLORS.contributed, 'stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"', m.legend.contributed]];
  if (m.legend.noCrash) rows.push([COLORS.noCrash, 'stroke-width="3"', m.legend.noCrash]);
  let lx = 60;
  rows.forEach(([color, attrs, label]) => {
    out.push(`<line x1="${lx}" x2="${lx + 36}" y1="${legendY}" y2="${legendY}" stroke="${color}" ${attrs}/>`);
    text(lx + 46, legendY + 6, label, `font-size="18" fill="${COLORS.text}"`);
    lx += 46 + Math.round(label.length * 9.6) + 34;
  });

  const colW = (W - 120) / m.stats.length;
  // Long amounts shrink all the values together, so none runs into the next one or off the image.
  // About 0.58em per bold character; the last value may also use the margin.
  const room = (i) => (i === m.stats.length - 1 ? colW + 50 : colW - 16);
  const statSize = Math.min(28, ...m.stats.map((s, i) => Math.floor(room(i) / (s.value.length * 0.58))));
  m.stats.forEach((s, i) => {
    const sx = 60 + i * colW;
    text(sx, 540, s.label, `font-size="17" fill="${COLORS.muted}"`);
    text(sx, 574, s.value, `font-size="${statSize}" font-weight="700" fill="${COLORS.text}"`);
  });
  // A goal line with very long amounts is squeezed to the image's width instead of running off it.
  m.footer.forEach((line, i) => text(60, 612 + i * 22, line, `font-size="15" fill="${COLORS.muted}"${line.length > 155 ? ` textLength="${W - 120}" lengthAdjust="spacingAndGlyphs"` : ""}`));
  out.push("</svg>");
  return out.join("\n") + "\n";
}

module.exports = { renderSimulatorImageSvg };
