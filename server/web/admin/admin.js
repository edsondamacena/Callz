"use strict";

const $ = (s) => document.querySelector(s);
let token = sessionStorage.getItem("opencall_token");
let me = null;

// ---------- API ----------
async function api(method, path, body) {
  const res = await fetch("../api" + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path !== "/login") {
    logoutLocal();
    throw new Error("Sessão expirada, entre novamente.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Erro " + res.status);
  return data;
}

// ---------- tiny DOM helper ----------
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c);
  return e;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2800);
}

function genPassword(n = 16) {
  const a = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return Array.from(buf, (x) => a[x % a.length]).join("");
}

function fmtDate(unix) {
  if (!unix) return "nunca";
  return new Date(unix * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

// ---------- dialog ----------
// opts: { title, text, secret, input: {type,value,placeholder}, input2, ok, danger, onOk(values) -> Promise }
function dialog(opts) {
  const dlg = $("#dlg");
  $("#dlg-title").textContent = opts.title;
  const text = $("#dlg-text");
  text.replaceChildren(opts.text || "");
  if (opts.secret) text.append(el("code", { class: "secret" }, opts.secret));
  const inputs = [$("#dlg-input"), $("#dlg-input2")];
  [opts.input, opts.input2].forEach((cfg, i) => {
    const inp = inputs[i];
    inp.hidden = !cfg;
    if (cfg) {
      inp.type = cfg.type || "text";
      inp.value = cfg.value || "";
      inp.placeholder = cfg.placeholder || "";
      inp.autocomplete = cfg.autocomplete || "off";
    }
  });
  const ok = $("#dlg-ok");
  ok.textContent = opts.ok || "OK";
  ok.className = opts.danger ? "danger" : "primary";
  $("#dlg-cancel").hidden = !!opts.noCancel;
  $("#dlg-error").textContent = "";

  return new Promise((resolve) => {
    const onClick = async (ev) => {
      ev.preventDefault();
      if (!opts.onOk) { finish(true); return; }
      try {
        await opts.onOk(inputs.map((i) => i.value));
        finish(true);
      } catch (e) {
        $("#dlg-error").textContent = e.message;
      }
    };
    const onCancel = (ev) => { ev.preventDefault(); finish(false); };
    const finish = (v) => {
      ok.removeEventListener("click", onClick);
      $("#dlg-cancel").removeEventListener("click", onCancel);
      dlg.removeEventListener("cancel", onCancel);
      dlg.close();
      resolve(v);
    };
    ok.addEventListener("click", onClick);
    $("#dlg-cancel").addEventListener("click", onCancel);
    dlg.addEventListener("cancel", onCancel);
    dlg.showModal();
    if (opts.input) inputs[0].focus();
  });
}

// ---------- views ----------
function showLogin() {
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
}

async function showApp() {
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#me-name").textContent = me.display_name + " (@" + me.username + ")";
  await loadUsers();
  // New access requests show up without reloading (skipped while a dialog is open).
  clearInterval(showApp.timer);
  showApp.timer = setInterval(() => {
    if (token && !document.hidden && !$("#dlg").open && !$("#user-dlg").open) loadUsers().catch(() => {});
  }, 20000);
}

function logoutLocal() {
  token = null;
  me = null;
  sessionStorage.removeItem("opencall_token");
  showLogin();
}

// ---------- users ----------
async function loadUsers() {
  const all = await api("GET", "/admin/users");
  const pending = all.filter((u) => u.pending);
  const users = all.filter((u) => !u.pending);
  $("#user-count").textContent = "(" + users.length + ")";
  $("#user-rows").replaceChildren(...users.map(userRow));
  $("#req-card").hidden = !pending.length;
  $("#req-count").textContent = pending.length;
  $("#req-rows").replaceChildren(...pending.map(requestRow));
}

function requestRow(u) {
  return el("tr", {},
    el("td", {}, "@" + u.username),
    el("td", {}, u.display_name),
    el("td", { class: "muted" }, fmtDate(u.created_at)),
    el("td", { class: "actions" },
      el("button", { class: "primary small", onclick: async () => {
        try {
          await api("PATCH", "/admin/users/" + u.id, { approve: true });
          toast("@" + u.username + " aprovado. Já pode entrar.");
          await loadUsers();
        } catch (e) { toast(e.message); }
      } }, "Sim, aprovar"),
      el("button", { class: "danger small", onclick: async () => {
        const ok = await dialog({ title: "Recusar pedido", text: "Recusar e apagar o pedido de @" + u.username + "?", ok: "Recusar", danger: true });
        if (!ok) return;
        try {
          await api("DELETE", "/admin/users/" + u.id);
          toast("Pedido recusado.");
          await loadUsers();
        } catch (e) { toast(e.message); }
      } }, "Não, recusar"),
    ),
  );
}

function userRow(u) {
  return el("tr", { class: u.disabled ? "disabled" : "" },
    el("td", {}, "@" + u.username),
    el("td", {}, u.display_name),
    el("td", { class: "email" + (u.email ? "" : " none") }, u.email || el("span", { class: "muted" }, "—")),
    el("td", {}, el("span", { class: "badge" + (u.is_admin ? " admin" : "") }, u.protected ? "Admin geral" : u.is_admin ? "Admin" : "Membro")),
    el("td", {}, el("span", { class: "badge " + (u.disabled ? "off" : "on") }, u.disabled ? "Desativado" : "Ativo"),
      u.must_change_password ? el("span", { class: "badge warn", title: "Vai escolher a própria senha no próximo acesso" }, "Troca pendente") : null),
    el("td", { class: "muted" }, fmtDate(u.last_login)),
    el("td", { class: "actions" }, el("button", { class: "ghost small", onclick: () => openUser(u) }, "Editar")),
  );
}

// One modal for creating (u = null) and editing a user.
let editing = null;
function openUser(u) {
  editing = u;
  const f = $("#user-form");
  f.reset();
  const self = u && u.id === me.id, prot = u?.protected;
  $("#u-title").textContent = u ? "Editar @" + u.username : "Novo usuário";
  f.username.value = u?.username || "";
  f.display_name.value = u ? u.display_name : "";
  f.email.value = u?.email || "";
  f.password.value = u ? "" : genPassword();
  f.password.placeholder = u ? "Deixe em branco para manter a atual" : "";
  $("#u-pass-legend").textContent = u ? "Nova senha" : "Senha";
  f.temporary.checked = true;
  f.is_admin.checked = !!u?.is_admin;
  f.active.checked = !u?.disabled;
  $("#u-active-row").hidden = !u;
  f.username.disabled = !!prot;
  f.is_admin.disabled = f.active.disabled = !!(self || prot);
  f.password.disabled = $("#u-gen").disabled = !!(prot && !self);
  $("#u-delete").hidden = !u;
  $("#u-delete").disabled = !!(self || prot);
  const notes = [];
  if (prot) notes.push("Administrador geral: o usuário, o papel e o status não podem ser mudados" + (self ? "." : ", e só ele troca a própria senha."));
  else if (self) notes.push("Esta é a sua conta: você não pode tirar seu próprio acesso.");
  $("#u-note").textContent = notes.join(" ");
  $("#u-note").hidden = !notes.length;
  $("#u-meta").textContent = u ? "Criado em " + fmtDate(u.created_at) + " · último login: " + fmtDate(u.last_login) : "";
  $("#u-save").textContent = u ? "Salvar" : "Criar";
  $("#u-error").textContent = "";
  $("#user-dlg").showModal();
  (u ? f.display_name : f.username).focus();
}

$("#btn-new-user").addEventListener("click", () => openUser(null));
$("#u-gen").addEventListener("click", () => { const f = $("#user-form"); f.password.value = genPassword(); f.password.focus(); });
$("#u-cancel").addEventListener("click", () => $("#user-dlg").close());
$("#u-delete").addEventListener("click", async () => {
  const u = editing;
  $("#user-dlg").close();
  await deleteUser(u);
});

$("#user-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target, u = editing;
  const err = (m) => { $("#u-error").textContent = m; };
  const username = f.username.value.trim().toLowerCase();
  const pass = f.password.value;
  if (!/^[a-z0-9_.\-]{3,32}$/.test(username)) return err("Usuário: 3 a 32 caracteres, só letras, números, _ . -");
  if (f.email.value.trim() && !f.email.checkValidity()) return err("E-mail inválido.");
  if ((!u || pass) && pass.length < 8) return err("A senha precisa ter pelo menos 8 caracteres.");
  const save = $("#u-save");
  save.disabled = true;
  try {
    let out;
    if (!u) {
      out = await api("POST", "/admin/users", {
        username, display_name: f.display_name.value.trim(), email: f.email.value.trim(),
        password: pass, temporary: f.temporary.checked, is_admin: f.is_admin.checked,
      });
    } else {
      const body = {};
      if (username !== u.username) body.username = username;
      if (f.display_name.value.trim() !== u.display_name) body.display_name = f.display_name.value.trim() || username;
      if (f.email.value.trim().toLowerCase() !== (u.email || "")) body.email = f.email.value.trim();
      if (pass) { body.password = pass; body.temporary = f.temporary.checked; }
      if (!f.is_admin.disabled && f.is_admin.checked !== u.is_admin) body.is_admin = f.is_admin.checked;
      if (!f.active.disabled && f.active.checked === u.disabled) body.disabled = !f.active.checked;
      if (!Object.keys(body).length) { $("#user-dlg").close(); return; }
      out = await api("PATCH", "/admin/users/" + u.id, body);
    }
    $("#user-dlg").close();
    await loadUsers();
    if (pass) {
      dialog({
        title: u ? "Senha definida" : "Usuário criado",
        text: "Envie para " + out.display_name + ": usuário @" + out.username + " e a senha" +
          (f.temporary.checked ? " provisória abaixo (vai trocar no primeiro acesso):" : " abaixo:"),
        secret: pass, noCancel: true,
      });
    } else toast("Usuário atualizado");
  } catch (e) {
    err(e.message);
  } finally {
    save.disabled = false;
  }
});

async function deleteUser(u) {
  await dialog({
    title: "Apagar @" + u.username + "?",
    text: "Isso não pode ser desfeito. Se quiser só bloquear o acesso, desmarque \"Conta ativa\".",
    ok: "Apagar",
    danger: true,
    onOk: async () => {
      await api("DELETE", "/admin/users/" + u.id);
      await loadUsers();
      toast("Usuário apagado");
    },
  });
}


// ---------- session ----------

$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  $("#login-error").textContent = "";
  try {
    const r = await api("POST", "/login", { username: f.username.value, password: f.password.value, panel: true });
    if (!r.user.is_admin) {
      token = r.token;
      await api("POST", "/logout").catch(() => {});
      token = null;
      throw new Error("Esta conta não é de administrador.");
    }
    token = r.token;
    me = r.user;
    const current = f.password.value;
    f.reset();
    if (me.must_change_password) {
      const done = await dialog({
        title: "Defina sua senha",
        text: "Primeiro acesso ou senha redefinida: escolha uma senha só sua.",
        input: { type: "password", placeholder: "Nova senha (mínimo 8)", autocomplete: "new-password" },
        input2: { type: "password", placeholder: "Confirme a nova senha", autocomplete: "new-password" },
        ok: "Salvar",
        onOk: async ([next, confirm]) => {
          if (next !== confirm) throw new Error("As senhas não são iguais.");
          const r2 = await api("POST", "/me/password", { current, new: next });
          token = r2.token;
        },
      });
      if (!done) { await api("POST", "/logout").catch(() => {}); token = null; return; }
      me = await api("GET", "/me");
    }
    sessionStorage.setItem("opencall_token", token);
    await showApp();
  } catch (e) {
    $("#login-error").textContent = e.message;
  }
});

$("#btn-logout").addEventListener("click", async () => {
  await api("POST", "/logout").catch(() => {});
  logoutLocal();
});

$("#btn-mypass").addEventListener("click", () => {
  dialog({
    title: "Trocar minha senha",
    input: { type: "password", placeholder: "Senha atual", autocomplete: "current-password" },
    input2: { type: "password", placeholder: "Nova senha (mín. 8)", autocomplete: "new-password" },
    ok: "Trocar",
    onOk: async ([current, next]) => {
      const r = await api("POST", "/me/password", { current, new: next });
      token = r.token;
      sessionStorage.setItem("opencall_token", token);
      toast("Senha alterada. Outras sessões foram encerradas.");
    },
  });
});

(async () => {
  if (!token) return showLogin();
  try {
    me = await api("GET", "/me");
    if (!me.is_admin || me.must_change_password) return logoutLocal();
    await showApp();
  } catch {
    logoutLocal();
  }
})();
