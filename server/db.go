package main

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS users(
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  disabled      INTEGER NOT NULL DEFAULT 0,
  protected     INTEGER NOT NULL DEFAULT 0,
  must_change   INTEGER NOT NULL DEFAULT 0,
  pending       INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_login    INTEGER
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS channels(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  position   INTEGER NOT NULL DEFAULT 0,
  owner_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
`

const sessionTTL = 30 * 24 * time.Hour

var (
	errNotFound = errors.New("não encontrado")
	errConflict = errors.New("já existe")
)

type DB struct{ *sql.DB }

type User struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Email       string `json:"email"`
	IsAdmin     bool   `json:"is_admin"`
	Disabled    bool   `json:"disabled"`
	Protected   bool   `json:"protected"`
	MustChange  bool   `json:"must_change_password"`
	Pending     bool   `json:"pending"`
	CreatedAt   int64  `json:"created_at"`
	LastLogin   *int64 `json:"last_login"`
	hash        string
}

type Channel struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Position  int64  `json:"position"`
	OwnerID   *int64 `json:"owner_id"`
	OwnerName string `json:"owner_name"`
	Permanent bool   `json:"permanent"`
	AFK       bool   `json:"afk"`
	// Locked rooms ask for a password (bcrypt in pass) from everyone but the owner and admins.
	Locked bool `json:"locked"`
	pass   string
}

func openDB(path string) (*DB, error) {
	d, err := sql.Open("sqlite", "file:"+path+"?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	d.SetMaxOpenConns(1)
	if _, err := d.Exec(schema + resetSchema); err != nil {
		return nil, err
	}
	// Columns added after the first release; "duplicate column" means already migrated.
	for _, m := range []string{
		"ALTER TABLE users ADD COLUMN protected INTEGER NOT NULL DEFAULT 0",
		"ALTER TABLE channels ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE",
		// Accounts that never logged in when this column appeared must pick their own password.
		"ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0; UPDATE users SET must_change=1 WHERE last_login IS NULL",
		// Self-service access requests wait for an admin's approval.
		"ALTER TABLE users ADD COLUMN pending INTEGER NOT NULL DEFAULT 0",
		// The fixed room (GERAL); every other room disappears once empty.
		"ALTER TABLE channels ADD COLUMN permanent INTEGER NOT NULL DEFAULT 0",
		// The away room: fixed, and nobody can talk or share there.
		"ALTER TABLE channels ADD COLUMN afk INTEGER NOT NULL DEFAULT 0",
		// Optional e-mail, unique when set.
		"ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''",
		"CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email COLLATE NOCASE) WHERE email <> ''",
		// Optional room password (bcrypt); empty = open.
		"ALTER TABLE channels ADD COLUMN password TEXT NOT NULL DEFAULT ''",
		// Admin panel sessions live beside the app's single session.
		"ALTER TABLE sessions ADD COLUMN panel INTEGER NOT NULL DEFAULT 0",
	} {
		if _, err := d.Exec(m); err != nil && !strings.Contains(err.Error(), "duplicate column") {
			return nil, err
		}
	}
	return &DB{d}, nil
}

func isUnique(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}

const userCols = "id, username, display_name, email, password_hash, is_admin, disabled, protected, must_change, pending, created_at, last_login"

type scanner interface{ Scan(...any) error }

func scanUser(s scanner) (*User, error) {
	var u User
	var last sql.NullInt64
	if err := s.Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.hash, &u.IsAdmin, &u.Disabled, &u.Protected, &u.MustChange, &u.Pending, &u.CreatedAt, &last); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errNotFound
		}
		return nil, err
	}
	if last.Valid {
		u.LastLogin = &last.Int64
	}
	return &u, nil
}

func (d *DB) countUsers() (int, error) {
	var n int
	err := d.QueryRow("SELECT COUNT(*) FROM users").Scan(&n)
	return n, err
}

func (d *DB) countActiveAdmins() (int, error) {
	var n int
	err := d.QueryRow("SELECT COUNT(*) FROM users WHERE is_admin=1 AND disabled=0").Scan(&n)
	return n, err
}

func (d *DB) userByName(name string) (*User, error) {
	return scanUser(d.QueryRow("SELECT "+userCols+" FROM users WHERE username=?", name))
}

func (d *DB) userByID(id int64) (*User, error) {
	return scanUser(d.QueryRow("SELECT "+userCols+" FROM users WHERE id=?", id))
}

func (d *DB) listUsers() ([]*User, error) {
	rows, err := d.Query("SELECT " + userCols + " FROM users ORDER BY username")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (d *DB) createUser(username, display, password string, admin bool) (*User, error) {
	h, err := hashPassword(password)
	if err != nil {
		return nil, err
	}
	res, err := d.Exec("INSERT INTO users(username, display_name, password_hash, is_admin, must_change, created_at) VALUES(?,?,?,?,1,?)",
		username, display, h, admin, time.Now().Unix())
	if isUnique(err) {
		return nil, errConflict
	}
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return d.userByID(id)
}

// createRequest stores an access request: the person's own password, no admin
// rights, unusable until approved.
func (d *DB) createRequest(username, display, password string) (*User, error) {
	h, err := hashPassword(password)
	if err != nil {
		return nil, err
	}
	res, err := d.Exec("INSERT INTO users(username, display_name, password_hash, pending, created_at) VALUES(?,?,?,1,?)",
		username, display, h, time.Now().Unix())
	if isUnique(err) {
		return nil, errConflict
	}
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return d.userByID(id)
}

func (d *DB) countPending() (int, error) {
	var n int
	err := d.QueryRow("SELECT COUNT(*) FROM users WHERE pending=1").Scan(&n)
	return n, err
}

func (d *DB) upsertAdmin(username, password string) error {
	u, err := d.userByName(username)
	if errors.Is(err, errNotFound) {
		u, err := d.createUser(username, username, password, true)
		if err != nil {
			return err
		}
		return d.setUserFlag(u.ID, "protected", true)
	}
	if err != nil {
		return err
	}
	if err := d.setPassword(u.ID, password, true); err != nil {
		return err
	}
	_, err = d.Exec("UPDATE users SET is_admin=1, disabled=0, protected=1, pending=0 WHERE id=?", u.ID)
	return err
}

// setPassword replaces the password and ends every session. temporary marks a
// password set by someone else, which the user must replace on next login.
func (d *DB) setPassword(id int64, password string, temporary bool) error {
	h, err := hashPassword(password)
	if err != nil {
		return err
	}
	if _, err := d.Exec("UPDATE users SET password_hash=?, must_change=? WHERE id=?", h, temporary, id); err != nil {
		return err
	}
	return d.deleteUserSessions(id)
}

func (d *DB) setUserFlag(id int64, col string, v any) error {
	switch col {
	case "username", "email", "display_name", "is_admin", "disabled", "protected", "must_change", "pending", "last_login":
	default:
		return errors.New("coluna inválida")
	}
	_, err := d.Exec("UPDATE users SET "+col+"=? WHERE id=?", v, id)
	if isUnique(err) {
		return errConflict
	}
	return err
}

func (d *DB) deleteUser(id int64) error {
	res, err := d.Exec("DELETE FROM users WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

// ---- sessions ----

func (d *DB) createSession(userID int64, ua string) (string, error) {
	tok := randomToken()
	now := time.Now()
	if len(ua) > 200 {
		ua = ua[:200]
	}
	_, err := d.Exec("INSERT INTO sessions(token_hash, user_id, created_at, expires_at, user_agent) VALUES(?,?,?,?,?)",
		hashToken(tok), userID, now.Unix(), now.Add(sessionTTL).Unix(), ua)
	return tok, err
}

func (d *DB) userBySession(tok string) (*User, error) {
	return scanUser(d.QueryRow(
		"SELECT u.id, u.username, u.display_name, u.email, u.password_hash, u.is_admin, u.disabled, u.protected, u.must_change, u.pending, u.created_at, u.last_login "+
			"FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0",
		hashToken(tok), time.Now().Unix()))
}

func (d *DB) deleteSession(tok string) error {
	_, err := d.Exec("DELETE FROM sessions WHERE token_hash=?", hashToken(tok))
	return err
}

// replaceAppSessions ends the user's other app sessions (one place at a time)
// and returns their token hashes, so those devices can be told why.
func (d *DB) replaceAppSessions(id int64) ([]string, error) {
	rows, err := d.Query("SELECT token_hash FROM sessions WHERE user_id=? AND panel=0", id)
	if err != nil {
		return nil, err
	}
	var hashes []string
	for rows.Next() {
		var h string
		if err := rows.Scan(&h); err != nil {
			rows.Close()
			return nil, err
		}
		hashes = append(hashes, h)
	}
	rows.Close()
	if _, err := d.Exec("DELETE FROM sessions WHERE user_id=? AND panel=0", id); err != nil {
		return nil, err
	}
	return hashes, nil
}

func (d *DB) markPanelSession(tok string) error {
	_, err := d.Exec("UPDATE sessions SET panel=1 WHERE token_hash=?", hashToken(tok))
	return err
}

func (d *DB) deleteUserSessions(id int64) error {
	_, err := d.Exec("DELETE FROM sessions WHERE user_id=?", id)
	return err
}

func (d *DB) purgeExpiredSessions() {
	_, _ = d.Exec("DELETE FROM sessions WHERE expires_at<=?", time.Now().Unix())
}

// ---- channels ----

const channelSelect = "SELECT c.id, c.name, c.position, c.owner_id, COALESCE(u.display_name, ''), c.permanent, c.afk, c.password FROM channels c LEFT JOIN users u ON u.id=c.owner_id "

func scanChannel(s scanner) (*Channel, error) {
	var c Channel
	var owner sql.NullInt64
	if err := s.Scan(&c.ID, &c.Name, &c.Position, &owner, &c.OwnerName, &c.Permanent, &c.AFK, &c.pass); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errNotFound
		}
		return nil, err
	}
	if owner.Valid {
		c.OwnerID = &owner.Int64
	}
	c.Locked = c.pass != ""
	return &c, nil
}

func (d *DB) listChannels() ([]Channel, error) {
	rows, err := d.Query(channelSelect + "ORDER BY c.position, c.id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Channel{}
	for rows.Next() {
		c, err := scanChannel(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (d *DB) channelByID(id int64) (*Channel, error) {
	return scanChannel(d.QueryRow(channelSelect+"WHERE c.id=?", id))
}

// The rooms that always exist: the lobby, and the away room people go to when
// they leave a call.
const (
	LobbyName = "GERAL"
	AFKName   = "Lobby" // was "AFK - Ausente"
)

// ensureFixedRooms creates the lobby and the away room when missing, and
// returns the away room's id.
func (d *DB) ensureFixedRooms() (int64, error) {
	if err := d.ensureLobby(); err != nil {
		return 0, err
	}
	var id int64
	err := d.QueryRow("SELECT id FROM channels WHERE afk=1").Scan(&id)
	if err == nil {
		// The away room is the Lobby now: everyone arrives there, muted.
		if _, err := d.Exec("UPDATE channels SET name=? WHERE id=? AND name<>? COLLATE BINARY", AFKName, id, AFKName); err != nil && !isUnique(err) {
			return 0, err
		}
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return id, err
	}
	err = d.QueryRow("SELECT id FROM channels WHERE name=? COLLATE NOCASE", AFKName).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		res, err := d.Exec("INSERT INTO channels(name, position, owner_id, created_at, permanent, afk) VALUES(?, 1000000, NULL, ?, 1, 1)", AFKName, time.Now().Unix())
		if err != nil {
			return 0, err
		}
		return res.LastInsertId()
	}
	if err != nil {
		return 0, err
	}
	_, err = d.Exec("UPDATE channels SET owner_id=NULL, position=1000000, permanent=1, afk=1 WHERE id=?", id)
	return id, err
}

// ensureLobby makes sure the fixed room exists: the old default room (no owner,
// first created) becomes it, or it is created.
func (d *DB) ensureLobby() error {
	var n int
	if err := d.QueryRow("SELECT COUNT(*) FROM channels WHERE permanent=1 AND afk=0").Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		// The fixed room is not editable: it always carries this name
		// (it was "Lobby 01", then "Geral").
		if _, err := d.Exec("UPDATE channels SET name=? WHERE permanent=1 AND afk=0 AND name<>? COLLATE BINARY", LobbyName, LobbyName); err != nil && !isUnique(err) {
			return err
		}
		return nil
	}
	var id int64
	err := d.QueryRow("SELECT id FROM channels WHERE name=? COLLATE NOCASE", LobbyName).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		err = d.QueryRow("SELECT id FROM channels WHERE owner_id IS NULL AND afk=0 ORDER BY id LIMIT 1").Scan(&id)
	}
	if errors.Is(err, sql.ErrNoRows) {
		_, err = d.Exec("INSERT INTO channels(name, position, owner_id, created_at, permanent) VALUES(?, 0, NULL, ?, 1)", LobbyName, time.Now().Unix())
		return err
	}
	if err != nil {
		return err
	}
	_, err = d.Exec("UPDATE channels SET name=?, owner_id=NULL, position=0, permanent=1 WHERE id=?", LobbyName, id)
	return err
}

func (d *DB) countChannelsOwnedBy(uid int64) (int, error) {
	var n int
	err := d.QueryRow("SELECT COUNT(*) FROM channels WHERE owner_id=?", uid).Scan(&n)
	return n, err
}

// createChannel with owner nil makes a permanent channel owned by no one.
// passHash is the bcrypt of the room password, or "" for an open room.
func (d *DB) createChannel(name string, owner *int64, passHash string) (*Channel, error) {
	res, err := d.Exec("INSERT INTO channels(name, position, owner_id, created_at, password) VALUES(?, (SELECT COALESCE(MAX(position),0)+1 FROM channels), ?, ?, ?)",
		name, owner, time.Now().Unix(), passHash)
	if isUnique(err) {
		return nil, errConflict
	}
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return d.channelByID(id)
}

func (d *DB) updateChannel(id int64, name *string, pos *int64) error {
	if name != nil {
		if _, err := d.Exec("UPDATE channels SET name=? WHERE id=?", *name, id); err != nil {
			if isUnique(err) {
				return errConflict
			}
			return err
		}
	}
	if pos != nil {
		if _, err := d.Exec("UPDATE channels SET position=? WHERE id=?", *pos, id); err != nil {
			return err
		}
	}
	return nil
}

func (d *DB) deleteChannel(id int64) error {
	res, err := d.Exec("DELETE FROM channels WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

// emailTaken reports whether another account (not id) already uses the e-mail.
func (d *DB) emailTaken(email string, id int64) (bool, error) {
	if email == "" {
		return false, nil
	}
	var n int
	err := d.QueryRow("SELECT COUNT(*) FROM users WHERE email=? COLLATE NOCASE AND id<>?", email, id).Scan(&n)
	return n > 0, err
}
