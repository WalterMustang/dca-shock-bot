// Four tabs: Simulator (the default), Coach, Replay and Compare. The page's own URL opens the
// first tab; #simulator, #coach, #replay and #compare in the address pick a tab and can be shared.
// A shared comparison ("#compare=bear&…", see compare.js) opens Compare, a shared calculation
// ("#replay=whatif&…", see replay.js) opens Replay.
// Anything else opens the first tab, including the Simulator's own #preset=base, #preset=bull
// and #preset=pain (see simulator.js).
(function () {
  "use strict";

  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));

  function tabForHash(hash) {
    var name = String(hash || "").replace(/^#/, "").replace(/^(compare|replay)=.*$/, "$1");
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].getAttribute("data-hash") === name) return tabs[i];
    }
    return tabs[0];
  }

  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
    document.dispatchEvent(new CustomEvent("demo:tab", { detail: tab.getAttribute("data-hash") }));
  }

  function go(tab, focus) {
    var hash = "#" + tab.getAttribute("data-hash");
    // The first tab (Simulator) is the default: keep its URL clean instead of adding a hash.
    var url = tab === tabs[0] ? location.pathname + location.search : hash;
    if (location.hash !== (tab === tabs[0] ? "" : hash)) {
      try { history.replaceState(null, "", url); } catch (e) { /* file:// in some browsers */ }
    }
    select(tab, focus);
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () { go(tab, false); });
    tab.addEventListener("keydown", function (event) {
      var next = null;
      if (event.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        event.preventDefault();
        go(next, true);
      }
    });
  });

  window.addEventListener("hashchange", function () { select(tabForHash(location.hash), false); });
  select(tabForHash(location.hash), false);
})();
