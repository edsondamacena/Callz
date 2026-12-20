"use strict";
const target = new URLSearchParams(location.search).get("url") || "https://opencall.ddns.net/";
const go = () => { location.href = target; };
document.getElementById("retry").onclick = go;
setTimeout(go, 8000);
