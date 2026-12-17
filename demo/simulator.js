// Simulator tab. All numbers come from DcaSimulator.simulatorDemoView (src/sim/demo.js,
// bundled into demo-core.js by scripts/build-demo.js), which runs the bot's own /dca
// simulation. This file reads the form, writes text and draws the chart as SVG.
// Nothing is stored or sent.
(function () {
  "use strict";

  var Sim = window.DcaSimulator;
  var Coach = window.DcaCoach;
  var SVG = "http://www.w3.org/2000/svg";
  var FIELDS = ["amount", "years", "returnPct", "feePct", "inflationPct", "crashSize", "crashYear"];
  var PRESET_INFO = { base: "Base", bull: "Bull", pain: "Pain" };
  var form = document.getElementById("sim-form");
  var crashToggle = document.getElementById("sim-crash");
  var currency = document.getElementById("sim-currency");

  function el(id) { return document.getElementById(id); }
  function setText(id, text) { el(id).textContent = text; }
  function input(field) { return el("sim-" + field); }
  function cadence() { return form.querySelector('input[name="cadence"]:checked').value; }

  // Currency labels, from the bot's own list. USD is the bot's default.
  Object.keys(Coach.CURRENCIES).forEach(function (code) {
    var option = document.createElement("option");
    option.value = code;
    option.textContent = Coach.CURRENCIES[code].code;
    if (code === Coach.DEFAULTS.currency) option.selected = true;
    currency.appendChild(option);
  });

  // Preset buttons, labelled from the bot's PRESETS values.
  var presetBox = el("sim-presets");
  Object.keys(PRESET_INFO).forEach(function (key) {
    var p = Sim.PRESETS[key];
    if (!p) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "preset";
    button.setAttribute("data-preset", key);
    button.setAttribute("aria-pressed", "false");
    var name = document.createElement("strong");
    name.textContent = PRESET_INFO[key];
    var rate = document.createElement("span");
    rate.textContent = p.annualReturnPct + "%/yr";
    var crash = document.createElement("span");
    crash.textContent = p.shockPct === null ? "no crash" : "−" + Math.abs(p.shockPct) + "% in yr " + p.shockYear;
    button.appendChild(name);
    button.appendChild(rate);
    button.appendChild(crash);
    button.addEventListener("click", function () { applyPreset(key); });
    presetBox.appendChild(button);
  });

  function applyPreset(key) {
    var values = Sim.presetForm(key);
    if (!values) return;
    ["amount", "years", "returnPct", "feePct", "inflationPct", "crashSize", "crashYear"].forEach(function (field) {
      if (values[field] !== undefined) input(field).value = values[field];
    });
    form.querySelector('input[name="cadence"][value="' + values.cadence + '"]').checked = true;
    crashToggle.checked = values.crash;
    render();
    markPreset(key);
  }

  function markPreset(key) {
    Array.prototype.forEach.call(presetBox.querySelectorAll(".preset"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-preset") === key ? "true" : "false");
    });
  }

  function readForm() {
    var values = { cadence: cadence(), crash: crashToggle.checked, currency: currency.value };
    FIELDS.forEach(function (field) { values[field] = input(field).value; });
    return values;
  }

  function render() {
    el("sim-crash-fields").hidden = !crashToggle.checked;
    setText("sim-amount-unit", cadence() === "monthly" ? "per month" : "per week");
    var result = Sim.simulatorDemoView(readForm());

    FIELDS.forEach(function (field) {
      var error = result.ok ? "" : (result.errors[field] || "");
      setText("sim-" + field + "-error", error);
      setText("sim-" + field + "-note", (result.notes && result.notes[field]) || "");
      input(field).setAttribute("aria-invalid", error ? "true" : "false");
    });
    // Open Advanced when one of its fields needs attention.
    if (!result.ok && (result.errors.feePct || result.errors.inflationPct)) form.querySelector(".advanced").open = true;

    el("sim-output").hidden = !result.ok;
    el("sim-invalid").hidden = result.ok;
    if (!result.ok) return;

    var v = result.view;
    var per = v.cadence;
    setText("sim-contributed", v.contributed);
    setText("sim-contributed-detail", v.contribution + " a " + per + " for " + plural(v.years, "year"));
    setText("sim-ending", v.ending);
    setText("sim-ending-detail", "At " + v.returnPct + "%/yr" + (v.feePct > 0 ? " minus a " + v.feePct + "% annual fee" : "") +
      (v.crash ? ", with a " + v.crash.sizePct + "% crash in year " + v.crash.year : ", no crash"));
    setText("sim-real", v.inflationAdjusted);
    setText("sim-real-detail", "The ending balance in today's money, after " + v.inflationPct + "% inflation a year. Not a balance you would see.");

    el("sim-crash-card").hidden = !v.crash;
    el("sim-legend-nocrash").hidden = !v.crash;
    if (v.crash) {
      setText("sim-crash-cost", (v.crash.lower ? "−" : "+") + v.crash.cost);
      setText("sim-crash-detail", (v.crash.lower ? v.crash.costPct + "% less than " : "Compared with ") + v.crash.withoutCrash +
        " for the same plan without the crash. Only the crash differs; every other input is the same.");
    }
    drawChart(v);
  }

  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  // ── Chart (inline SVG; no chart library or external service) ─────────────────
  function svg(name, attrs, parent) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(node);
    return node;
  }

  function niceStep(max, count) {
    var raw = max / count;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  }

  function compact(value, symbol) {
    return symbol + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }

  function drawChart(v) {
    var box = el("sim-chart");
    box.textContent = "";
    var W = 360, H = 220, L = 46, R = 18, T = 10, B = 26;
    var data = v.chart;
    var years = Math.max(data.years, data.points[data.points.length - 1].year, 0.0001);
    var step = niceStep(data.max, 4);
    var top = Math.ceil(data.max / step) * step;
    var x = function (yr) { return L + (yr / years) * (W - L - R); };
    var y = function (val) { return T + (1 - val / top) * (H - T - B); };

    var root = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", class: "chart-svg" });
    var title = svg("title", {}, root);
    title.textContent = "Money contributed rises to " + v.contributed + "; projected balance ends at " + v.ending +
      (v.crash ? "; without the crash it would end at " + v.crash.withoutCrash : "") + ".";

    for (var t = 0; t <= top + step / 2; t += step) {
      svg("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), class: "grid" }, root);
      var label = svg("text", { x: L - 6, y: y(t) + 4, class: "axis", "text-anchor": "end" }, root);
      label.textContent = compact(t, v.symbol);
    }
    var yearStep = years <= 5 ? 1 : years <= 12 ? 2 : years <= 25 ? 5 : 10;
    for (var yr = 0; yr <= years + 1e-9; yr += yearStep) {
      // Right-align only a label at the chart's right edge, so it is not cut off.
      var atEdge = yr > 0 && x(yr) > W - R - 16;
      var tick = svg("text", { x: atEdge ? W - 2 : x(yr), y: H - 8, class: "axis", "text-anchor": atEdge ? "end" : "middle" }, root);
      tick.textContent = yr === 0 ? "0" : "Yr " + yr;
    }

    function line(key, cls) {
      var pts = data.points.map(function (p) { return x(p.year).toFixed(1) + "," + y(p[key]).toFixed(1); }).join(" ");
      svg("polyline", { points: pts, class: "series " + cls, fill: "none" }, root);
    }
    if (v.crash && data.crashYear !== null) {
      // The period the simulation applied the crash in, which the chart always plots.
      var cx = x(data.crashYear);
      svg("line", { x1: cx, x2: cx, y1: T, y2: H - B, class: "crash-mark" }, root);
      var ct = svg("text", { x: cx + 4, y: T + 10, class: "axis crash-label" }, root);
      ct.textContent = "−" + v.crash.sizePct + "%";
    }
    if (v.crash) line("noCrash", "series-nocrash");
    line("contributed", "series-contributed");
    line("balance", "series-balance");
    box.appendChild(root);
  }

  form.addEventListener("input", function () { markPreset(null); render(); });
  form.addEventListener("change", function () { markPreset(null); render(); });
  form.addEventListener("submit", function (event) { event.preventDefault(); render(); });

  // Start from the bot's Base preset (/base).
  applyPreset("base");
})();
