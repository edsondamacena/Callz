package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type authedHandler func(http.ResponseWriter, *http.Request, *User)

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })

	mux.HandleFunc("POST /api/login", a.login)
	mux.HandleFunc("POST /api/register", a.register)
	mux.HandleFunc("GET /api/password/options", a.passwordOptions)
	mux.HandleFunc("POST /api/password/forgot", a.forgotPassword)
	mux.HandleFunc("POST /api/password/reset", a.resetPassword)
	mux.HandleFunc("POST /api/logout", a.auth(a.logout))
	mux.HandleFunc("GET /api/me", a.auth(a.me))
	mux.HandleFunc("POST /api/me/password", a.auth(a.changeOwnPassword))
	mux.HandleFunc("PATCH /api/me", a.auth(a.updateMe))
	mux.HandleFunc("GET /api/state", a.auth(a.state))
	mux.HandleFunc("GET /api/channels", a.auth(a.channels))
	mux.HandleFunc("POST /api/channels", a.auth(a.createChannel))
	mux.HandleFunc("PATCH /api/channels/{id}", a.auth(a.updateChannel))
	mux.HandleFunc("DELETE /api/channels/{id}", a.auth(a.deleteChannel))
	mux.HandleFunc("POST /api/channels/{id}/join", a.auth(a.join))
	mux.HandleFunc("POST /api/channels/{id}/screen/claim", a.auth(a.claimScreen))
	mux.HandleFunc("POST /api/channels/{id}/watching", a.auth(a.setWatching))
	mux.HandleFunc("POST /api/me/deaf", a.auth(a.setDeaf))
	mux.HandleFunc("POST /api/channels/{id}/screen/release", a.auth(a.releaseScreen))
	mux.HandleFunc("POST /api/channels/{id}/stop-screen", a.admin(a.stopScreen))
	mux.HandleFunc("POST /api/channels/{id}/mute", a.admin(a.muteParticipant))
	mux.HandleFunc("POST /api/channels/{id}/move", a.admin(a.moveParticipant))
	mux.HandleFunc("POST /api/channels/{id}/kick", a.admin(a.kickParticipant))

	mux.HandleFunc("GET /api/admin/users", a.admin(a.adminListUsers))
	mux.HandleFunc("POST /api/admin/users", a.admin(a.adminCreateUser))
	mux.HandleFunc("PATCH /api/admin/users/{id}", a.admin(a.adminUpdateUser))
	mux.HandleFunc("DELETE /api/admin/users/{id}", a.admin(a.adminDeleteUser))

	// Installers live on disk (too big to embed), next to the database.
	if dir := a.cfg.DownloadsDir; dir != "" {
		// Only installer files sitting directly in the folder: no subfolders,
		// hidden files or anything else that might end up next to them.
		mux.Handle("GET /downloads/{name}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			name := r.PathValue("name")
			if !downloadable(name) {
				http.NotFound(w, r)
				return
			}
			f := filepath.Join(dir, name)
			if st, err := os.Stat(f); err != nil || !st.Mode().IsRegular() {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
			http.ServeFile(w, r, f)
		}))
	}

	sub, _ := fs.Sub(webFS, "web")
	version := webVersion(sub)
	mux.HandleFunc("GET /api/version", a.versionHandler(version))
	mux.Handle("GET /", staticFiles(sub, version))

	return a.securityHeaders(logAPIErrors(mux))
}

// staticFiles serves the embedded web app. Embedded files carry no modification
// time, so each gets a content-hash ETag and must be revalidated on every load:
// a page never mixes an old app.js with a new index.html after an update.
// HTML pages get the running version written into their __OC_VERSION__ marker.
func staticFiles(sub fs.FS, version string) http.Handler {
	etags := map[string]string{}
	pages := map[string][]byte{}
	_ = fs.WalkDir(sub, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := fs.ReadFile(sub, p)
		if err != nil {
			return err
		}
		if strings.HasSuffix(p, ".html") && bytes.Contains(b, []byte("__OC_VERSION__")) {
			b = bytes.ReplaceAll(b, []byte("__OC_VERSION__"), []byte(version))
			pages["/"+p] = b
		}
		sum := sha256.Sum256(b)
		etags["/"+p] = `"` + hex.EncodeToString(sum[:8]) + `"`
		return nil
	})
	files := http.FileServerFS(sub)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if strings.HasSuffix(p, "/") {
			p += "index.html"
		}
		tag, ok := etags[p]
		if ok {
			w.Header().Set("ETag", tag)
		}
		w.Header().Set("Cache-Control", "no-cache")
		if page, isPage := pages[p]; isPage && !strings.HasSuffix(r.URL.Path, "/index.html") {
			if r.Header.Get("If-None-Match") == tag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(page)
			return
		}
		files.ServeHTTP(w, r)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	code int
}

