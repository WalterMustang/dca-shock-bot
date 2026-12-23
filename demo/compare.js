// Compare tab. All numbers, the card and the CSV come from DcaCompare (src/compare/, bundled
// into demo-core.js) run on compare-data.js (from data/replay/monthly/). This file reads the
// form, writes text and draws the chart as SVG. Nothing is stored or sent.
(function () {
  "use strict";

  var Compare = window.DcaCompare;
  var data = window.DcaCompareData;
  var SVG = "http://www.w3.org/2000/svg";
  var SHOCK = ["years", "crashYear", "drop", "growth"];
  var form = document.getElementById("cmp-form");
  var last = null;
  var cardUrl = null;
  // Counts copies and edits, so a slow clipboard answer is ignored once the visitor has moved on.
  var copyTurn = 0;

  function el(id) { return document.getElementById(id); }
  function setText(id, text) { el(id).textContent = text; }
  function make(name, className, text, parent) {
    var node = document.createElement(name);
    if (className) node.className = className;
    if (text) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }

  // ── Form ───────────────────────────────────────────────────────────────────
  function choice(type, name, value, title, detail, parent) {
    var label = make("label", "choice", "", parent);
    var input = make("input", "", "", label);
    input.type = type;
    input.name = name;
    input.value = value;
    var box = make("span", "choice-box", "", label);
    make("strong", "", title, box);
    if (detail) make("span", "choice-detail", detail, box);
    return input;
  }
  var windowInputs = Compare.windowOptions().map(function (w) {
    return choice("radio", "cmp-window", w.id, w.name, w.range, el("cmp-windows"));
  });
  var assetInputs = Compare.ASSET_IDS.map(function (id) {
    var input = choice("checkbox", "cmp-asset", id, data[id].label, "", el("cmp-assets"));
    input.parentNode.querySelector(".choice-box").classList.add("asset-" + id);
    return input;
  });
  var cadenceInputs = Array.prototype.slice.call(form.querySelectorAll('input[name="cmp-cadence"]'));

  function checkedValue(inputs) {
    var on = inputs.filter(function (i) { return i.checked; })[0];
    return on ? on.value : "";
  }

  function readForm() {
    var values = {
      window: checkedValue(windowInputs),
      assets: assetInputs.filter(function (i) { return i.checked; }).map(function (i) { return i.value; }),
      amount: el("cmp-amount").value,
      cadence: checkedValue(cadenceInputs)
    };
    SHOCK.forEach(function (field) { values[field] = el("cmp-" + field).value; });
    return values;
  }

  function fillForm(values) {
    windowInputs.forEach(function (i) { i.checked = i.value === values.window; });
    assetInputs.forEach(function (i) { i.checked = values.assets.indexOf(i.value) >= 0; });
    cadenceInputs.forEach(function (i) { i.checked = i.value === values.cadence; });
    el("cmp-amount").value = values.amount;
    SHOCK.forEach(function (field) { if (values[field] !== undefined) el("cmp-" + field).value = values[field]; });
  }

  // ── Results ────────────────────────────────────────────────────────────────
  function render() {
    var values = readForm();
    var custom = values.window === "custom";
    el("cmp-shock").hidden = !custom;
    var r = Compare.compareDemoView(data, values);
    ["assets", "amount"].concat(SHOCK).forEach(function (field) {
      var error = r.ok ? "" : (r.errors[field] || "");
      setText("cmp-" + field + "-error", error);
      if (field !== "assets") el("cmp-" + field).setAttribute("aria-invalid", error ? "true" : "false");
    });
    el("cmp-output").hidden = !r.ok;
    el("cmp-invalid").hidden = r.ok;
    setText("cmp-kind-title", custom ? "Illustrative results" : "Historical results");
    last = r.ok ? r : null;
    if (!r.ok) { setText("cmp-drops", ""); return; }

    var v = r.view;
    setText("cmp-drops", custom ? "Each asset falls in proportion to its 2022 fall: " + v.drops + ". They all grow at the same rate and, if the plan runs long enough, recover as far as they did after 2022, which a real crash may not repeat." : "");
    var notices = el("cmp-notices");
    notices.replaceChildren();
    v.notices.forEach(function (n) {
      var p = make("p", "cmp-notice", "", notices);
      make("strong", "cmp-badge", "⏱ " + n.badge, p);
      make("span", "", n.text, p);
    });
    setText("cmp-title", v.title);
    setText("cmp-subtitle", v.windowName + " · " + v.range + ". " + v.plan + ".");
    setText("cmp-chart-caption", v.chart.caption);
    drawChart(v);
    renderTable(v);
    renderSources(v);

    var img = el("cmp-card");
    if (cardUrl) URL.revokeObjectURL(cardUrl);
    cardUrl = window.DcaExport.svgUrl(v.card);
    img.src = cardUrl;
    img.alt = v.title + ", " + v.windowName + ", " + v.range + ". " + v.rows.map(function (row) { return row.rank + ": " + row.label + " " + row.multiple; }).join(", ") + ".";
  }

  function renderTable(v) {
    setText("cmp-table-caption", "Ranked by final value. Every asset got the same " + v.invested + ".");
    var head = el("cmp-head");
    head.replaceChildren();
    var top = make("tr", "", "", head);
    make("td", "", "", top);
    v.rows.forEach(function (row) {
      var th = make("th", "", "", top);
      th.scope = "col";
      make("span", "key key-" + row.id, "", th).setAttribute("aria-hidden", "true");
      make("span", "", row.label, th);
    });
    var body = el("cmp-body");
    body.replaceChildren();
    [
      ["Total invested", function (r) { return [r.invested]; }],
      ["Final value", function (r) { return [r.finalValue, r.roi]; }],
      ["Multiple", function (r) { return [r.multiple]; }],
      ["Max drawdown", function (r) { return [r.maxDrawdown, r.drawdownDates, "cell-dates"]; }],
      ["Underwater", function (r) { return [r.underwaterShort, "months"]; }],
      ["Avg cost", function (r) { return [r.averageCost, r.averageCostUnit]; }]
    ].forEach(function (line) {
      var tr = make("tr", line[0] === "Multiple" ? "strong" : "", "", body);
      make("th", "", line[0], tr).scope = "row";
      v.rows.forEach(function (row) {
        var cells = line[1](row);
        var td = make("td", "", cells[0], tr);
        if (cells[1]) make("span", "cell-detail" + (cells[2] ? " " + cells[2] : ""), cells[1], td);
      });
    });
  }

  function renderSources(v) {
    setText("cmp-method", v.custom
      ? "Illustrative price paths, not data. Every asset grows at the rate you set. At the crash each one falls, then recovers, over the same number of months and as far as it did after its 2021 high, measured on the data below. ETH and SOL were still below their 2021 highs in December 2025, so their recovery stops short of the old high here too."
      : "Every asset uses the same rule: the average of its daily prices in each month, because the S&P 500 data is published that way. Weekly means one buy for every Monday in the month, at that month's average. Real purchases happen at other prices.");
    var dl = el("cmp-sources");
    dl.replaceChildren();
    v.sources.forEach(function (s) {
      make("dt", "", s.assets, dl);
      var dd = make("dd", "", "", dl);
      link(s.name, s.url, dd);
      dd.appendChild(document.createTextNode(" (" + s.attribution + "), "));
      link(s.license, s.licenseUrl, dd);
      dd.appendChild(document.createTextNode(". " + s.changes + " " + s.version + "."));
    });
  }

  function link(text, href, parent) {
    var a = make("a", "", text, parent);
    a.href = href;
    a.rel = "noopener noreferrer";
  }

  // ── Chart (inline SVG) with one readout for every asset at the chosen month ──
  function svg(name, attrs, parent, text) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }

  var cursor = null; // { index, show(index) } for the chart on screen

  function drawChart(v) {
    var c = v.chart;
    var box = el("cmp-chart");
    box.replaceChildren();
    var W = 360, H = 240, L = 48, R = 56, T = 10, B = 26;
    var x = function (i) { return L + (i / Math.max(1, c.count - 1)) * (W - L - R); };
    var y = function (val) { return T + (1 - (val - c.min) / (c.max - c.min)) * (H - T - B); };
    var root = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", class: "chart-svg" });
    svg("title", {}, root, v.title + ", gain or loss on the money put in. " + v.rows.map(function (r) { return r.label + " ends at " + r.roi; }).join("; ") + ".");
    c.yTicks.forEach(function (t) {
      svg("line", { x1: L, x2: W - R, y1: y(t.value), y2: y(t.value), class: t.value === 0 ? "grid zero" : "grid" }, root);
      svg("text", { x: L - 6, y: y(t.value) + 4, class: "axis", "text-anchor": "end" }, root, t.label);
    });
    c.xTicks.forEach(function (t) {
      svg("text", { x: x(t.index), y: H - 8, class: "axis", "text-anchor": t.index === 0 ? "start" : "middle" }, root, t.label);
    });
    c.series.forEach(function (s) {
      svg("polyline", { points: s.values.map(function (val, i) { return x(i).toFixed(1) + "," + y(val).toFixed(1); }).join(" "), class: "series cmp-line line-" + s.id, fill: "none" }, root);
    });
    var ends = Compare.spreadLabels(c.series.map(function (s) { return y(s.values[s.values.length - 1]); }), 13, T + 4, H - B - 2);
    c.series.forEach(function (s, i) {
      svg("text", { x: W - R + 5, y: ends[i] + 4, class: "axis end-label" }, root, s.label);
    });
    var hair = svg("line", { x1: 0, x2: 0, y1: T, y2: H - B, class: "crosshair" }, root);
    var dots = c.series.map(function (s) { return svg("circle", { r: 3.5, class: "dot dot-" + s.id }, root); });
    box.appendChild(root);

    function show(i) {
      i = Math.max(0, Math.min(c.count - 1, i));
      cursor.index = i;
      hair.setAttribute("x1", x(i));
      hair.setAttribute("x2", x(i));
      dots.forEach(function (d, k) { d.setAttribute("cx", x(i)); d.setAttribute("cy", y(c.series[k].values[i])); });
      var out = el("cmp-readout");
      out.replaceChildren();
      make("p", "readout-month", c.months[i], out);
      var ul = make("ul", "", "", out);
      c.series.forEach(function (s) {
        var li = make("li", "", "", ul);
        make("span", "key key-" + s.id, "", li).setAttribute("aria-hidden", "true");
        make("strong", "", s.money[i], li);
        make("span", "muted", s.label, li);
      });
    }
    cursor = { index: c.count - 1, show: show };
    show(c.count - 1);
    root.addEventListener("pointermove", pick);
    root.addEventListener("pointerdown", pick);
    function pick(event) {
      var rect = root.getBoundingClientRect();
      var px = ((event.clientX - rect.left) / rect.width) * W;
      var i = Math.max(0, Math.min(c.count - 1, Math.round(((px - L) / (W - L - R)) * (c.count - 1))));
      if (i !== cursor.index) show(i);
    }
  }

  el("cmp-chart").addEventListener("keydown", function (event) {
    var step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || !cursor) return;
    event.preventDefault();
    cursor.show(cursor.index + step);
  });

  // ── Downloads and link ─────────────────────────────────────────────────────
  el("cmp-png").addEventListener("click", function () {
    if (!last) return;
    var name = last.view.cardFile.replace(/\.svg$/, ".png");
    setText("cmp-note", "");
    window.DcaExport.pngFromImage(cardUrl).then(function (blob) { window.DcaExport.save(blob, name); },
      function (error) { setText("cmp-note", error.message); });
  });
  el("cmp-svg").addEventListener("click", function () {
    if (last) window.DcaExport.save(new Blob([last.view.card], { type: "image/svg+xml;charset=utf-8" }), last.view.cardFile);
  });
  el("cmp-csv").addEventListener("click", function () {
    if (last) window.DcaExport.save(new Blob([last.view.csv], { type: "text/csv;charset=utf-8" }), last.view.csvFile);
  });

  function clearLinkResult() {
    copyTurn++;
    setText("cmp-note", "");
    el("cmp-link-problem").hidden = true;
    el("cmp-link").hidden = true;
  }

  el("cmp-copy").addEventListener("click", function () {
    if (!last) return;
    var url = Compare.compareLink(last.values, window.location);
    clearLinkResult();
    var turn = copyTurn;
    function copied() { if (turn === copyTurn) setText("cmp-note", "Link copied. It opens this exact comparison."); }
    function failed() {
      if (turn !== copyTurn) return;
      var box = el("cmp-link");
      box.value = url;
      box.hidden = false;
      box.focus();
      box.select();
      setText("cmp-note", "Your browser blocked copying. Copy the link from the box.");
    }
    // navigator.clipboard is missing on pages not served over https or from localhost.
    try {
      navigator.clipboard.writeText(url).then(copied, failed);
    } catch (e) {
      failed();
    }
  });

  function edited() {
    clearLinkResult();
    // The address must not describe a comparison that is no longer on screen.
    if (/^#compare=/.test(location.hash)) {
      try { history.replaceState(null, "", "#compare"); } catch (e) { /* file:// in some browsers */ }
    }
    render();
  }

  // "input" also covers radios and checkboxes.
  form.addEventListener("input", edited);
  form.addEventListener("submit", function (event) { event.preventDefault(); });

  function openLink(initial) {
    var shared = Compare.compareFromHash(location.hash, data);
    var damaged = !shared && /^#compare=/.test(location.hash);
    if (!shared && !initial && !damaged) return;
    if (shared || initial) fillForm(shared || Compare.DEFAULT_FORM);
    clearLinkResult();
    render();
    if (damaged) {
      // Above the form: the results below look complete, and are not what was shared.
      setText("cmp-link-problem", "That comparison link is incomplete or out of range, so it was not applied. What you see below is not the shared comparison.");
      el("cmp-link-problem").hidden = false;
    }
  }
  // A comparison link opened, or reached with Back or Forward, while the page is already loaded.
  window.addEventListener("hashchange", function () { openLink(false); });
  fillForm(Compare.DEFAULT_FORM);
  openLink(true);
})();
