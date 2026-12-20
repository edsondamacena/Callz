"use strict";
(() => {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const os = ios ? "ios" : /Android/i.test(ua) ? "android" : /Windows/i.test(ua) ? "windows" : /Linux|X11/i.test(ua) ? "linux" : null;
  if (os) {
    document.querySelectorAll(`.os[data-os="${os}"]`).forEach((card) => {
      card.classList.add("mine");
      card.parentNode.prepend(card);
    });
    document.querySelectorAll(`details[data-os="${os}"]`).forEach((help) => {
      help.open = true;
      help.parentNode.prepend(help);
    });
  }
  // Tabs: Callz | PC Control (#pccontrol opens the second one).
  const show = (t) => {
    document.querySelectorAll(".dltabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    document.querySelectorAll(".tab").forEach((d) => { d.hidden = d.id !== "tab-" + t; });
    document.title = t === "pccontrol" ? "Baixar o PC Control" : "Baixar o Callz";
  };
  document.querySelectorAll(".dltabs button").forEach((b) => b.onclick = () => {
    show(b.dataset.t);
    history.replaceState(null, "", b.dataset.t === "pccontrol" ? "#pccontrol" : location.pathname);
  });
  show("opencall"); // a aba PC Control saiu; links antigos com #pccontrol abrem o Callz
  const fmt = (n) => n >= 1e6 ? Math.round(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
  document.querySelectorAll("a.get[download]").forEach(async (a) => {
    try {
      const r = await fetch(a.getAttribute("href"), { method: "HEAD", cache: "no-store" });
      if (!r.ok) throw 0;
      const n = +r.headers.get("content-length");
      if (n) a.querySelector(".size").textContent = fmt(n);
    } catch {
      a.classList.add("missing");
      a.querySelector(".size").textContent = "em breve";
    }
  });
})();