func (s *statusRecorder) WriteHeader(c int) { s.code = c; s.ResponseWriter.WriteHeader(c) }

// logAPIErrors records failed API calls (no bodies, no tokens) for troubleshooting.
func logAPIErrors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		rec := &statusRecorder{ResponseWriter: w, code: 200}
		next.ServeHTTP(rec, r)
		if rec.code >= 400 && r.URL.Path != "/api/state" || rec.code >= 500 {
			log.Printf("api %s %s -> %d", r.Method, r.URL.Path, rec.code)
		}
	})
}

func (a *App) securityHeaders(next http.Handler) http.Handler {
	csp := "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' " + wsOrigin(a.cfg.LKPublicURL) +
		"; media-src 'self' blob:; img-src 'self' data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", csp)
		h.Set("Permissions-Policy", "microphone=(self), display-capture=(self), camera=()")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

// ---- helpers ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func httpErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func internalErr(w http.ResponseWriter, err error) {
	log.Printf("erro interno: %v", err)
	httpErr(w, http.StatusInternalServerError, "erro interno")
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		httpErr(w, http.StatusBadRequest, "JSON inválido")
		return false
	}
	return true
}

func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpErr(w, http.StatusBadRequest, "id inválido")
		return 0, false
	}
	return id, true
}

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if t, ok := strings.CutPrefix(h, "Bearer "); ok {
		return strings.TrimSpace(t)
	}
	return ""
}

func (a *App) clientIP(r *http.Request) string {
	if a.cfg.TrustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (a *App) auth(h authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tok := bearer(r)
		if tok == "" {
			httpErr(w, http.StatusUnauthorized, "não autenticado")
			return
		}
		u, err := a.db.userBySession(tok)
		if errors.Is(err, errNotFound) {
			if a.replaced.has(hashToken(tok)) {
				writeJSON(w, http.StatusUnauthorized, map[string]string{
					"error": "Sua conta entrou em outro lugar. Só dá para usar uma conta por vez.", "code": "replaced"})
				return
			}
			httpErr(w, http.StatusUnauthorized, "sessão expirada")
			return
		}
		if err != nil {
			internalErr(w, err)
			return
		}
		if u.Pending || u.Disabled {
			httpErr(w, http.StatusUnauthorized, "sessão expirada")
			return
		}
		if u.MustChange && !passwordChangeAllowed(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{
				"error": "defina uma nova senha para continuar", "code": "password_change_required"})
			return
		}
		a.presence.touch(u.ID)
		h(w, r, u)
	}
}

// While a password change is pending only these endpoints work.
func passwordChangeAllowed(r *http.Request) bool {
	switch r.URL.Path {
	case "/api/me", "/api/me/password", "/api/logout":
		return true
	}
	return false
}

func (a *App) admin(h authedHandler) http.HandlerFunc {
	return a.auth(func(w http.ResponseWriter, r *http.Request, u *User) {
		if !u.IsAdmin {
			httpErr(w, http.StatusForbidden, "apenas administradores")
			return
		}
		h(w, r, u)
	})
}

