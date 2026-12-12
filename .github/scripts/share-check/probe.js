(function () {
  var path = location.pathname;
  function log(m) {
    try { fetch("/__log", { method: "POST", body: path + location.search.slice(0, 30) + " :: " + String(m).slice(0, 700), keepalive: true }); } catch (e) {}
  }
  window.addEventListener("error", function (e) { log("window.error: " + (e.message || e) + " @" + (e.filename || "") + ":" + (e.lineno || "")); });
  window.addEventListener("unhandledrejection", function (e) { log("unhandledrejection: " + (e.reason && (e.reason.name + ": " + e.reason.message) || e.reason)); });
  var snag = function () { return /hit a snag/i.test(document.body ? document.body.innerText : ""); };
  if (/^\/progress\/?$/.test(path) && !/unlock=/.test(location.search) && localStorage.getItem("probe_next") === "badge") {
    localStorage.removeItem("probe_next");
    location.replace("/progress?unlock=lift_l1&unlockPreview=1");
    return;
  }
  var step = sessionStorage.getItem("probe_step") || "start";
  log("load step=" + step + " nativeApp=" + document.documentElement.dataset.nativeApp);
  function later(ms, fn) { setTimeout(function () { try { fn(); } catch (e) { log("probe error: " + e); } }, ms); }
  function until(find, fn, max) {
    var n = 0;
    var t = setInterval(function () {
      n += 1;
      var el = find();
      if (el || n > (max || 60)) { clearInterval(t); fn(el); }
    }, 1000);
  }
  function refuseShare() {
    navigator.share = function () { var e = new Error("Must be handling a user gesture to perform a share request."); e.name = "NotAllowedError"; return Promise.reject(e); };
  }
  function shareTwice(button, label, then) {
    log(label + " share api: share=" + typeof navigator.share + " canShare=" + typeof navigator.canShare);
    try {
      var f = new File([new Blob(["x"], { type: "image/png" })], "a.png", { type: "image/png" });
      log("canShare files=" + (navigator.canShare ? navigator.canShare({ files: [f] }) : "n/a"));
    } catch (e) { log("canShare threw " + e); }
    button.click();
    later(10000, function () {
      log(label + " after normal share: snag=" + snag() + " preview=" + !!document.querySelector("[data-share-preview]"));
      refuseShare();
      var again = document.querySelector(button.getAttribute("data-win-share") ? "[data-win-share]" : '[data-testid="chrome-share"]');
      if (again) again.click();
      later(8000, function () { log(label + " after refused share: snag=" + snag() + " preview=" + !!document.querySelector("[data-share-preview]")); if (then) then(); });
    });
  }

  if (/^\/progress\/?$/.test(path) && /unlock=/.test(location.search)) {
    until(function () { return document.querySelector('[data-testid="chrome-share"]'); }, function (btn) {
      log("badge overlay share button " + (btn ? "found" : "missing") + " snag=" + snag());
      if (btn) shareTwice(btn, "badge");
    }, 60);
  } else if (/^\/progress\/?$/.test(path) && step === "start") {
    until(function () { return document.querySelector('a[href$="/done"]'); }, function (link) {
      log("clicking " + (link ? link.getAttribute("href") : "none"));
      sessionStorage.setItem("probe_step", "clicked");
      if (link) link.click();
    }, 60);
  }
  if (/\/done\/?$/.test(path)) {
    until(function () { return document.querySelector("[data-win-share]"); }, function (b) {
      log("done page snag=" + snag() + " share button " + (b ? "found" : "missing") + " nav=" + !!document.querySelector("nav"));
      if (b) shareTwice(b, "session", function () { localStorage.setItem("probe_next", "badge"); });
    }, 60);
  }
})();
