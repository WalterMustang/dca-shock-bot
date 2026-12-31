// Replay tab: the "What if I had DCA'd?" calculator. The numbers come from DcaReplay.whatIfView
// (src/replay/), run on replay-data.js (weekly) and compare-data.js (monthly), both from
// data/replay/. The chart on the page is the same SVG offered for download. Nothing is stored or
// sent; only a copied link carries what was typed.
(function () {
  "use strict";

  var Replay = window.DcaReplay;
  var data = { weekly: window.DcaReplayData, monthly: window.DcaCompareData };
  var form = document.getElementById("replay-form");
  var last = null;
  var chartUrl = null;
  // Counts copies and edits, so a slow clipboard answer is ignored once the visitor has moved on.
  var copyTurn = 0;
  // True while the form is as a link left it: going from there to plain #replay restores the example.
  var fromLink = false;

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
  var assetInputs = Replay.ASSET_IDS.map(function (id) {
    var label = make("label", "choice", "", el("replay-assets"));
    var input = make("input", "", "", label);
    input.type = "radio";
    input.name = "replay-asset";
    input.value = id;
    make("strong", "", data.monthly[id].label, make("span", "choice-box asset-" + id, "", label));
    return input;
  });
  var freqInputs = Array.prototype.slice.call(form.querySelectorAll('input[name="replay-freq"]'));
  Replay.whatIfMonths(data).forEach(function (m) {
    var select = el("replay-from");
    if (!select.lastChild || select.lastChild.label !== m.year) make("optgroup", "", "", select).label = m.year;
    make("option", "", m.label, select.lastChild).value = m.value;
  });

  function checkedValue(inputs) {
    var on = inputs.filter(function (i) { return i.checked; })[0];
    return on ? on.value : "";
  }
  function check(inputs, value) {
    inputs.forEach(function (i) { i.checked = i.value === value; });
  }
  function fillForm(values) {
    check(assetInputs, values.asset);
    check(freqInputs, values.freq);
    el("replay-amount").value = values.amount;
    el("replay-from").value = values.from;
  }

  // ── Result ─────────────────────────────────────────────────────────────────
  function render() {
    // Only BTC has weekly prices: the other assets switch to monthly.
    var asset = checkedValue(assetInputs);
    var weekly = Object.prototype.hasOwnProperty.call(Replay.WEEKLY_DATASETS, asset);
    if (!weekly) check(freqInputs, "monthly");
    freqInputs.forEach(function (i) { i.disabled = i.value === "weekly" && !weekly; });

    var values = { asset: asset, amount: el("replay-amount").value, freq: checkedValue(freqInputs), from: el("replay-from").value };
    var standard = Replay.WHATIF_DEFAULT_FORM;
    el("replay-reset").hidden = Object.keys(standard).every(function (k) { return values[k] === standard[k]; });

    var r = Replay.whatIfView(data, values);
    ["asset", "amount", "freq", "from"].forEach(function (field) {
      setText("replay-" + field + "-error", r.ok ? "" : (r.errors[field] || ""));
    });
    ["amount", "from"].forEach(function (field) {
      el("replay-" + field).setAttribute("aria-invalid", !r.ok && r.errors[field] ? "true" : "false");
    });
    el("replay-output").hidden = !r.ok;
    el("replay-error").hidden = r.ok;
    last = r.ok ? r : null;
    if (r.ok) show(r.view);
  }

  function show(v) {
    setText("replay-title", v.title);
    setText("replay-subtitle", v.subtitle);
    if (chartUrl) URL.revokeObjectURL(chartUrl);
    chartUrl = window.DcaExport.svgUrl(v.chartSvg);
    var at = v.monthly ? "in " : "on ";
    var img = el("replay-chart");
    img.src = chartUrl;
    img.alt = v.title + ". " + v.subtitle + ". Put in " + v.contributed + "; value " + at + v.to + " " + v.endingValue + " (" + v.gainPct + ").";
    var svgLink = el("replay-svg");
    svgLink.href = chartUrl;
    svgLink.setAttribute("download", v.chartFile);

    setText("replay-contributed", v.contributed);
    setText("replay-contributed-detail", v.amount + " " + v.every + ", " + v.buys + " buys from " + v.from + " to " + v.to);
    setText("replay-value-label", "Value " + at + v.to);
    setText("replay-value", v.endingValue);
    setText("replay-gain", v.gain + " (" + v.gainPct + ") versus the money put in");
    el("replay-gain").className = "gap " + (v.gained ? "ok" : "short");
    setText("replay-units-label", v.asset + " bought");
    setText("replay-units", v.units);
    setText("replay-average", "Average cost " + v.averageCost + "; price " + at + v.to + ": " + v.endPrice);
    setText("replay-drawdown", v.drawdown.pct);
    setText("replay-drawdown-detail", v.drawdown.from
      ? (v.monthly ? "Monthly average price, from " : "Weekly price, from ") + v.drawdown.from + " to " + v.drawdown.to + ". Prices " + (v.monthly ? "within a month" : "between Mondays") + " may have gone lower."
      : "The price never fell below an earlier " + (v.monthly ? "monthly average." : "weekly high."));

    var dl = el("replay-facts");
    dl.replaceChildren();
    [
      ["Asset", v.pair + " (" + (v.priceType === "price-only" ? "price only" : v.priceType) + ")"],
      ["Each buy", v.amount + " " + v.every],
      ["First buy", v.monthly ? v.from : v.from + " (" + v.fromIso + ")"],
      ["Last buy", v.monthly ? v.to : v.to + " (" + v.toIso + ")"],
      ["Buys", String(v.buys)],
      ["Price used", v.source.observation],
      ["Ending value", "Units held × price " + at + v.to],
      ["Data source", v.source.text, v.source.url],
      ["Data version", v.source.version],
      ["Data license", v.license.name + ", " + v.license.attribution, v.license.url],
      ["Changes to the data", v.license.changes],
      ["Demo", v.url, v.url]
    ].forEach(function (f) {
      make("dt", "", f[0], dl);
      var dd = make("dd", "", f[2] ? "" : f[1], dl);
      if (!f[2]) return;
      var a = make("a", "", f[1], dd);
      a.href = f[2];
      a.rel = "noopener noreferrer";
    });
  }

  // ── Download and link ──────────────────────────────────────────────────────
  // PNG: draw the same SVG onto a canvas in the browser (demo/export.js). Nothing is uploaded.
  el("replay-png").addEventListener("click", function () {
    if (!last) return;
    var name = last.view.chartFile.replace(/\.svg$/, ".png");
    clearNotes();
    window.DcaExport.pngFromImage(chartUrl).then(function (blob) { window.DcaExport.save(blob, name); },
      function (error) { setText("replay-download-note", error.message); });
  });

  function clearNotes() {
    copyTurn++;
    setText("replay-download-note", "");
    el("replay-link").hidden = true;
  }

  el("replay-copy").addEventListener("click", function () {
    if (!last) return;
    var url = Replay.whatIfLink(last.values, window.location);
    clearNotes();
    var turn = copyTurn;
    function copied() { if (turn === copyTurn) setText("replay-download-note", "Link copied. It opens this exact calculation."); }
    function failed() {
      if (turn !== copyTurn) return;
      var box = el("replay-link");
      box.value = url;
      box.hidden = false;
      box.focus();
      box.select();
      setText("replay-download-note", "Your browser blocked copying. Copy the link from the box.");
    }
    // navigator.clipboard is missing on pages not served over https or from localhost.
    try {
      navigator.clipboard.writeText(url).then(copied, failed);
    } catch (e) {
      failed();
    }
  });

  function edited() {
    fromLink = false;
    clearNotes();
    el("replay-link-problem").hidden = true;
    // The address must not describe a calculation that is no longer on screen.
    if (/^#replay=/.test(location.hash)) {
      try { history.replaceState(null, "", "#replay"); } catch (e) { /* file:// in some browsers */ }
    }
    render();
  }

  // "input" also covers the radios and the select.
  form.addEventListener("input", edited);
  form.addEventListener("submit", function (event) { event.preventDefault(); });
  el("replay-reset").addEventListener("click", function () {
    fillForm(Replay.WHATIF_DEFAULT_FORM);
    edited();
    assetInputs[0].focus(); // the button hides itself
  });

  function openLink(initial) {
    var isLink = /^#replay=/.test(location.hash);
    // Plain #replay is the example, but never drops values the visitor typed.
    if (!isLink && !initial && !(fromLink && location.hash === "#replay")) return;
    fromLink = isLink;
    var shared = Replay.whatIfFromHash(location.hash, data);
    fillForm(shared || Replay.WHATIF_DEFAULT_FORM);
    clearNotes();
    render();
    var problem = el("replay-link-problem");
    problem.hidden = !isLink || Boolean(shared);
    problem.textContent = problem.hidden ? "" : "That link is incomplete or out of range, so it was not applied. Below is the standard example.";
  }
  // A link opened, or reached with Back or Forward, while the page is already loaded.
  window.addEventListener("hashchange", function () { openLink(false); });
  openLink(true);
})();
