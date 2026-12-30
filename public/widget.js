/**
 * ENQOR "Text us" button for a business's own website.
 *   <script src="https://www.enqor.site/widget.js" data-key="..." async></script>
 * Optional: data-label="Get help", data-color="#0b5cff", data-side="left".
 * It loads nothing else, sets no cookies and reads nothing on the page. From the page's address it reads only the
 * campaign tags (utm_source and so on), and keeps them for this tab, so the business knows which ad worked. The form opens in a frame from ENQOR.
 */
(function () {
  var me = document.currentScript || document.querySelector("script[data-key][src*='/widget.js']");
  if (!me || window.__enqorWidget) return;
  var key = me.getAttribute("data-key") || "";
  if (!/^[\w-]{8,80}$/.test(key)) return;
  window.__enqorWidget = true;
  var origin = new URL(me.src, location.href).origin;
  var label = (me.getAttribute("data-label") || "Text us").slice(0, 30);
  var color = me.getAttribute("data-color") || "";
  if (!/^#[0-9a-f]{6}$/i.test(color)) color = "#1e1e1e";
  var rgb = [1, 3, 5].map(function (i) { return parseInt(color.slice(i, i + 2), 16); });
  var ink = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 150 ? "#1e1e1e" : "#ffffff";
  var side = me.getAttribute("data-side") === "left" ? "left" : "right";

  // Ad visitors often look around before they write, so the tags of the page they landed on are kept for this tab.
  function adTags() {
    var out = "";
    try {
      out = new URLSearchParams();
      var q = new URLSearchParams(location.search);
      ["utm_source", "utm_medium", "utm_campaign"].forEach(function (k) { if (q.get(k)) out.set(k, q.get(k).slice(0, 80)); });
      // Only that there was a click ID, not the ID itself.
      ["gclid", "gbraid", "wbraid", "msclkid", "fbclid"].forEach(function (k) { if (q.get(k)) out.set(k, "1"); });
      if (String(out)) sessionStorage.setItem("enqor-ad", String(out));
      else return sessionStorage.getItem("enqor-ad") || "";
    } catch { /* storage blocked: this page's own tags still count. Nothing here may stop the button. */ }
    return String(out);
  }
  var ad = adTags();

  function start() {
    var host = document.createElement("div");
    // A shadow root keeps the website's styles out of the button, and the button's out of the website.
    var root = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent =
      ":host{all:initial}" +
      "button{font:500 16px/1 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;cursor:pointer}" +
      "button:focus-visible{outline:3px solid #2f6bff;outline-offset:3px}" +
      ".open{position:fixed;z-index:2147483000;bottom:20px;" + side + ":20px;height:52px;padding:0 20px;border:0;border-radius:26px;background:" + color + ";color:" + ink + ";box-shadow:0 6px 24px rgba(0,0,0,.22);display:inline-flex;align-items:center;gap:10px}" +
      ".panel{position:fixed;z-index:2147483001;bottom:20px;" + side + ":20px;width:372px;max-width:calc(100vw - 24px);height:600px;max-height:calc(100vh - 40px);background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.08),0 18px 60px rgba(0,0,0,.28)}" +
      ".panel[hidden],.open[hidden]{display:none}" +
      "iframe{width:100%;height:100%;border:0;display:block}" +
      ".close{position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:20px;background:#f3f0e8;color:#1e1e1e;font-size:20px}" +
      "@media(max-width:480px){.panel{bottom:0;left:0;right:0;width:100%;max-width:100%;height:min(640px,calc(100vh - 24px));max-height:none;border-radius:18px 18px 0 0}}";
    var open = document.createElement("button");
    open.type = "button";
    open.className = "open";
    open.setAttribute("aria-expanded", "false");
    open.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 14H9l-4 3.2V14H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 4Z"/></svg>';
    open.appendChild(document.createTextNode(label));
    var panel = document.createElement("div");
    panel.className = "panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", label);
    var close = document.createElement("button");
    close.type = "button";
    close.className = "close";
    close.setAttribute("aria-label", "Close");
    close.textContent = "\u00d7";
    var frame = null;

    function show(on) {
      if (on && !frame) {
        // Loaded on the first press, so the button costs the website nothing until someone uses it.
        frame = document.createElement("iframe");
        frame.title = label;
        frame.src = origin + "/f/" + encodeURIComponent(key) + "?embed=1" + (ad ? "&" + ad : "");
        panel.insertBefore(frame, close);
      }
      panel.hidden = !on;
      open.hidden = on;
      open.setAttribute("aria-expanded", String(on));
      (on ? close : open).focus();
    }
    open.addEventListener("click", function () { show(true); });
    close.addEventListener("click", function () { show(false); });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape") show(false); });
    panel.appendChild(close);
    root.appendChild(style);
    root.appendChild(open);
    root.appendChild(panel);
    document.body.appendChild(host);
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