// ---- auth endpoints ----

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Panel    bool   `json:"panel"` // the admin panel, which does not count as being online
	}
	if !decode(w, r, &in) {
		return
	}
	uname := strings.ToLower(strings.TrimSpace(in.Username))
	ipKey, userKey := "ip:"+a.clientIP(r), "user:"+uname
	if a.lim.blocked(ipKey) || a.lim.blocked(userKey) {
		httpErr(w, http.StatusTooManyRequests, "muitas tentativas, aguarde alguns minutos")
		return
	}

	u, err := a.db.userByName(uname)
	if err != nil && !errors.Is(err, errNotFound) {
		internalErr(w, err)
		return
	}
	hash := string(dummyHash)
	if u != nil {
		hash = u.hash
	}
	ok := checkPassword(hash, in.Password)
	if u != nil && ok && u.Pending {
		// Only someone who knows the password learns the request is still open.
		httpErr(w, http.StatusForbidden, "seu pedido de acesso ainda não foi aprovado pelo administrador")
		return
	}
	if u == nil || !ok || u.Disabled {
		a.lim.fail(ipKey)
		a.lim.fail(userKey)
		httpErr(w, http.StatusUnauthorized, "usuário ou senha inválidos")
		return
	}
	a.lim.reset(userKey)

	panel := in.Panel && u.IsAdmin
	if !panel {
		// One place at a time: signing in here signs the account out everywhere else.
		old, err := a.db.replaceAppSessions(u.ID)
		if err != nil {
			internalErr(w, err)
			return
		}
		a.replaced.add(old)
	}
	tok, err := a.db.createSession(u.ID, r.UserAgent())
	if err != nil {
		internalErr(w, err)
		return
	}
	if panel {
		if err := a.db.markPanelSession(tok); err != nil {
			internalErr(w, err)
			return
		}
	}
	_ = a.db.setUserFlag(u.ID, "last_login", time.Now().Unix())
	writeJSON(w, http.StatusOK, map[string]any{"token": tok, "user": u})
}

// maxPending caps open requests so the form can't be used to flood the database.
const maxPending = 30

func (a *App) register(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		Password    string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	key := "reg:" + a.clientIP(r)
	if a.lim.blocked(key) {
		httpErr(w, http.StatusTooManyRequests, "muitos pedidos deste endereço, tente mais tarde")
		return
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	if err := validateUsername(in.Username); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if strings.TrimSpace(in.DisplayName) == "" {
		in.DisplayName = in.Username
	}
	display, err := cleanName(in.DisplayName, 32)
	if err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validatePassword(in.Password); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if n, err := a.db.countPending(); err != nil {
		internalErr(w, err)
		return
	} else if n >= maxPending {
		httpErr(w, http.StatusServiceUnavailable, "há muitos pedidos aguardando aprovação, tente mais tarde")
		return
	}
	a.lim.fail(key) // every request counts toward the per-IP limit
	if _, err := a.db.createRequest(in.Username, display, in.Password); errors.Is(err, errConflict) {
		httpErr(w, http.StatusConflict, "esse nome de usuário já está em uso, escolha outro")
		return
	} else if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "pending"})
}

func (a *App) logout(w http.ResponseWriter, r *http.Request, u *User) {
	if err := a.db.deleteSession(bearer(r)); err != nil {
		internalErr(w, err)
		return
	}
	a.presence.forget(u.ID)
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) me(w http.ResponseWriter, r *http.Request, u *User) {
	writeJSON(w, http.StatusOK, u)
}

func (a *App) changeOwnPassword(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !checkPassword(u.hash, in.Current) {
		httpErr(w, http.StatusForbidden, "senha atual incorreta")
		return
	}
	if in.New == in.Current {
		httpErr(w, http.StatusBadRequest, "a nova senha precisa ser diferente da atual")
		return
	}
	if err := validatePassword(in.New); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := a.db.setPassword(u.ID, in.New, false); err != nil {
		internalErr(w, err)
		return
	}
	// setPassword revoked every session, including this one; hand back a fresh one.
	tok, err := a.db.createSession(u.ID, r.UserAgent())
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": tok})
}

