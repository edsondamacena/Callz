package main

// "Esqueceu a senha?" by e-mail: a one-time link, valid for 30 minutes, sent
// through an SMTP account (a Gmail with an app password, for example) set in
// /etc/opencall/opencall.env:
//
//	SMTP_HOST=smtp.gmail.com  SMTP_PORT=587  SMTP_USER=...  SMTP_PASS=...
//	SMTP_FROM="Callz <...>"  PUBLIC_URL=https://opencall.ddns.net
//
// Or through Brevo's HTTP API: BREVO_API_KEY=xkeysib-...  MAIL_FROM="Callz <...>"
//
// Without either, the site keeps telling people to ask an admin.

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"net/smtp"
	"strings"
	"time"
)

const resetTTL = 30 * time.Minute

const resetSchema = `
CREATE TABLE IF NOT EXISTS password_resets(
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);`

type mailer struct {
	host, port, user, pass, from string
	brevoKey                     string
}

func mailerFromEnv() *mailer {
	if k := env("BREVO_API_KEY", ""); k != "" {
		from := env("MAIL_FROM", env("SMTP_FROM", ""))
		if from == "" {
			log.Print("BREVO_API_KEY sem MAIL_FROM: e-mail desligado")
			return nil
		}
		return &mailer{host: "api.brevo.com", brevoKey: k, from: from}
	}
	m := &mailer{host: env("SMTP_HOST", ""), port: env("SMTP_PORT", "587"), user: env("SMTP_USER", ""), pass: env("SMTP_PASS", ""), from: env("SMTP_FROM", "")}
	if m.host == "" || m.user == "" || m.pass == "" {
		return nil
	}
	if m.from == "" {
		m.from = "Callz <" + m.user + ">"
	}
	return m
}

// splitFrom turns "Callz <a@b>" into ("Callz", "a@b").
func splitFrom(from string) (string, string) {
	if i := strings.LastIndex(from, "<"); i >= 0 {
		return strings.Trim(strings.TrimSpace(from[:i]), `"`), strings.Trim(from[i:], "<> ")
	}
	return "", strings.TrimSpace(from)
}

func (m *mailer) sendBrevo(to, subject, text, html string) error {
	name, addr := splitFrom(m.from)
	body, _ := json.Marshal(map[string]any{
		"sender":      map[string]string{"name": name, "email": addr},
		"to":          []map[string]string{{"email": to}},
		"subject":     subject,
		"htmlContent": html,
		"textContent": text,
	})
	req, _ := http.NewRequest("POST", "https://api.brevo.com/v3/smtp/email", bytes.NewReader(body))
	req.Header.Set("api-key", m.brevoKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	res, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		var e struct{ Message string }
		_ = json.NewDecoder(res.Body).Decode(&e)
		return fmt.Errorf("brevo %d: %s", res.StatusCode, e.Message)
	}
	return nil
}

func (m *mailer) send(to, subject, text, html string) error {
	if m.brevoKey != "" {
		return m.sendBrevo(to, subject, text, html)
	}
	addr := net.JoinHostPort(m.host, m.port)
	_, fromAddr := splitFrom(m.from)
	const b = "opencall-boundary-7f3a"
	msg := strings.Join([]string{
		"From: " + m.from,
		"To: " + to,
		"Subject: " + mime.QEncoding.Encode("utf-8", subject),
		"MIME-Version: 1.0",
		"Date: " + time.Now().Format(time.RFC1123Z),
		`Content-Type: multipart/alternative; boundary="` + b + `"`,
		"",
		"--" + b,
		"Content-Type: text/plain; charset=utf-8",
		"",
		text,
		"--" + b,
		"Content-Type: text/html; charset=utf-8",
		"",
		html,
		"--" + b + "--",
		"",
	}, "\r\n")
	auth := smtp.PlainAuth("", m.user, m.pass, m.host)
	if m.port == "465" { // implicit TLS
		conn, err := tls.Dial("tcp", addr, &tls.Config{ServerName: m.host})
		if err != nil {
			return err
		}
		c, err := smtp.NewClient(conn, m.host)
		if err != nil {
			return err
		}
		defer c.Close()
		if err := c.Auth(auth); err != nil {
			return err
		}
		if err := c.Mail(fromAddr); err != nil {
			return err
		}
		if err := c.Rcpt(to); err != nil {
			return err
		}
		w, err := c.Data()
		if err != nil {
			return err
		}
		if _, err := w.Write([]byte(msg)); err != nil {
			return err
		}
		if err := w.Close(); err != nil {
			return err
		}
		return c.Quit()
	}
	return smtp.SendMail(addr, auth, fromAddr, []string{to}, []byte(msg)) // STARTTLS on 587
}

