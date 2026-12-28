// Small helpers shared by the SVG images the browser demo exports (Replay chart, Simulator
// image). No Node or browser APIs: scripts/build-demo.js bundles it for the browser.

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

/** "$25k", "$1.5M", "$2.5e21": short axis labels, the same in every locale. */
function compactMoney(value, symbol) {
  const trim = (n) => String(Math.round(n * 10) / 10);
  // Past trillions a suffix no longer keeps the label inside the image's left margin.
  if (value >= 1e15) return `${symbol}${Number(value.toPrecision(3)).toExponential().replace("+", "")}`;
  if (value >= 1e12) return `${symbol}${trim(value / 1e12)}T`;
  if (value >= 1e9) return `${symbol}${trim(value / 1e9)}B`;
  if (value >= 1e6) return `${symbol}${trim(value / 1e6)}M`;
  if (value >= 1e3) return `${symbol}${trim(value / 1e3)}k`;
  return `${symbol}${Math.round(value)}`;
}

module.exports = { W, H, FONT, esc, niceStep, compactMoney };
