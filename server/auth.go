package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"math/big"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const bcryptCost = 12

// Compared against when the username does not exist, so a failed lookup
// takes as long as a wrong password and does not reveal which usernames exist.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("opencall-dummy-password"), bcryptCost)

func hashPassword(p string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(p), bcryptCost)
	return string(h), err
}

func checkPassword(hash, p string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(p)) == nil
}

func validatePassword(p string) error {
	if utf8.RuneCountInString(p) < 8 {
		return errors.New("a senha precisa ter pelo menos 8 caracteres")
	}
	if len(p) > 72 {
		return errors.New("a senha pode ter no máximo 72 bytes")
	}
	return nil
}

var usernameRe = regexp.MustCompile(`^[a-zA-Z0-9_.-]{3,32}$`)

// cleanEmail accepts an empty e-mail (none) or one plain address.
func cleanEmail(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return "", nil
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || len(s) > 254 || !strings.Contains(s[strings.LastIndex(s, "@"):], ".") {
		return "", errors.New("e-mail inválido")
	}
	return s, nil
}

func validateUsername(u string) error {
	if !usernameRe.MatchString(u) {
		return errors.New("usuário deve ter 3 a 32 caracteres: letras, números, _ . -")
	}
	return nil
}

func cleanName(s string, max int) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" || utf8.RuneCountInString(s) > max {
		return "", errors.New("nome deve ter entre 1 e " + itoa(max) + " caracteres")
	}
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return "", errors.New("nome contém caracteres inválidos")
		}
	}
	return s, nil
}

func itoa(n int) string { return strconv.Itoa(n) }

func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func hashToken(t string) string {
	s := sha256.Sum256([]byte(t))
	return hex.EncodeToString(s[:])
}

func randomPassword(n int) string {
	const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, n)
	for i := range b {
		k, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		if err != nil {
			panic(err)
		}
		b[i] = alphabet[k.Int64()]
	}
	return string(b)
}

// ---- login throttling ----

const (
	maxFails  = 8
	failWin   = 15 * time.Minute
	blockTime = 15 * time.Minute
)

type attempt struct {
	fails        int
	first        time.Time
	blockedUntil time.Time
}

type limiter struct {
	mu sync.Mutex
	m  map[string]*attempt
}

func newLimiter() *limiter { return &limiter{m: map[string]*attempt{}} }

func (l *limiter) blocked(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	a := l.m[key]
	return a != nil && time.Now().Before(a.blockedUntil)
}

func (l *limiter) fail(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	a := l.m[key]
	if a == nil || now.Sub(a.first) > failWin {
		a = &attempt{first: now}
		l.m[key] = a
	}
	a.fails++
	if a.fails >= maxFails {
		a.blockedUntil = now.Add(blockTime)
		a.fails = 0
		a.first = now
	}
}

func (l *limiter) reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.m, key)
}

func (l *limiter) gc() {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	for k, a := range l.m {
		if now.After(a.blockedUntil) && now.Sub(a.first) > failWin {
			delete(l.m, k)
		}
	}
}

// replacedSessions remembers, for a day, sessions ended because the account
// signed in somewhere else, so that device hears why instead of "expired".
type replacedSessions struct {
	mu sync.Mutex
	m  map[string]time.Time
}

func (r *replacedSessions) add(hashes []string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	for h, at := range r.m {
		if now.Sub(at) > 24*time.Hour {
			delete(r.m, h)
		}
	}
	for _, h := range hashes {
		r.m[h] = now
	}
}

func (r *replacedSessions) has(hash string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	at, ok := r.m[hash]
	return ok && time.Since(at) < 24*time.Hour
}