func (d *DB) createReset(userID int64) (string, error) {
	tok := randomToken()
	_, _ = d.Exec("DELETE FROM password_resets WHERE user_id=? OR expires_at<=?", userID, time.Now().Unix())
	_, err := d.Exec("INSERT INTO password_resets(token_hash, user_id, expires_at) VALUES(?,?,?)", hashToken(tok), userID, time.Now().Add(resetTTL).Unix())
	return tok, err
}

// takeReset returns the user of a valid link and burns it.
func (d *DB) takeReset(tok string) (int64, error) {
	var id int64
	err := d.QueryRow("SELECT user_id FROM password_resets WHERE token_hash=? AND expires_at>?", hashToken(tok), time.Now().Unix()).Scan(&id)
	if err != nil {
		return 0, errNotFound
	}
	_, err = d.Exec("DELETE FROM password_resets WHERE user_id=?", id)
	return id, err
}

func (d *DB) userByLogin(login string) (*User, error) {
	login = strings.ToLower(strings.TrimSpace(login))
	if strings.Contains(login, "@") {
		return scanUser(d.QueryRow("SELECT "+userCols+" FROM users WHERE email=? COLLATE NOCASE AND email<>''", login))
	}
	return d.userByName(login)
}

// GET /api/password/options: whether e-mail resets are on (the login page asks).
func (a *App) passwordOptions(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"email_reset": a.mail != nil})
}

// POST /api/password/forgot {login}: the answer never says whether the account exists.
func (a *App) forgotPassword(w http.ResponseWriter, r *http.Request) {
	if a.mail == nil {
		httpErr(w, http.StatusServiceUnavailable, "a redefinição por e-mail ainda não está ativa; chame um administrador")
		return
	}
	var in struct {
		Login string `json:"login"`
	}
	if !decode(w, r, &in) {
		return
	}
	ipKey := "reset:" + a.clientIP(r)
	if a.lim.blocked(ipKey) {
		httpErr(w, http.StatusTooManyRequests, "muitas tentativas, aguarde alguns minutos")
		return
	}
	a.lim.fail(ipKey) // every request counts: at most a few links per IP per 15 min
	done := map[string]string{"message": "Se essa conta tiver um e-mail cadastrado, mandamos um link para ele. Confira também o spam."}
	u, err := a.db.userByLogin(in.Login)
	if err != nil || u.Disabled || u.Pending || u.Email == "" {
		why := "conta não encontrada"
		if err == nil {
			why = fmt.Sprintf("usuário %d sem e-mail, desativado ou pendente", u.ID)
		}
		log.Printf("esqueceu a senha: nada enviado (%s)", why)
		writeJSON(w, http.StatusOK, done)
		return
	}
	tok, err := a.db.createReset(u.ID)
	if err != nil {
		internalErr(w, err)
		return
	}
	link := strings.TrimRight(a.cfg.PublicURL, "/") + "/redefinir.html#" + tok
	go func(to, name, user string) {
		text := fmt.Sprintf("Oi, %s!\n\nAlguém pediu para redefinir a senha da conta \"%s\" no Callz.\n\nPara escolher uma senha nova, abra este link (vale por 30 minutos, uma vez só):\n%s\n\nSe não foi você, é só ignorar este e-mail: sua senha continua a mesma.\n", name, user, link)
		html := fmt.Sprintf(`<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
<h2 style="margin:0 0 12px;color:#2b8cff">Callz</h2>
<p>Oi, %s!</p><p>Alguém pediu para redefinir a senha da conta <b>%s</b> no Callz.</p>
<p style="margin:28px 0"><a href="%s" style="background:#2b8cff;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Redefinir senha</a></p>
<p style="color:#555;font-size:14px">O link vale por 30 minutos e funciona uma vez só. Se não foi você, é só ignorar este e-mail: sua senha continua a mesma.</p></div>`,
			htmlEsc(name), htmlEsc(user), link)
		if err := a.mail.send(to, "Redefinir sua senha do Callz", text, html); err != nil {
			log.Printf("e-mail de redefinição para o usuário %d: %v", u.ID, err)
		} else {
			log.Printf("e-mail de redefinição enviado para o usuário %d", u.ID)
		}
	}(u.Email, u.DisplayName, u.Username)
	writeJSON(w, http.StatusOK, done)
}

// POST /api/password/reset {token, new}
func (a *App) resetPassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token string `json:"token"`
		New   string `json:"new"`
	}
	if !decode(w, r, &in) {
		return
	}
	if err := validatePassword(in.New); err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	id, err := a.db.takeReset(in.Token)
	if errors.Is(err, errNotFound) {
		httpErr(w, http.StatusBadRequest, "este link já foi usado ou venceu; peça outro em \"Esqueceu a senha?\"")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	if err := a.db.setPassword(id, in.New, false); err != nil { // also ends every open session
		internalErr(w, err)
		return
	}
	u, _ := a.db.userByID(id)
	name := ""
	if u != nil {
		name = u.Username
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": name})
}

func htmlEsc(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
}
