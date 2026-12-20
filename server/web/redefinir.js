"use strict";
// The link from the e-mail: /redefinir.html#<token> (the token never goes to the server logs).
(() => {
  const token = location.hash.slice(1);
  history.replaceState(null, "", location.pathname); // keep it out of the history
  const f = document.getElementById("reset-form"), err = document.getElementById("reset-error");
  if (!token) {
    err.textContent = "Link incompleto. Abra de novo o link do e-mail ou peça outro em \"Esqueceu a senha?\".";
    f.querySelector("button").disabled = true;
    return;
  }
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if (f.new.value !== f.confirm.value) { err.textContent = "As senhas não são iguais."; return; }
    const btn = f.querySelector("button");
    btn.disabled = true;
    try {
      const r = await fetch("api/password/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, new: f.new.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Não deu certo. Tente de novo.");
      f.hidden = true;
      document.getElementById("reset-done").hidden = false;
      if (j.username) document.getElementById("reset-who").textContent = `Agora é só entrar com o usuário "${j.username}" e a senha nova.`;
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
    }
  });
})();