// updateMe lets people change their own name, login and e-mail. The login and the
// e-mail need the current password: they are what someone would use to take over the account.
func (a *App) updateMe(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Current     string  `json:"current"`
		Username    *string `json:"username"`
		Email       *string `json:"email"`
		DisplayName *string `json:"display_name"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Username != nil {
		name := strings.ToLower(strings.TrimSpace(*in.Username))
		if name == u.Username {
			in.Username = nil
		} else if u.Protected {
			httpErr(w, http.StatusForbidden, "o usuário de um administrador geral não pode ser trocado")
			return
		} else if err := validateUsername(name); err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		} else {
			in.Username = &name
		}
	}
	if in.Email != nil {
		email, err := cleanEmail(*in.Email)
		if err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if strings.EqualFold(email, u.Email) {
			in.Email = nil
		} else if taken, err := a.db.emailTaken(email, u.ID); err != nil {
			internalErr(w, err)
			return
		} else if taken {
			httpErr(w, http.StatusConflict, "esse e-mail já está em outra conta")
			return
		} else {
			in.Email = &email
		}
	}
	var display string
	if in.DisplayName != nil {
		d, err := cleanName(*in.DisplayName, 32)
		if err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		display = d
	}
	if (in.Username != nil || in.Email != nil) && !checkPassword(u.hash, in.Current) {
		httpErr(w, http.StatusForbidden, "senha atual incorreta")
		return
	}
	if in.Username != nil {
		if err := a.db.setUserFlag(u.ID, "username", *in.Username); errors.Is(err, errConflict) {
			httpErr(w, http.StatusConflict, "esse usuário já existe")
			return
		} else if err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.Email != nil {
		if err := a.db.setUserFlag(u.ID, "email", *in.Email); errors.Is(err, errConflict) {
			httpErr(w, http.StatusConflict, "esse e-mail já está em outra conta")
			return
		} else if err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.DisplayName != nil {
		if err := a.db.setUserFlag(u.ID, "display_name", display); err != nil {
			internalErr(w, err)
			return
		}
	}
	nu, err := a.db.userByID(u.ID)
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, nu)
}

// ---- admin ----

func (a *App) adminListUsers(w http.ResponseWriter, r *http.Request, _ *User) {
	us, err := a.db.listUsers()
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, us)
}

func (a *App) adminCreateUser(w http.ResponseWriter, r *http.Request, _ *User) {
	var in struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		Email       string `json:"email"`
		Password    string `json:"password"`
		Temporary   *bool  `json:"temporary"` // default: picks their own on first login
		IsAdmin     bool   `json:"is_admin"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	if err := validateUsername(in.Username); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if strings.TrimSpace(in.DisplayName) == "" {
		in.DisplayName = in.Username
	}
	display, err := cleanName(in.DisplayName, 32)
	if err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validatePassword(in.Password); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	email, err := cleanEmail(in.Email)
	if err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if email != "" {
		if taken, err := a.db.emailTaken(email, 0); err != nil || taken {
			if err != nil {
				internalErr(w, err)
			} else {
				httpErr(w, http.StatusConflict, "esse e-mail já está em outra conta")
			}
			return
		}
	}
	u, err := a.db.createUser(in.Username, display, in.Password, in.IsAdmin)
	if errors.Is(err, errConflict) {
		httpErr(w, http.StatusConflict, "esse usuário já existe")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	if email != "" {
		_ = a.db.setUserFlag(u.ID, "email", email)
	}
	if in.Temporary != nil && !*in.Temporary {
		_ = a.db.setUserFlag(u.ID, "must_change", false)
	}
	u, _ = a.db.userByID(u.ID)
	writeJSON(w, http.StatusCreated, u)
}

func (a *App) adminUpdateUser(w http.ResponseWriter, r *http.Request, me *User) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var in struct {
		Username    *string `json:"username"`
		Email       *string `json:"email"`
		DisplayName *string `json:"display_name"`
		Password    *string `json:"password"`
		Temporary   *bool   `json:"temporary"`
		IsAdmin     *bool   `json:"is_admin"`
		Disabled    *bool   `json:"disabled"`
		Approve     bool    `json:"approve"`
	}
	if !decode(w, r, &in) {
		return
	}
	u, err := a.db.userByID(id)
	if errors.Is(err, errNotFound) {
		httpErr(w, http.StatusNotFound, "usuário não encontrado")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	if u.Protected && ((in.IsAdmin != nil && !*in.IsAdmin) || (in.Disabled != nil && *in.Disabled)) {
		httpErr(w, http.StatusForbidden, "este é um administrador geral e não pode ser rebaixado nem desativado")
		return
	}
	if u.Protected && u.ID != me.ID && in.Password != nil {
		httpErr(w, http.StatusForbidden, "só o próprio administrador geral pode trocar a senha dele")
		return
	}
	if u.ID == me.ID && ((in.IsAdmin != nil && !*in.IsAdmin) || (in.Disabled != nil && *in.Disabled)) {
		httpErr(w, http.StatusBadRequest, "você não pode remover seu próprio acesso de administrador")
		return
	}
	if in.Username != nil {
		name := strings.ToLower(strings.TrimSpace(*in.Username))
		if name == u.Username {
			in.Username = nil
		} else if u.Protected {
			httpErr(w, http.StatusForbidden, "o usuário de um administrador geral não pode ser trocado")
			return
		} else if err := validateUsername(name); err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		} else {
			in.Username = &name
		}
	}
	if in.Email != nil {
		email, err := cleanEmail(*in.Email)
		if err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if taken, err := a.db.emailTaken(email, id); err != nil {
			internalErr(w, err)
			return
		} else if taken {
			httpErr(w, http.StatusConflict, "esse e-mail já está em outra conta")
			return
		}
		in.Email = &email
	}
	if in.Password != nil {
		if err := validatePassword(*in.Password); err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	if in.DisplayName != nil {
		if _, err := cleanName(*in.DisplayName, 32); err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	if in.Username != nil {
		if err := a.db.setUserFlag(id, "username", *in.Username); errors.Is(err, errConflict) {
			httpErr(w, http.StatusConflict, "esse usuário já existe")
			return
		} else if err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.Email != nil {
		if err := a.db.setUserFlag(id, "email", *in.Email); err != nil {
			internalErr(w, err)
			return
		}
	}

	if in.Approve {
		if err := a.db.setUserFlag(id, "pending", false); err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.DisplayName != nil {
		name, err := cleanName(*in.DisplayName, 32)
		if err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if err := a.db.setUserFlag(id, "display_name", name); err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.Password != nil {
		if err := validatePassword(*in.Password); err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		if err := a.db.setPassword(id, *in.Password, in.Temporary == nil || *in.Temporary); err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.IsAdmin != nil {
		if err := a.db.setUserFlag(id, "is_admin", *in.IsAdmin); err != nil {
			internalErr(w, err)
			return
		}
	}
	if in.Disabled != nil {
		if err := a.db.setUserFlag(id, "disabled", *in.Disabled); err != nil {
			internalErr(w, err)
			return
		}
		if *in.Disabled {
			_ = a.db.deleteUserSessions(id)
			a.kickEverywhere(u)
		}
	}
	u, err = a.db.userByID(id)
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (a *App) adminDeleteUser(w http.ResponseWriter, r *http.Request, me *User) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if id == me.ID {
		httpErr(w, http.StatusBadRequest, "você não pode apagar a própria conta")
		return
	}
	u, err := a.db.userByID(id)
	if errors.Is(err, errNotFound) {
		httpErr(w, http.StatusNotFound, "usuário não encontrado")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	if u.Protected {
		httpErr(w, http.StatusForbidden, "administradores gerais não podem ser apagados")
		return
	}
	if err := a.db.deleteUser(id); err != nil {
		internalErr(w, err)
		return
	}
	a.kickEverywhere(u)
	w.WriteHeader(http.StatusNoContent)
}

// kickEverywhere disconnects a user from every voice room, in the background
// so the admin request doesn't wait on LiveKit.
func (a *App) kickEverywhere(u *User) {
	chs, err := a.db.listChannels()
	if err != nil {
		return
	}
	ident := identityOf(u)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		for i := range chs {
			a.lk.kick(ctx, roomName(&chs[i]), ident)
		}
	}()
}

// downloadable reports whether name is a plain installer file name.
func downloadable(name string) bool {
	if name == "" || strings.HasPrefix(name, ".") || strings.ContainsAny(name, `/\"`) || filepath.Base(name) != name {
		return false
	}
	switch strings.ToLower(filepath.Ext(name)) {
	case ".gz": // PC Control for Linux (.tar.gz)
		return strings.HasSuffix(strings.ToLower(name), ".tar.gz")
	case ".exe", ".msi", ".rpm", ".deb", ".appimage", ".apk", ".dmg":
		return true
	case ".blockmap": // the desktop app's updater downloads only the changed blocks
		return true
	case ".yml": // updater manifests (latest.yml, latest-linux.yml), nothing else
		return strings.HasPrefix(name, "latest")
	}
	return false
}
