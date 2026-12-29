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
  var SCHEDULE_FIELDS = ["pauseFrom", "pauseTo", "changeMonth", "changeAmount", "goal"];
  var PRESET_INFO = { base: "Base", bull: "Bull", pain: "Pain" };
  var form = document.getElementById("sim-form");
  var crashToggle = document.getElementById("sim-crash");
  var scheduleToggle = document.getElementById("sim-schedule");
  var currency = document.getElementById("sim-currency");

  var lastResult = null;
  var lastSchedule = null;
  // The preset the copied link opens: the last one loaded, also after its values were edited.
  var sharedPreset = null;
  // Counts copies and edits, so a slow clipboard answer is ignored once the visitor has moved on.
  var copyTurn = 0;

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
    button.addEventListener("click", function () { applyPreset(key); dropPlanHash(key); });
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
    sharedPreset = key;
    setText("sim-preset-copy", "🔗 Copy " + PRESET_INFO[key] + " preset link");
    setText("sim-preset-modified", "");
    clearLinkResult();
  }

  var consent = el("sim-plan-consent");
  var copyPlan = el("sim-plan-copy");

  function clearLinkResult() {
    consent.checked = false;
    copyPlan.disabled = true;
    el("sim-plan-link").hidden = true;
    el("sim-plan-link").value = "";
    setText("sim-plan-note", "");
    setText("sim-plan-error", "");
    copyTurn++;
    setText("sim-preset-note", "");
    el("sim-preset-link").hidden = true;
  }

  // Drop stale preset and plan links on edits.
  function dropPlanHash(key) {
    if (!/^#(?:preset=|plan(?:=|$))/.test(location.hash) || (key && Sim.presetFromHash(location.hash) === key)) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch { /* file:// in some browsers */ }
  }

  function planEdited() {
    dropPlanHash(null);
    renderCustomPlan();
  }

  function renderCustomPlan() {
    markPreset(null);
    var text = "The link opens the original " + PRESET_INFO[sharedPreset] + " preset, without your changes.";
    // Only once: setting it on every keystroke would make screen readers repeat it.
    if (el("sim-preset-modified").textContent !== text) setText("sim-preset-modified", text);
    clearLinkResult();
    render();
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

  function readPlan() {
    var values = readForm();
    values.schedule = scheduleToggle.checked;
    SCHEDULE_FIELDS.forEach(function (field) { values[field] = input(field).value; });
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

    renderSchedule(result.ok);
    el("sim-output").hidden = !result.ok;
    el("sim-invalid").hidden = result.ok;
    if (!result.ok) {
      lastResult = null;
      planPreview.refresh();
      refreshCsv();
      return;
    }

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
    renderYearBreakdown(v);
    lastResult = result;
    planPreview.refresh();
    refreshCsv();
  }

  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  function renderYearBreakdown(v) {
    var hasRows = v.yearBreakdown.length > 0;
    el("sim-breakdown-table").hidden = !hasRows;
    el("sim-breakdown-empty").hidden = hasRows;
    setText("sim-breakdown-caption", v.crash
      ? "Projected balance with crash (solid chart line), nominal"
      : "Projected balance, nominal");

    var rows = document.createDocumentFragment();
    v.yearBreakdown.forEach(function (year) {
      var row = rows.appendChild(document.createElement("tr"));
      var heading = row.appendChild(document.createElement("th"));
      heading.scope = "row";
      heading.textContent = year.year + (year.partial ? " (partial)" : "");
      [year.contributed, year.gains, year.ending].forEach(function (amount) {
        row.appendChild(document.createElement("td")).textContent = amount;
      });
    });
    el("sim-breakdown-rows").replaceChildren(rows);
  }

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
    // "CHF " needs a wider left margin than "$" or "€", or the axis labels are cut off.
    var W = 360, H = 220, L = v.symbol.length > 1 ? 64 : 46, R = 18, T = 10, B = 26;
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

  // ── Contribution schedule (compared with the flat plan above the flat results) ──
  function renderSchedule(flatOk) {
    var on = scheduleToggle.checked;
    el("sim-schedule-fields").hidden = !on;
    setText("sim-changeAmount-unit", cadence() === "monthly" ? "per month" : "per week");
    var result = on && flatOk ? Sim.scheduleDemoView(readPlan()) : null;

    SCHEDULE_FIELDS.forEach(function (field) {
      var error = result && !result.ok ? (result.errors[field] || "") : "";
      setText("sim-" + field + "-error", error);
      setText("sim-" + field + "-note", (result && result.notes[field]) || "");
      input(field).setAttribute("aria-invalid", error ? "true" : "false");
    });
    el("sim-schedule-results").hidden = !result;
    lastSchedule = result && result.ok ? result : null;
    if (result) {
      el("sim-schedule-output").hidden = !result.ok;
      el("sim-schedule-invalid").hidden = result.ok;
      setText("sim-schedule-invalid", result.ok ? "" : (result.errors.plan || "Fix the highlighted schedule value to see the comparison."));
    }
    if (lastSchedule) showSchedule(lastSchedule.view);
    schedulePreview.refresh();
  }

  function showSchedule(v) {
    setText("sim-schedule-diff", v.diff.ending);
    setText("sim-schedule-headline", v.headline);
    ["contributed", "growth", "ending"].forEach(function (key) {
      setText("sim-flat-" + key, v.flat[key]);
      setText("sim-sched-" + key, v.schedule[key]);
      setText("sim-diff-" + key, v.diff[key]);
    });
    el("sim-goal-row").hidden = !v.goal;
    if (v.goal) {
      setText("sim-goal-target", v.goal.target);
      setText("sim-flat-goal", v.goal.flat);
      setText("sim-sched-goal", v.goal.schedule);
      setText("sim-diff-goal", v.goal.difference);
    }

    el("sim-schedule-timing").replaceChildren.apply(el("sim-schedule-timing"), v.timing.map(function (line) {
      var item = document.createElement("li");
      item.textContent = line;
      return item;
    }));

    el("sim-schedule-rows").replaceChildren.apply(el("sim-schedule-rows"), v.years.map(function (year) {
      var row = document.createElement("tr");
      var heading = row.appendChild(document.createElement("th"));
      heading.scope = "row";
      heading.textContent = year.year + (year.partial ? " (partial)" : "");
      year.notes.forEach(function (note) {
        var detail = heading.appendChild(document.createElement("span"));
        detail.className = "cell-detail";
        detail.textContent = note;
      });
      [year.added, year.ending, year.flat].forEach(function (amount) {
        row.appendChild(document.createElement("td")).textContent = amount;
      });
      return row;
    }));
  }

  // ── Download image (built in the browser from the plan on screen; nothing is uploaded) ──
  var PRIVATE_TEXT = "Private by default: the chart is indexed so the money put in by the end is 100. " +
    "No contribution, balance or currency amount appears in the image, in its text or in its file.";
  var AMOUNTS_TEXT = "Monetary amounts are on: the contribution, the money put in and the balances (totals rounded to whole currency units) are readable by anyone you send this image to.";
  // A flat plan that puts in nothing is indexed on the schedule instead, and the page says which.
  function schedulePrivateText(image) {
    return "Private by default: the chart is indexed so the money " + image.indexedOn + " puts in by the end is 100. " +
      "No contribution, goal, balance or currency amount appears in the image, in its text or in its file. The months of your schedule and the shape of the change do.";
  }
  var SCHEDULE_AMOUNTS_TEXT = "Monetary amounts are on: the contributions, any goal and the balances (totals rounded to whole currency units) are readable by anyone you send this image to.";

  /**
   * A "Download image" button with its preview, on the elements named `prefix`, `prefix`-open and
   * so on. `build(amounts)` returns the image for what is on screen, or null when there is none.
   * `privateText` is the privacy note with amounts off, as text or a function of the image.
   */
  function imagePreview(prefix, build, privateText, amountsText) {
    var shareCard = el(prefix);
    var shareOpen = el(prefix + "-open");
    var shareAmounts = el(prefix + "-amounts");
    var shareImage = null;
    var shareUrl = null;

    function dropShareUrl() {
      if (shareUrl) URL.revokeObjectURL(shareUrl);
      shareUrl = null;
    }

    function closeShare(focusButton) {
      shareCard.hidden = true;
      shareOpen.setAttribute("aria-expanded", "false");
      el(prefix + "-preview").removeAttribute("src");
      dropShareUrl();
      shareImage = null;
      if (focusButton) shareOpen.focus();
    }

    // Rebuild the preview from the current plan, so it always matches what is on screen.
    function refresh() {
      var image = build(shareAmounts.checked);
      shareOpen.disabled = !image || !image.ok;
      setText(prefix + "-hint", image && !image.ok ? image.error : "");
      if (!image || !image.ok) {
        if (!shareCard.hidden) closeShare(false);
        return;
      }
      if (shareCard.hidden) return;
      shareImage = image;
      dropShareUrl();
      shareUrl = window.DcaExport.svgUrl(image.svg);
      el(prefix + "-preview").src = shareUrl;
      setText(prefix + "-privacy", image.amounts ? amountsText : typeof privateText === "function" ? privateText(image) : privateText);
      setText(prefix + "-note", "");
    }

    shareOpen.addEventListener("click", function () {
      if (!shareCard.hidden) { closeShare(true); return; }
      shareAmounts.checked = false; // every preview starts private
      shareCard.hidden = false;
      shareOpen.setAttribute("aria-expanded", "true");
      refresh();
      el(prefix + "-title").focus();
      if (shareCard.scrollIntoView) shareCard.scrollIntoView({ block: "nearest" });
    });
    shareAmounts.addEventListener("change", refresh);
    el(prefix + "-close").addEventListener("click", function () { closeShare(true); });
    shareCard.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { event.preventDefault(); closeShare(true); }
    });

    el(prefix + "-png").addEventListener("click", function () {
      if (!shareImage || !shareUrl) return;
      var name = shareImage.fileName;
      setText(prefix + "-note", "");
      window.DcaExport.pngFromImage(shareUrl).then(function (blob) {
        window.DcaExport.save(blob, name);
      }, function (error) { setText(prefix + "-note", error.message); });
    });
    el(prefix + "-svg").addEventListener("click", function () {
      if (!shareImage) return;
      window.DcaExport.save(new Blob([shareImage.svg], { type: "image/svg+xml;charset=utf-8" }), shareImage.fileName.replace(/\.png$/, ".svg"));
    });

    return { refresh: refresh };
  }

  var planPreview = imagePreview("sim-share", function (amounts) {
    return lastResult ? Sim.simulatorImage(lastResult, { amounts: amounts }) : null;
  }, PRIVATE_TEXT, AMOUNTS_TEXT);
  var schedulePreview = imagePreview("sim-sched-share", function (amounts) {
    return lastSchedule ? Sim.scheduleImage(lastSchedule, { amounts: amounts }) : null;
  }, schedulePrivateText, SCHEDULE_AMOUNTS_TEXT);
  // ── Download CSV (the full series of the plan on screen; nothing is uploaded) ──
  function refreshCsv() {
    var empty = !lastResult || lastResult.sim.series.length === 0;
    el("sim-csv").disabled = empty;
    if (!lastResult) { setText("sim-csv-hint", ""); return; }
    var code = Coach.CURRENCIES[lastResult.params.currency].code;
    setText("sim-csv-hint", empty
      ? "The plan has no completed contribution periods."
      : "Contains your plan's amounts in " + code + ": one row per " + lastResult.view.cadence + ", with money put in and the nominal ending balance" +
        (lastResult.comparison ? ", plus the balance without the crash" : "") + ". Made in your browser; nothing is uploaded.");
  }

  el("sim-csv").addEventListener("click", function () {
    var file = Sim.simulatorCsv(lastResult);
    if (file.ok) window.DcaExport.save(new Blob([file.csv], { type: "text/csv;charset=utf-8" }), file.fileName);
  });

  // ── Copy preset link (the preset's ID only, never the form) ──
  el("sim-preset-copy").addEventListener("click", function () {
    var key = sharedPreset;
    var link = Sim.presetLink(key, window.location);
    clearLinkResult();
    copyLink("sim-preset", link, "Link to the " + PRESET_INFO[key] + " preset copied.");
  });

  consent.addEventListener("change", function () {
    if (!consent.checked) clearLinkResult();
    else copyPlan.disabled = false;
  });

  copyPlan.addEventListener("click", function () {
    if (!consent.checked) return;
    var link = Sim.planLink(readPlan(), window.location);
    clearLinkResult();
    if (!link) {
      setText("sim-plan-note", "Cannot share this plan. Fix any errors or limited values and check the schedule months. Shorten unusually long entries.");
      return;
    }
    copyLink("sim-plan", link, "Private plan link copied.");
  });

  function copyLink(prefix, link, message) {
    var turn = copyTurn;
    function copied() {
      if (turn === copyTurn) setText(prefix + "-note", message);
    }
    function failed() {
      if (turn !== copyTurn) return;
      var box = el(prefix + "-link");
      box.value = link;
      box.hidden = false;
      box.focus();
      box.select();
      setText(prefix + "-note", "Your browser blocked copying. Copy the link from the box.");
    }
    // navigator.clipboard is missing on pages not served over https or from localhost.
    try {
      navigator.clipboard.writeText(link).then(copied, failed);
    } catch {
      failed();
    }
  }

  form.addEventListener("input", planEdited);
  form.addEventListener("change", planEdited);
  form.addEventListener("submit", function (event) { event.preventDefault(); render(); });

  function loadLink() {
    var key = Sim.presetFromHash(location.hash);
    if (key) return applyPreset(key);
    if (!/^#plan(?:=|$)/.test(location.hash)) return;

    var plan = Sim.planFromHash(location.hash);
    if (!plan) {
      clearLinkResult();
      setText("sim-plan-error", "Invalid or unsupported plan link. No changes applied. Ask for a fresh copy of the full link.");
      return;
    }
    FIELDS.concat(SCHEDULE_FIELDS).forEach(function (field) {
      if (plan[field] !== undefined) input(field).value = plan[field];
    });
    form.querySelector('input[name="cadence"][value="' + plan.cadence + '"]').checked = true;
    currency.value = plan.currency;
    crashToggle.checked = plan.crash;
    scheduleToggle.checked = plan.schedule;
    // A preview may already be open when navigating within the same tab.
    el("sim-share-amounts").checked = false;
    el("sim-sched-share-amounts").checked = false;
    renderCustomPlan();
  }

  window.addEventListener("hashchange", loadLink);
  applyPreset("base");
  loadLink();
})();
