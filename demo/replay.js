// Replay tab. The numbers come from DcaReplay.replayExampleView (src/replay/), run on the
// data in replay-data.js (from data/replay/). The chart on the page is the same SVG file
// offered for download. Nothing is stored or sent.
(function () {
  "use strict";

  var Replay = window.DcaReplay;
  var data = window.DcaReplayData;

  function el(id) { return document.getElementById(id); }
  function setText(id, text) { el(id).textContent = text; }

  var example = data && data.examples && data.examples[0];
  var r = example ? Replay.replayExampleView(data, example.id) : { ok: false, error: "No replay example." };
  if (!r.ok) {
    el("replay-output").hidden = true;
    el("replay-error").hidden = false;
    setText("replay-error", "The replay could not run: " + r.error);
    return;
  }

  var v = r.view;
  setText("replay-title", v.title);
  setText("replay-subtitle", v.subtitle);
  var img = el("replay-chart");
  img.src = v.chartFile;
  img.alt = v.title + ". " + v.subtitle + ". Put in " + v.contributed + "; value on " + v.to + " " + v.endingValue + " (" + v.gainPct + ").";
  var svgLink = el("replay-svg");
  svgLink.href = v.chartFile;
  svgLink.setAttribute("download", v.chartFile);

  setText("replay-contributed", v.contributed);
  setText("replay-contributed-detail", v.amount + " every " + v.weekday + ", " + v.buys + " buys from " + v.from + " to " + v.to);
  setText("replay-value-label", "Value on " + v.to);
  setText("replay-value", v.endingValue);
  setText("replay-gain", v.gain + " (" + v.gainPct + ") versus the money put in");
  el("replay-gain").className = "gap " + (v.gain.charAt(0) === "+" ? "ok" : "short");
  setText("replay-units-label", r.dataset.pair.split("/")[0] + " bought");
  setText("replay-units", v.units);
  setText("replay-average", "Average cost " + v.averageCost + " per " + r.dataset.pair.split("/")[0] + "; price on " + v.to + ": " + v.endPrice);
  setText("replay-drawdown", v.drawdown.pct);
  setText("replay-drawdown-detail", v.drawdown.from
    ? "Weekly price, from " + v.drawdown.from + " to " + v.drawdown.to + ". Prices between Mondays may have gone lower."
    : "The price never fell below an earlier weekly high.");

  var facts = [
    ["Asset", r.dataset.pair + " (" + (v.priceType === "price-only" ? "price only" : v.priceType) + ")"],
    ["Weekly buy", v.amount + " every " + v.weekday],
    ["First buy", v.from + " (" + v.fromIso + ")"],
    ["Last buy", v.to + " (" + v.toIso + ")"],
    ["Buys", String(v.buys)],
    ["Price used", v.source.observation],
    ["Ending value", "BTC held × price on " + v.to],
    ["Data source", { text: v.source.name + ", " + v.source.file + " (" + v.source.column + ")", href: v.source.url }],
    ["Data version", "Commit " + v.source.commit],
    ["Data license", { text: v.license.name + ", " + v.license.attribution, href: v.license.url }],
    ["Changes to the data", v.license.changes],
    ["Demo", { text: v.url, href: v.url }]
  ];
  var dl = el("replay-facts");
  facts.forEach(function (f) {
    var dt = document.createElement("dt");
    dt.textContent = f[0];
    var dd = document.createElement("dd");
    if (typeof f[1] === "string") dd.textContent = f[1];
    else {
      var a = document.createElement("a");
      a.href = f[1].href;
      a.rel = "noopener noreferrer";
      a.textContent = f[1].text;
      dd.appendChild(a);
    }
    dl.appendChild(dt);
    dl.appendChild(dd);
  });

  // PNG: draw the same SVG file onto a canvas in the browser. Nothing is uploaded.
  el("replay-png").addEventListener("click", function () {
    var note = el("replay-download-note");
    note.textContent = "";
    var image = new Image();
    image.onload = function () {
      try {
        var scale = 2;
        var canvas = document.createElement("canvas");
        canvas.width = 1200 * scale;
        canvas.height = 675 * scale;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          if (!blob) { note.textContent = "This browser could not make a PNG. Use the SVG download instead."; return; }
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = v.chartFile.replace(/\.svg$/, ".png");
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        }, "image/png");
      } catch (e) {
        // Pages opened from a file:// path cannot export a canvas in some browsers.
        note.textContent = "PNG export needs the page served over http(s). Use the SVG download instead.";
      }
    };
    image.onerror = function () { note.textContent = "The chart could not be loaded. Use the SVG download instead."; };
    image.src = v.chartFile;
  });
})();
