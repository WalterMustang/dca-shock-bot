// Compare tab. All numbers, the card and the CSV come from DcaCompare (src/compare/, bundled
// into demo-core.js) run on compare-data.js (from data/replay/monthly/). This file reads the
// form, writes text and draws the chart as SVG. Nothing is stored or sent.
(function () {
  "use strict";

  var Compare = window.DcaCompare;
  var data = window.DcaCompareData;
  var SVG = "http://www.w3.org/2000/svg";
  var SHOCK = ["years", "crashYear", "drop", "growth"];
  var RANGE = ["from", "to"];
  var form = document.getElementById("cmp-form");
  // The custom dates as chosen or linked. A picker can show a later start than this: with an asset
  // that has no prices yet at `from`, the comparison starts later and a badge says so.
  var range = {};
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
    RANGE.forEach(function (field) { values[field] = range[field]; });
    SHOCK.forEach(function (field) { values[field] = el("cmp-" + field).value; });
    return values;
  }

  function fillForm(values) {
    windowInputs.forEach(function (i) { i.checked = i.value === values.window; });
    assetInputs.forEach(function (i) { i.checked = values.assets.indexOf(i.value) >= 0; });
    cadenceInputs.forEach(function (i) { i.checked = i.value === values.cadence; });
    el("cmp-amount").value = values.amount;
    RANGE.forEach(function (field) { range[field] = values[field] || Compare.DEFAULT_FORM[field]; });
    SHOCK.forEach(function (field) { if (values[field] !== undefined) el("cmp-" + field).value = values[field]; });
  }

  // Offer only the months every chosen asset has prices for, grouped by year.
  function fillMonths(assets) {
    var months = Compare.monthOptions(data, assets);
    var first = months[0], end = months[months.length - 1];
    RANGE.forEach(function (field) {
      var select = el("cmp-" + field);
      if (select.options.length !== months.length || select.options[0].value !== first.value) {
        select.replaceChildren();
        months.forEach(function (m, i) {
          if (i === 0 || months[i - 1].year !== m.year) make("optgroup", "", "", select).label = m.year;
          make("option", "", m.label, select.lastChild).value = m.value;
        });
      }
      select.value = range[field] < first.value ? first.value : range[field] > end.value ? end.value : range[field];
    });
    setText("cmp-range-hint", "Every asset you picked has prices from " + first.label + " to " + end.label + ".");
  }

  // ── Results ────────────────────────────────────────────────────────────────
  function render() {
    var values = readForm();
    var custom = values.window === "custom";
    el("cmp-shock").hidden = !custom;
    el("cmp-range").hidden = values.window !== "range";
    fillMonths(values.assets);
    var r = Compare.compareDemoView(data, values);
    ["assets", "amount"].concat(RANGE, SHOCK).forEach(function (field) {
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
    setText("cmp-table-caption", "Ranked by DCA final value. Every asset got the same " + v.invested + ".");
    setText("cmp-lump-note", v.lumpSumNote + " It needs all the money on day one. DCA vs lump sum: how much more or less the regular buys ended with.");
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
      ["DCA final value", function (r) { return [r.finalValue, r.roi]; }],
      ["Multiple", function (r) { return [r.multiple]; }],
      ["Lump sum final value", function (r) { return [r.lumpSumShort, r.lumpSumRoi]; }],
      ["DCA vs lump sum", function (r) { return [r.vsLumpSumPct, r.vsLumpSumShort]; }],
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
      : "Every asset uses the same rule: the average of its daily prices in each month, because the S&P 500 data is published that way. Weekly means one buy for every Monday in the month, at that month's average. The lump sum buys at the first month's average. Real purchases happen at other prices.");
    sourceList(el("cmp-sources"), v.sources);
  }

  function sourceList(dl, sources) {
    dl.replaceChildren();
    sources.forEach(function (s) {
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

  // Each series' name after a piece of its line, right of where the lines end at x. Names are spread
  // apart, so the selection dot beside one can belong to another.
  function endLabels(root, series, x, ys) {
    series.forEach(function (s, i) {
      svg("line", { x1: x + 7, x2: x + 19, y1: ys[i], y2: ys[i], class: "series cmp-line line-" + s.id }, root);
      svg("text", { x: x + 22, y: ys[i] + 4, class: "axis end-label" }, root, s.label);
    });
  }

  var cursor = null; // { index, show(index) } for the chart on screen

  function drawChart(v) {
    var c = v.chart;
    var box = el("cmp-chart");
    box.replaceChildren();
    // "+8000%" needs more room than "+800%".
    var wide = c.yTicks.some(function (t) { return t.label.length > 5; });
    var W = 360, H = 240, L = wide ? 58 : 48, R = 72, T = 10, B = 26;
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
    endLabels(root, c.series, W - R, ends);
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

  function edited(event) {
    RANGE.forEach(function (field) { if (event.target === el("cmp-" + field)) range[field] = event.target.value; });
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
  // The Start dates mode below builds its page with the same helpers.
  window.DcaCompareUi = { make: make, choice: choice, svg: svg, link: link, sourceList: sourceList, endLabels: endLabels };
})();

// Contribution plans, the Compare tab's other mode: the same plan with two regular contributions.
// All numbers come from DcaSimulator.plansDemoView (src/sim/demo.js), which runs the Simulator's
// calculation once per plan. Nothing is stored, sent or put in the address.
(function () {
  "use strict";

  var Sim = window.DcaSimulator;
  var CURRENCIES = window.DcaCoach.CURRENCIES;
  var FIELDS = ["amountA", "amountB", "years", "returnPct", "feePct", "crashSize", "crashYear"];
  var SHARED = ["years", "returnPct", "feePct", "crashSize", "crashYear"];
  var form = document.getElementById("plan-form");
  var currency = document.getElementById("plan-currency");
  var crashToggle = document.getElementById("plan-crash");
  var cadenceInputs = Array.prototype.slice.call(form.querySelectorAll('input[name="plan-cadence"]'));
  var modes = Array.prototype.slice.call(document.querySelectorAll('input[name="cmp-mode"]'));

  function el(id) { return document.getElementById(id); }
  function setText(id, text) { el(id).textContent = text; }

  // ── Mode ───────────────────────────────────────────────────────────────────
  function showMode(mode) {
    modes.forEach(function (i) { i.checked = i.value === mode; });
    el("cmp-mode-assets").hidden = mode !== "assets";
    el("cmp-mode-plans").hidden = mode !== "plans";
    el("cmp-mode-starts").hidden = mode !== "starts";
  }
  modes.forEach(function (input) {
    input.addEventListener("change", function () {
      showMode(input.value);
      // The address must not describe a comparison that is no longer on screen.
      if (input.value !== "assets" && /^#compare=/.test(location.hash)) {
        try { history.replaceState(null, "", "#compare"); } catch (e) { /* file:// in some browsers */ }
      }
    });
  });
  // A comparison link opened, or reached with Back or Forward, is an asset comparison.
  window.addEventListener("hashchange", function () {
    if (/^#compare=/.test(location.hash)) showMode("assets");
  });

  // ── Form ───────────────────────────────────────────────────────────────────
  Object.keys(CURRENCIES).forEach(function (code) {
    var option = document.createElement("option");
    option.value = code;
    option.textContent = CURRENCIES[code].code;
    currency.appendChild(option);
  });

  function read() {
    var values = {
      cadence: cadenceInputs.filter(function (i) { return i.checked; })[0].value,
      crash: crashToggle.checked,
      currency: currency.value
    };
    FIELDS.forEach(function (field) { values[field] = el("plan-" + field).value; });
    return values;
  }

  // Set both plans' settings; a field that is left out keeps its value.
  function fill(values) {
    FIELDS.forEach(function (field) { if (values[field] !== undefined) el("plan-" + field).value = values[field]; });
    cadenceInputs.forEach(function (i) { i.checked = i.value === values.cadence; });
    crashToggle.checked = values.crash;
    currency.value = values.currency;
  }

  // ── Results ────────────────────────────────────────────────────────────────
  function render() {
    var values = read();
    el("plan-crash-fields").hidden = !values.crash;
    var per = values.cadence === "monthly" ? "per month" : "per week";
    setText("plan-amountA-unit", per);
    setText("plan-amountB-unit", per);

    var r = Sim.plansDemoView(values);
    FIELDS.forEach(function (field) {
      var error = r.ok ? "" : (r.errors[field] || "");
      setText("plan-" + field + "-error", error);
      setText("plan-" + field + "-note", r.notes[field] || "");
      el("plan-" + field).setAttribute("aria-invalid", error ? "true" : "false");
    });
    el("plan-output").hidden = !r.ok;
    el("plan-invalid").hidden = r.ok;
    if (!r.ok) return;

    var v = r.view;
    setText("plan-diff-ending", v.diff.ending);
    setText("plan-headline", v.headline);
    setText("plan-contributed-label", v.contributedLabel);
    setText("plan-diff-contributed", v.diff.contributed);
    setText("plan-diff-growth", v.diff.growth);
    setText("plan-head-a", v.amountA + " a " + v.cadence);
    setText("plan-head-b", v.amountB + " a " + v.cadence);
    ["a", "b"].forEach(function (plan) {
      ["contributed", "growth", "ending"].forEach(function (key) { setText("plan-" + plan + "-" + key, v[plan][key]); });
    });
    setText("plan-assumptions", v.assumptions);
    renderYears(v.years);
  }

  function renderYears(years) {
    el("plan-years-table").hidden = years.length === 0;
    el("plan-years-empty").hidden = years.length > 0;
    var rows = document.createDocumentFragment();
    years.forEach(function (year) {
      var row = rows.appendChild(document.createElement("tr"));
      var heading = row.appendChild(document.createElement("th"));
      heading.scope = "row";
      heading.textContent = year.year + (year.partial ? " (partial)" : "");
      [year.a, year.b, year.difference].forEach(function (amount) {
        row.appendChild(document.createElement("td")).textContent = amount;
      });
    });
    el("plan-years-rows").replaceChildren(rows);
  }

  // "Duplicate the chosen plan": both plans become the Simulator's, so only B needs changing.
  el("plan-copy").addEventListener("click", function () {
    var values = {
      cadence: document.querySelector('#sim-form input[name="cadence"]:checked').value,
      crash: el("sim-crash").checked,
      currency: el("sim-currency").value,
      amountA: el("sim-amount").value,
      amountB: el("sim-amount").value
    };
    SHARED.forEach(function (field) { values[field] = el("sim-" + field).value; });
    fill(values);
    render();
    // The Simulator's fields may hold a value that cannot be read; then there is no result yet.
    setText("plan-copy-note", "Copied your Simulator plan into both. " +
      (el("plan-output").hidden ? "Fix the highlighted value to compare." : "Now change plan B's contribution.") +
      (el("sim-schedule").checked ? " Your contribution schedule is not copied." : ""));
  });

  function edited() {
    setText("plan-copy-note", "");
    render();
  }
  // "input" also covers radios, checkboxes and the currency list.
  form.addEventListener("input", edited);
  form.addEventListener("submit", function (event) { event.preventDefault(); });

  // The example to start from: the bot's Base preset (/base), against 150 instead of 100.
  var start = Sim.presetForm("base");
  start.amountA = start.amount;
  start.amountB = "150";
  start.currency = window.DcaCoach.DEFAULTS.currency;
  showMode("assets");
  fill(start);
  render();
})();

// Start dates, the Compare tab's third mode: the same monthly plan started in every month the
// prices allow. All numbers come from DcaCompare.startsDemoView (src/compare/demo.js). Nothing is
// stored or sent. A window opens through an ordinary comparison link, so the asset comparison
// shows it with its own calculation.
(function () {
  "use strict";

  var Compare = window.DcaCompare;
  var data = window.DcaCompareData;
  var Ui = window.DcaCompareUi;
  var make = Ui.make;
  var svg = Ui.svg;
  var form = document.getElementById("starts-form");
  var back = document.getElementById("cmp-back-starts");
  var mode = document.querySelector('input[name="cmp-mode"][value="starts"]');
  var view = null;
  // The window the chart points at, by its start month, kept while the plan is edited.
  var selected = "";
  // Set while a window opened from here is on screen, so Back returns to this mode.
  var openedAt = null;
  // The link that opened it, which gets the focus back.
  var openedFrom = null;

  function el(id) { return document.getElementById(id); }
  function setText(id, text) { el(id).textContent = text; }
  function key(id, parent) { make("span", "key key-" + id, "", parent).setAttribute("aria-hidden", "true"); }

  // ── Form ───────────────────────────────────────────────────────────────────
  var assetInputs = Compare.ASSET_IDS.map(function (id) {
    var input = Ui.choice("checkbox", "starts-asset", id, data[id].label, "", el("starts-assets"));
    input.autocomplete = "off";
    input.checked = Compare.STARTS_DEFAULT_FORM.assets.indexOf(id) >= 0;
    input.parentNode.querySelector(".choice-box").classList.add("asset-" + id);
    return input;
  });
  var durations = Compare.STARTS_DURATIONS.map(function (months) {
    var button = make("button", "preset", months + " mo", el("starts-durations"));
    button.type = "button";
    button.setAttribute("aria-label", "Hold for " + months + " months");
    button.addEventListener("click", function () {
      el("starts-months").value = String(months);
      render();
    });
    return button;
  });
  el("starts-amount").value = Compare.STARTS_DEFAULT_FORM.amount;
  el("starts-months").value = Compare.STARTS_DEFAULT_FORM.months;

  // ── Results ────────────────────────────────────────────────────────────────
  function render() {
    var months = el("starts-months").value;
    durations.forEach(function (button, i) {
      button.setAttribute("aria-pressed", months.trim() === String(Compare.STARTS_DURATIONS[i]) ? "true" : "false");
    });
    var r = Compare.startsDemoView(data, {
      assets: assetInputs.filter(function (i) { return i.checked; }).map(function (i) { return i.value; }),
      amount: el("starts-amount").value,
      months: months
    });
    ["assets", "amount", "months"].forEach(function (field) {
      var error = r.ok ? "" : (r.errors[field] || "");
      setText("starts-" + field + "-error", error);
      if (field !== "assets") el("starts-" + field).setAttribute("aria-invalid", error ? "true" : "false");
    });
    el("starts-output").hidden = !r.ok;
    el("starts-invalid").hidden = r.ok;
    view = r.ok ? r.view : null;
    if (!view) { setText("starts-credit", ""); return; }

    setText("starts-count", view.count);
    setText("starts-title", view.title);
    setText("starts-plan", view.plan + ".");
    setText("starts-coverage", view.coverage);
    var omitted = el("starts-omitted");
    omitted.replaceChildren();
    view.omitted.forEach(function (text) { make("p", "cmp-notice", text, omitted); });
    renderRows(view);
    drawChart(view);
    renderBands(view);
    var notes = el("starts-notes");
    notes.replaceChildren();
    view.notes.forEach(function (text) { make("li", "", text, notes); });
    Ui.sourceList(el("starts-sources"), view.sources);
    setText("starts-credit", "Prices: " + view.credit + ". Monthly averages.");
  }

  /** "Compare needs two assets…", for the links of a one-asset sweep. */
  function companionNote(companion, chosen) {
    return companion ? "Compare needs two assets, so it shows " + companion + " next to " + chosen + ". " + chosen + "'s figures are the same there." : "";
  }

  function renderRows(v) {
    var box = el("starts-rows");
    box.replaceChildren();
    v.rows.forEach(function (row) {
      var card = make("article", "card starts-card", "", box);
      var heading = make("h3", "share-title", "", card);
      key(row.id, heading);
      make("span", "", row.label, heading);
      make("p", "", row.range, card);
      var list = make("dl", "starts-stats", "", card);
      [["Best", row.best], ["Median", row.median], ["Worst", row.worst]].forEach(function (line) {
        var result = line[1];
        var group = make("div", "", "", list);
        make("dt", "", line[0], group);
        var dd = make("dd", "", "", group);
        make("strong", "", result.multiple, dd);
        make("span", "", " " + result.value, dd);
        if (result.href) Ui.link(result.label + " ›", result.href, dd);
        else if (result.label) make("span", "cell-detail", result.label, dd);
        if (result.note || result.more) make("span", "cell-detail", result.note || result.more, dd);
      });
      make("p", "hint", row.below, card);
      var note = companionNote(row.best.companion || row.worst.companion, row.label);
      if (note) make("p", "hint", note, card);
    });
  }

  function renderBands(v) {
    setText("starts-band-caption", v.bandCaption);
    var head = el("starts-band-head");
    head.replaceChildren();
    var top = make("tr", "", "", head);
    make("td", "", "", top);
    v.rows.forEach(function (row) {
      var th = make("th", "", "", top);
      th.scope = "col";
      key(row.id, th);
      make("span", "", row.label, th);
    });
    var body = el("starts-band-body");
    body.replaceChildren();
    v.bands.forEach(function (band) {
      var tr = make("tr", "", "", body);
      make("th", "", band.label, tr).scope = "row";
      band.cells.forEach(function (cell) {
        var td = make("td", "", String(cell.count), tr);
        var bar = svg("svg", { class: "band-bar", "aria-hidden": "true" }, td);
        svg("rect", { x: 0, y: 0, width: "100%", height: "100%", class: "band-track" }, bar);
        svg("rect", { x: 0, y: 0, width: cell.share * 100 + "%", height: "100%", class: "dot-" + cell.id }, bar);
      });
    });
  }

  // ── Chart: each window's result at its start month ─────────────────────────
  var show = null;

  function drawChart(v) {
    var c = v.chart;
    setText("starts-chart-caption", c.caption);
    var box = el("starts-chart");
    box.replaceChildren();
    var W = 360, H = 240, L = 44, R = 72, T = 10, B = 26;
    var scale = c.log ? Math.log2 : function (value) { return value; };
    var x = function (i) { return c.count === 1 ? (L + W - R) / 2 : L + (i / (c.count - 1)) * (W - L - R); };
    var y = function (value) { return T + (1 - (scale(value) - scale(c.min)) / (scale(c.max) - scale(c.min))) * (H - T - B); };
    var root = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", class: "chart-svg" });
    svg("title", {}, root, v.title + ": " + c.caption + ". " + v.rows.map(function (r) {
      return r.label + " from " + r.worst.multiple + " to " + r.best.multiple;
    }).join("; ") + ".");
    c.yTicks.forEach(function (t) {
      svg("line", { x1: L, x2: W - R, y1: y(t.value), y2: y(t.value), class: t.value === 1 ? "grid zero" : "grid" }, root);
      svg("text", { x: L - 6, y: y(t.value) + 4, class: "axis", "text-anchor": "end" }, root, t.label);
    });
    // The money put in, also when no tick falls on it.
    if (!c.yTicks.some(function (t) { return t.value === 1; })) {
      svg("line", { x1: L, x2: W - R, y1: y(1), y2: y(1), class: "grid zero" }, root);
    }
    c.xTicks.forEach(function (t) {
      svg("text", { x: x(t.index), y: H - 8, class: "axis", "text-anchor": t.index === 0 && c.count > 1 ? "start" : "middle" }, root, t.label);
    });
    c.series.forEach(function (s) {
      if (c.count === 1) svg("circle", { cx: x(0), cy: y(s.values[0]), r: 3.5, class: "dot dot-" + s.id }, root);
      else svg("polyline", { points: s.values.map(function (value, i) { return x(i).toFixed(1) + "," + y(value).toFixed(1); }).join(" "), class: "series cmp-line line-" + s.id, fill: "none" }, root);
    });
    var ends = Compare.spreadLabels(c.series.map(function (s) { return y(s.values[s.values.length - 1]); }), 13, T + 4, H - B - 2);
    Ui.endLabels(root, c.series, x(c.count - 1), ends);
    var hair = svg("line", { x1: 0, x2: 0, y1: T, y2: H - B, class: "crosshair" }, root);
    var dots = c.series.map(function (s) { return svg("circle", { r: 3.5, class: "dot dot-" + s.id }, root); });
    box.appendChild(root);

    var select = el("starts-window");
    select.replaceChildren();
    v.windows.forEach(function (w) { make("option", "", w.label, select).value = w.from; });

    show = function (i) {
      i = Math.max(0, Math.min(c.count - 1, i));
      var w = v.windows[i];
      selected = w.from;
      select.value = w.from;
      hair.setAttribute("x1", x(i));
      hair.setAttribute("x2", x(i));
      dots.forEach(function (d, k) { d.setAttribute("cx", x(i)); d.setAttribute("cy", y(c.series[k].values[i])); });
      var out = el("starts-readout");
      out.replaceChildren();
      make("p", "", w.label, out);
      var ul = make("ul", "", "", out);
      w.values.forEach(function (value) {
        var li = make("li", "", "", ul);
        key(value.id, li);
        make("strong", "", value.multiple, li);
        make("span", "muted", value.label + " " + value.value, li);
      });
      var open = el("starts-open");
      open.hidden = !w.href;
      if (w.href) open.setAttribute("href", w.href);
      open.textContent = "Open " + w.label + " in Compare";
      setText("starts-open-note", companionNote(w.companion, v.rows[0].label));
    };
    // The same window as before when the new plan still has it, else the newest.
    var index = v.windows.map(function (w) { return w.from; }).indexOf(selected);
    show(index < 0 ? c.count - 1 : index);
    root.addEventListener("pointermove", pick);
    root.addEventListener("pointerdown", pick);
    function pick(event) {
      var rect = root.getBoundingClientRect();
      var px = ((event.clientX - rect.left) / rect.width) * W;
      var i = c.count === 1 ? 0 : Math.max(0, Math.min(c.count - 1, Math.round(((px - L) / (W - L - R)) * (c.count - 1))));
      // Only a new month rewrites the readout, which screen readers announce.
      if (i !== el("starts-window").selectedIndex) show(i);
    }
  }

  el("starts-window").addEventListener("change", function () {
    if (show) show(el("starts-window").selectedIndex);
  });
  el("starts-chart").addEventListener("keydown", function (event) {
    var step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || !show) return;
    event.preventDefault();
    show(el("starts-window").selectedIndex + step);
  });

  // "input" also covers checkboxes.
  form.addEventListener("input", render);
  form.addEventListener("submit", function (event) { event.preventDefault(); });

  // ── Into the asset comparison and back ─────────────────────────────────────
  el("cmp-mode-starts").addEventListener("click", function (event) {
    var link = event.target.closest('a[href^="#compare="]');
    // A new tab or window keeps this page as it is.
    if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      openedAt = window.scrollY;
      openedFrom = link;
    }
  });
  function forget() {
    openedAt = null;
    back.hidden = true;
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[name="cmp-mode"]'), function (input) {
    input.addEventListener("change", forget);
  });
  // Runs after the handlers above, which have filled and shown the comparison by now.
  window.addEventListener("hashchange", function () {
    if (openedAt === null || !/^#compare=/.test(location.hash)) return;
    back.hidden = false;
    el("panel-compare").scrollIntoView();
    back.focus({ preventScroll: true });
  });
  window.addEventListener("popstate", function () {
    // Forward to the window from another tab: the entry behind it is that tab's now, so there is no
    // way back to offer. (tabs.js switches on hashchange, which comes later.)
    if (back.hidden && el("panel-compare").hidden && /^#compare=/.test(location.hash)) openedAt = null;
    // Only the entry the window was opened from: another tab's address is not a way back.
    if (openedAt === null || back.hidden || location.hash !== "#compare") return;
    var y = openedAt;
    mode.checked = true;
    mode.dispatchEvent(new Event("change"));
    // The mode change forgot the window, but Forward can open it again and needs its way back.
    openedAt = y;
    // After the browser's own scroll restoring.
    setTimeout(function () {
      window.scrollTo(0, y);
      // Editing the plan since then replaces the card links, so that one may be gone.
      (openedFrom.isConnected ? openedFrom : mode).focus({ preventScroll: true });
    }, 0);
  });
  back.addEventListener("click", function () { window.history.back(); });

  render();
})();
