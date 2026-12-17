// DCA Coach browser demo. All numbers come from DcaCoach.coachDemoView (src/coach/core.js,
// bundled into coach-core.js by scripts/build-demo.js); this file only reads the form and
// writes text into the page. Nothing is stored or sent.
(function () {
  "use strict";

  var CURRENCY = "chf";
  var FIELDS = ["target", "monthly", "deadline"];
  var form = document.getElementById("coach-form");
  var crashToggle = document.getElementById("crash");

  var chooser = document.getElementById("scenario");
  var presets = window.DcaCoachPresets || [];
  var defaults = window.DcaCoach.COACH;
  var assumptions = {};
  var initialAnswers = {};

  function el(id) { return document.getElementById(id); }

  FIELDS.forEach(function (field) { initialAnswers[field] = el(field).defaultValue; });
  presets.forEach(function (preset, index) {
    var option = document.createElement("option");
    option.value = String(index);
    option.textContent = preset.name;
    chooser.appendChild(option);
  });
  el("scenario-field").hidden = presets.length === 0;

  chooser.addEventListener("change", function () {
    var preset = chooser.value === "" ? null : presets[Number(chooser.value)];
    FIELDS.forEach(function (field) { el(field).value = preset ? preset[field] : initialAnswers[field]; });
    crashToggle.checked = preset ? preset.crash : crashToggle.defaultChecked;
    assumptions = preset ? { baselineReturnPct: preset.baselineReturnPct, crashYear: preset.crashYear } : {};
    setText("crash-assumption", "(−" + Math.abs(defaults.crashPct) + "% at year " + (assumptions.crashYear || defaults.crashYear) + ")");
  });
  function setText(id, text) { el(id).textContent = text; }
  function gapText(s, goal) {
    return s.reached
      ? "✅ " + s.gapAmount + " above your " + goal + " goal"
      : "⚠️ " + s.gapAmount + " short of your " + goal + " goal";
  }

  function render() {
    var answers = {};
    FIELDS.forEach(function (field) { answers[field] = el(field).value; });
    var result = window.DcaCoach.coachDemoView(answers, { crash: crashToggle.checked, currency: CURRENCY, assumptions: assumptions });

    FIELDS.forEach(function (field) {
      var note = el(field + "-note");
      if (note) note.textContent = (result.readAs && result.readAs[field]) || "";
      var message = result.ok ? "" : (result.errors[field] || "");
      setText(field + "-error", message);
      el(field).setAttribute("aria-invalid", message ? "true" : "false");
    });

    el("invalid").hidden = result.ok;
    ["baseline-card", "topup-card"].forEach(function (id) { el(id).hidden = !result.ok; });
    if (!result.ok) {
      el("crash-card").hidden = true;
      return;
    }

    var v = result.view;
    setText("baseline-tag", v.baseline.label + " " + v.baseline.assumption);
    setText("baseline-balance", v.baseline.balance);
    setText("baseline-gap", gapText(v.baseline, v.goal));
    el("baseline-gap").className = "gap " + (v.baseline.reached ? "ok" : "short");
    setText("contributed", "After " + v.duration + " at " + v.monthly + "/month (" + v.contributed + " contributed)");

    if (!v.topUp) {
      setText("topup-amount", "On track");
      setText("topup-detail", "The baseline reaches your goal, so no top-up is needed.");
    } else if (v.topUp.status === "ok") {
      setText("topup-amount", v.topUp.monthly + "/month");
      setText("topup-detail", "+" + v.topUp.extra + " a month reaches " + v.topUp.reaches + " by the same deadline, at the " + v.baselineReturnPct + "%/yr baseline (without the crash).");
    } else {
      setText("topup-amount", "Not reachable");
      setText("topup-detail", "It would need more than the supported maximum of " + v.topUp.max + "/month. Try a smaller goal or a later deadline.");
    }

    var crash = v.crash;
    el("crash-card").hidden = !crash;
    if (crash) {
      setText("crash-tag", crash.assumption);
      if (crash.status === "ok") {
        setText("crash-balance", crash.balance);
        setText("crash-gap", gapText(crash, v.goal));
        el("crash-gap").className = "gap " + (crash.reached ? "ok" : "short");
      } else {
        setText("crash-balance", "Not run");
        setText("crash-gap", crash.note);
        el("crash-gap").className = "gap";
      }
    }
  }

  form.addEventListener("input", render);
  form.addEventListener("change", render);
  form.addEventListener("submit", function (event) { event.preventDefault(); render(); });
  render();
})();
