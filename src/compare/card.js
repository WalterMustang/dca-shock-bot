// The shareable comparison card: one standalone 1200×675 SVG, as a string. The browser demo saves
// it as SVG or PNG and scripts/compare-assets.js writes the same file from Node.
// No Node or browser APIs: scripts/build-demo.js bundles it for the browser.

const { W, H, FONT, esc } = require("../ui/svg");

const INK = { text: "#16181d", soft: "#3f4450", muted: "#5d6370", grid: "#e3e5ea", zero: "#9aa0ab", link: "#2563eb" };
// One fixed style per asset, whatever its rank. Checked for color-blind separation; the dashes
// and the names at the line ends mean color never has to carry the difference alone.
const STYLES = {
  btc: { color: "#e8590c", dash: "" },
  eth: { color: "#1d6fd1", dash: "" },
  sol: { color: "#9333a8", dash: "10 5" },
  sp500: { color: "#0b8a6a", dash: "3 5" }
};

/** Move label positions apart so they are at least `gap` from each other and inside [min, max]. */
function spreadLabels(ys, gap, min, max) {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  order.forEach((o, k) => { o.y = Math.max(o.y, k === 0 ? min : order[k - 1].y + gap); });
  for (let k = order.length - 1; k >= 0; k--) {
    order[k].y = Math.min(order[k].y, k === order.length - 1 ? max : order[k + 1].y - gap);
  }
  const out = [];
  order.forEach((o) => { out[o.i] = o.y; });
  return out;
}

/**
 * @param {{title:string, subtitle:string, plan:string, label:string, badge:string, url:string,
 *   chart:{caption:string, count:number, min:number, max:number, yTicks:Array<{value:number, label:string}>,
 *     xTicks:Array<{index:number, label:string}>, series:Array<{id:string, label:string, values:number[]}>},
 *   ranked:Array<{id:string, label:string, multiple:string, roi:string, detail:string, benchmark:string}>,
 *   footer:string[]}} m
 * @returns {string} A standalone SVG document
 */
function renderCompareCardSvg(m) {
  const left = 118, right = 640, top = 230, bottom = 520;
  const { chart } = m;
  const x = (i) => left + (i / Math.max(1, chart.count - 1)) * (right - left);
  const y = (v) => bottom - ((v - chart.min) / (chart.max - chart.min)) * (bottom - top);
  const out = [];
  const text = (tx, ty, str, attrs = "") => out.push(`<text x="${tx}" y="${ty}" ${attrs}>${esc(str)}</text>`);
  const line = (x1, y1, x2, y2, attrs) => out.push(`<line x1="${x1}" x2="${x2}" y1="${y1}" y2="${y2}" ${attrs}/>`);
  const dash = (id) => (STYLES[id].dash ? ` stroke-dasharray="${STYLES[id].dash}"` : "");

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}">`);
  out.push(`<title>${esc(m.title)}: ${esc(m.subtitle)}</title>`);
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  text(60, 74, m.title, `font-size="40" font-weight="700" fill="${INK.text}"`);
  text(60, 112, m.subtitle, `font-size="24" font-weight="600" fill="${INK.soft}"`);
  text(60, 143, m.plan, `font-size="20" fill="${INK.soft}"`);

  // What kind of numbers these are, then the notice when a shorter history moved the start.
  let px = 60;
  const pill = (str, fill, stroke, ink) => {
    const width = Math.round(str.length * 8.7 + 28);
    out.push(`<rect x="${px}" y="158" width="${width}" height="30" rx="15" fill="${fill}" stroke="${stroke}"/>`);
    text(px + 14, 179, str, `font-size="17" font-weight="600" fill="${ink}"`);
    px += width + 10;
  };
  pill(m.label, "#eef3fe", "#a9c1f5", "#1e3f8f");
  if (m.badge) pill(m.badge, "#fff4d6", "#e0b44c", "#6b4a00");

  text(60, 212, chart.caption, `font-size="16" fill="${INK.muted}"`);
  for (const t of chart.yTicks) {
    const ty = y(t.value).toFixed(1);
    line(left, ty, right, ty, `stroke="${t.value === 0 ? INK.zero : INK.grid}" stroke-width="${t.value === 0 ? 2 : 1}"`);
    text(left - 10, (y(t.value) + 6).toFixed(1), t.label, `font-size="17" fill="${INK.muted}" text-anchor="end"`);
  }
  for (const t of chart.xTicks) {
    const anchor = t.index === 0 ? "start" : "middle";
    line(x(t.index).toFixed(1), bottom, x(t.index).toFixed(1), bottom + 6, `stroke="${INK.zero}"`);
    text(x(t.index).toFixed(1), bottom + 27, t.label, `font-size="17" fill="${INK.muted}" text-anchor="${anchor}"`);
  }
  for (const s of chart.series) {
    const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    out.push(`<polyline points="${pts}" fill="none" stroke="${STYLES[s.id].color}" stroke-width="4" stroke-linejoin="round"${dash(s.id)}/>`);
  }
  const ends = chart.series.map((s) => y(s.values[s.values.length - 1]));
  spreadLabels(ends, 22, top + 8, bottom - 4).forEach((ly, i) => {
    text(right + 10, (ly + 6).toFixed(1), chart.series[i].label, `font-size="17" font-weight="700" fill="${INK.text}"`);
  });

  // Ranked outcomes: the multiple is the headline number of each row.
  const rx = 752, rowH = 86;
  text(rx, 212, "Ranked by DCA final value", `font-size="16" fill="${INK.muted}"`);
  m.ranked.forEach((r, i) => {
    const ry = 224 + i * rowH;
    if (i > 0) line(rx, ry - 2, W - 60, ry - 2, `stroke="${INK.grid}"`);
    text(rx, ry + 32, `${i + 1}`, `font-size="24" font-weight="700" fill="${INK.muted}"`);
    line(rx + 28, ry + 24, rx + 62, ry + 24, `stroke="${STYLES[r.id].color}" stroke-width="5"${dash(r.id)}`);
    text(rx + 74, ry + 32, r.label, `font-size="25" font-weight="700" fill="${INK.text}"`);
    text(W - 60, ry + 32, r.multiple, `font-size="32" font-weight="700" fill="${INK.text}" text-anchor="end"`);
    text(rx + 28, ry + 55, r.detail, `font-size="16" fill="${INK.soft}"`);
    text(rx + 28, ry + 76, r.benchmark, `font-size="16" fill="${INK.soft}"`);
    text(W - 188, ry + 32, r.roi, `font-size="19" font-weight="600" fill="${INK.soft}" text-anchor="end"`);
  });

  m.footer.forEach((str, i) => text(60, 590 + i * 20, str, `font-size="14.5" fill="${INK.muted}"`));
  text(W - 60, 74, m.url, `font-size="17" fill="${INK.link}" text-anchor="end"`);
  out.push("</svg>");
  return out.join("\n") + "\n";
}

module.exports = { renderCompareCardSvg, spreadLabels };
