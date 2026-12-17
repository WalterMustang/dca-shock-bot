// SVG chart for a historical replay, as a string. The same renderer makes the downloadable
// file at build time and the chart on the page, so they always match.
// No Node or browser APIs: scripts/build-demo.js bundles it for the browser too.

const W = 1200;
const H = 675;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function niceStep(max, count) {
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
}

/** "$25k", "$1.5M": short axis labels, the same in every locale. */
function compactMoney(value, symbol) {
  const trim = (n) => String(Math.round(n * 10) / 10);
  if (value >= 1e6) return `${symbol}${trim(value / 1e6)}M`;
  if (value >= 1e3) return `${symbol}${trim(value / 1e3)}k`;
  return `${symbol}${Math.round(value)}`;
}

const dayNumber = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;

/**
 * @param {{title:string, subtitle:string, symbol:string,
 *   weeks:Array<{date:string, contributed:number, value:number}>,
 *   stats:Array<{label:string, value:string}>, footer:string[], url:string,
 *   valueLabel:string, contributedLabel:string}} c
 * @returns {string} A standalone SVG document
 */
function renderReplayChartSvg(c) {
  const left = 120, right = W - 60, top = 175, bottom = 470;
  const d0 = dayNumber(c.weeks[0].date);
  const d1 = dayNumber(c.weeks[c.weeks.length - 1].date);
  const max = Math.max(1, ...c.weeks.map((w) => Math.max(w.value, w.contributed)));
  const step = niceStep(max, 4);
  const yTop = Math.ceil(max / step) * step;
  const x = (iso) => left + ((dayNumber(iso) - d0) / Math.max(1, d1 - d0)) * (right - left);
  const y = (v) => bottom - (v / yTop) * (bottom - top);
  const out = [];
  const text = (tx, ty, str, attrs = "") => out.push(`<text x="${tx}" y="${ty}" ${attrs}>${esc(str)}</text>`);

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">`);
  out.push(`<title>${esc(c.title)}: ${esc(c.subtitle)}</title>`);
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  text(60, 78, c.title, 'font-size="38" font-weight="700" fill="#16181d"');
  text(60, 116, c.subtitle, 'font-size="22" fill="#3f4450"');

  for (let v = 0; v <= yTop + step / 2; v += step) {
    out.push(`<line x1="${left}" x2="${right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#e3e5ea" stroke-width="1"/>`);
    text(left - 12, (y(v) + 6).toFixed(1), compactMoney(v, c.symbol), 'font-size="17" fill="#5d6370" text-anchor="end"');
  }
  const firstYear = Number(c.weeks[0].date.slice(0, 4));
  const lastYear = Number(c.weeks[c.weeks.length - 1].date.slice(0, 4));
  for (let yr = firstYear; yr <= lastYear + 1; yr++) {
    const iso = `${yr}-01-01`;
    const dn = dayNumber(iso);
    // Only years that start inside the window (the first one may start a few days before it).
    if (dn < d0 - 7 || dn > d1) continue;
    const tx = Math.max(left, x(iso));
    out.push(`<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${bottom}" y2="${bottom + 6}" stroke="#9aa0ab"/>`);
    text(tx.toFixed(1), bottom + 28, String(yr), 'font-size="17" fill="#5d6370" text-anchor="middle"');
  }
  const path = (key) => c.weeks.map((w) => `${x(w.date).toFixed(1)},${y(w[key]).toFixed(1)}`).join(" ");
  out.push(`<polyline points="${path("contributed")}" fill="none" stroke="#5d6370" stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"/>`);
  out.push(`<polyline points="${path("value")}" fill="none" stroke="#2563eb" stroke-width="4" stroke-linejoin="round"/>`);

  // Legend, top left of the plot.
  out.push(`<line x1="${left + 16}" x2="${left + 52}" y1="${top + 4}" y2="${top + 4}" stroke="#2563eb" stroke-width="4"/>`);
  text(left + 62, top + 10, c.valueLabel, 'font-size="18" fill="#16181d"');
  out.push(`<line x1="${left + 16}" x2="${left + 52}" y1="${top + 34}" y2="${top + 34}" stroke="#5d6370" stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"/>`);
  text(left + 62, top + 40, c.contributedLabel, 'font-size="18" fill="#16181d"');

  const colW = (W - 120) / c.stats.length;
  c.stats.forEach((s, i) => {
    const sx = 60 + i * colW;
    text(sx, 540, s.label, 'font-size="17" fill="#5d6370"');
    text(sx, 574, s.value, 'font-size="28" font-weight="700" fill="#16181d"');
  });
  c.footer.forEach((line, i) => text(60, 612 + i * 22, line, 'font-size="15" fill="#5d6370"'));
  text(W - 60, 78, c.url, 'font-size="17" fill="#2563eb" text-anchor="end"');
  out.push("</svg>");
  return out.join("\n") + "\n";
}

module.exports = { renderReplayChartSvg, compactMoney };
