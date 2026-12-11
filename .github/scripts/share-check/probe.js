(function () {
  var path = location.pathname;
  function log(m) {
    try { fetch("/__log", { method: "POST", body: path + " :: " + String(m).slice(0, 700), keepalive: true }); } catch (e) {}
  }
  window.addEventListener("error", function (e) { log("window.error: " + (e.message || e) + " @" + (e.filename || "") + ":" + (e.lineno || "")); });
  window.addEventListener("unhandledrejection", function (e) { log("unhandledrejection: " + (e.reason && (e.reason.name + ": " + e.reason.message) || e.reason)); });
  var snag = function () { return /hit a snag/i.test(document.body ? document.body.innerText : ""); };
  var step = sessionStorage.getItem("probe_step") || "start";
  log("load step=" + step + " ua=" + navigator.userAgent.slice(-60));
  function later(ms, fn) { setTimeout(function () { try { fn(); } catch (e) { log("probe error: " + e); } }, ms); }

  if (/^\/progress\/?$/.test(path) && step === "start") {
    later(7000, function () {
      log("progress snag=" + snag());
      var link = document.querySelector('a[href$="/done"]');
      log("done link " + (link ? link.getAttribute("href") : "none"));
      sessionStorage.setItem("probe_step", "clicked");
      if (link) link.click();
      later(6000, function () { log("after link click path=" + location.pathname + " snag=" + snag() + " nav=" + !!document.querySelector("nav")); });
    });
  }
  if (/\/done\/?$/.test(path)) {
    later(7000, function () {
      log("done page snag=" + snag());
      log("share api: share=" + typeof navigator.share + " canShare=" + typeof navigator.canShare);
      try {
        var f = new File([new Blob(["x"], { type: "image/png" })], "a.png", { type: "image/png" });
        log("canShare files=" + (navigator.canShare ? navigator.canShare({ files: [f] }) : "n/a"));
      } catch (e) { log("canShare threw " + e); }
      var b = document.querySelector("[data-win-share]");
      log("share button " + (b ? "found" : "missing"));
      if (b) {
        b.click();
        later(9000, function () { log("after share click snag=" + snag() + " text=" + (document.querySelector("[data-win-share]") ? document.querySelector("[data-win-share]").parentElement.innerText.slice(-160).replace(/\n/g, " | ") : "gone")); });
      }
    });
  }
})();
