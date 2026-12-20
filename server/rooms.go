package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	maxRoomsPerUser = 1
	// A fresh claim counts as live this long even before the track appears,
	// so the claimer has time to pick a screen in the browser dialog.
	claimGrace = 30 * time.Second
)

type screenLock struct {
	identity string
	since    time.Time
}

// moderation is in-memory room state: who holds each room's single screen
// slot and who is server-muted. It is rebuilt from scratch on restart.
type moderation struct {
	mu     sync.Mutex
	screen map[string]screenLock // room -> holder
	muted  map[string]bool       // identity -> muted by an admin
	// afkRoom is the away room: nobody may talk or share there.
	afkRoom string
	// watching: identity -> room whose live they have open. Only counts while
	// they are still in that room.
	watching map[string]string
	// deaf: identity -> has turned their sound off, so others see it.
	deaf map[string]bool
	// invited: identity -> room an admin just moved them to; lets them past a
	// room password once.
	invited map[string]invite
}

type invite struct {
	room string
	at   time.Time
}

// inviteTTL is how long a move by an admin opens a locked room for that person.
const inviteTTL = 2 * time.Minute

func newModeration() *moderation {
	return &moderation{screen: map[string]screenLock{}, muted: map[string]bool{}, watching: map[string]string{}, deaf: map[string]bool{}, invited: map[string]invite{}}
}

// sourcesLocked lists what identity may publish in room. Caller holds m.mu.
func (m *moderation) sourcesLocked(identity, room string) []string {
	var s []string
	if room == m.afkRoom {
		return s
	}
	if !m.muted[identity] {
		s = append(s, "MICROPHONE")
	}
	if l, ok := m.screen[room]; ok && l.identity == identity {
		s = append(s, "SCREEN_SHARE", "SCREEN_SHARE_AUDIO")
	}
	return s
}

func (m *moderation) sources(identity, room string) []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sourcesLocked(identity, room)
}

// ---- helpers ----

var identityRe = regexp.MustCompile(`^u[0-9]{1,18}$`)

func userIDFromIdentity(ident string) int64 {
	id, _ := strconv.ParseInt(strings.TrimPrefix(ident, "u"), 10, 64)
	return id
}

func canManage(u *User, c *Channel) bool {
	return u.IsAdmin || (c.OwnerID != nil && *c.OwnerID == u.ID)
}

func findPart(parts []Participant, ident string) (Participant, bool) {
	for _, p := range parts {
		if p.Identity == ident {
			return p, true
		}
	}
	return Participant{}, false
}

// loadChannel reads {id} from the path and writes the error response itself.
func (a *App) loadChannel(w http.ResponseWriter, r *http.Request) (*Channel, bool) {
	id, ok := pathID(w, r)
	if !ok {
		return nil, false
	}
	ch, err := a.db.channelByID(id)
	if errors.Is(err, errNotFound) {
		httpErr(w, http.StatusNotFound, "sala não encontrada")
		return nil, false
	}
	if err != nil {
		internalErr(w, err)
		return nil, false
	}
	return ch, true
}

// targetIn decodes {"identity": ...} plus extra fields and checks the target is in the room.
func (a *App) targetIn(w http.ResponseWriter, r *http.Request, room, ident string) (Participant, bool) {
	if !identityRe.MatchString(ident) {
		httpErr(w, http.StatusBadRequest, "participante inválido")
		return Participant{}, false
	}
	p, ok := findPart(a.lk.participantsMaxAge(r.Context(), room, 0), ident)
	if !ok {
		httpErr(w, http.StatusNotFound, "essa pessoa não está na sala")
		return Participant{}, false
	}
	return p, true
}

// ---- listing & CRUD ----

type participantOut struct {
	Participant
	ServerMuted bool `json:"server_muted"`
	IsAdmin     bool `json:"is_admin"`
	Watching    bool `json:"watching"`
	Deaf        bool `json:"deaf"`
}

type channelOut struct {
	Channel
	CanManage    bool             `json:"can_manage"`
	Streamer     string           `json:"streamer"`
	Participants []participantOut `json:"participants"`
}

func (a *App) channels(w http.ResponseWriter, r *http.Request, u *User) {
	chs, users, parts, err := a.snapshot(r)
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, a.buildChannels(u, chs, users, parts))
}

// snapshot loads channels, users and each room's participants (cached briefly).
func (a *App) snapshot(r *http.Request) ([]Channel, []*User, [][]Participant, error) {
	chs, err := a.db.listChannels()
	if err != nil {
		return nil, nil, nil, err
	}
	users, err := a.db.listUsers()
	if err != nil {
		return nil, nil, nil, err
	}
	parts := make([][]Participant, len(chs))
	var wg sync.WaitGroup
	for i := range chs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			parts[i] = a.lk.participants(r.Context(), roomName(&chs[i]))
		}(i)
	}
	wg.Wait()
	return chs, users, parts, nil
}

func (a *App) buildChannels(u *User, chs []Channel, users []*User, parts [][]Participant) []channelOut {
	admins := map[string]bool{}
	for _, x := range users {
		admins[identityOf(x)] = x.IsAdmin
	}
	a.mod.mu.Lock()
	defer a.mod.mu.Unlock()
	out := make([]channelOut, len(chs))
	for i := range chs {
		c := channelOut{Channel: chs[i], CanManage: canManage(u, &chs[i]), Participants: []participantOut{}}
		room := roomName(&chs[i])
		for _, p := range parts[i] {
			if p.Streaming {
				c.Streamer = p.Identity
			}
			c.Participants = append(c.Participants, participantOut{
				Participant: p, ServerMuted: a.mod.muted[p.Identity], IsAdmin: admins[p.Identity],
				Watching: a.mod.watching[p.Identity] == room,
				Deaf:     a.mod.deaf[p.Identity],
			})
		}
		out[i] = c
	}
	return out
}

func (a *App) createChannel(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	name, err := cleanName(in.Name, 40)
	if err != nil {
		httpErr(w, http.StatusBadRequest, err.Error())
		return
	}
	passHash := ""
	if in.Password != "" {
		if len(in.Password) > 72 {
			httpErr(w, http.StatusBadRequest, "a senha da sala pode ter no máximo 72 caracteres")
			return
		}
		if passHash, err = hashPassword(in.Password); err != nil {
			internalErr(w, err)
			return
		}
	}
	n, err := a.db.countChannelsOwnedBy(u.ID)
	if err != nil {
		internalErr(w, err)
		return
	}
	if n >= maxRoomsPerUser {
		httpErr(w, http.StatusForbidden, "você já tem uma sala aberta; ela some sozinha quando ficar vazia")
		return
	}
	c, err := a.db.createChannel(name, &u.ID, passHash)
	if errors.Is(err, errConflict) {
		httpErr(w, http.StatusConflict, "já existe uma sala com esse nome")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (a *App) updateChannel(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	var in struct {
		Name     *string `json:"name"`
		Position *int64  `json:"position"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !canManage(u, ch) || (in.Position != nil && !u.IsAdmin) {
		httpErr(w, http.StatusForbidden, "só o dono da sala ou um admin pode alterar")
		return
	}
	if ch.Permanent {
		httpErr(w, http.StatusForbidden, "as salas fixas não podem ser alteradas")
		return
	}
	if in.Name != nil {
		name, err := cleanName(*in.Name, 40)
		if err != nil {
			httpErr(w, http.StatusBadRequest, err.Error())
			return
		}
		in.Name = &name
	}
	err := a.db.updateChannel(ch.ID, in.Name, in.Position)
	if errors.Is(err, errConflict) {
		httpErr(w, http.StatusConflict, "já existe uma sala com esse nome")
		return
	}
	if err != nil {
		internalErr(w, err)
		return
	}
	ch, _ = a.db.channelByID(ch.ID)
	writeJSON(w, http.StatusOK, ch)
}

func (a *App) deleteChannel(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	if !canManage(u, ch) {
		httpErr(w, http.StatusForbidden, "só o dono da sala ou um admin pode apagar")
		return
	}
	if ch.Permanent {
		httpErr(w, http.StatusForbidden, "o "+ch.Name+" é a sala fixa e não pode ser apagado")
		return
	}
	if err := a.removeChannel(r.Context(), ch); err != nil {
		internalErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) join(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	me, room := identityOf(u), roomName(ch)
	if ch.Locked && !a.mayEnterLocked(w, r, u, ch, me, room) {
		return
	}

	// Joining a room drops any screen slot the user held elsewhere.
	a.mod.mu.Lock()
	delete(a.mod.watching, me)
	for rm, l := range a.mod.screen {
		if l.identity == me && rm != room {
			delete(a.mod.screen, rm)
		}
	}
	sources := a.mod.sourcesLocked(me, room)
	a.mod.mu.Unlock()

	tok, err := a.lk.joinToken(u, ch, sources)
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"url":          a.cfg.LKPublicURL,
		"token":        tok,
		"room":         room,
		"identity":     me,
		"server_muted": len(sources) == 0 || sources[0] != "MICROPHONE",
	})
}

// mayEnterLocked lets the owner, admins, people already inside (reconnecting),
// people an admin just moved there, and whoever knows the password into a
// locked room. Otherwise it answers 403 with need_password, which makes the
// app ask for it.
func (a *App) mayEnterLocked(w http.ResponseWriter, r *http.Request, u *User, ch *Channel, me, room string) bool {
	if canManage(u, ch) {
		return true
	}
	a.mod.mu.Lock()
	inv, ok := a.mod.invited[me]
	if ok && inv.room == room && time.Since(inv.at) < inviteTTL {
		delete(a.mod.invited, me)
		a.mod.mu.Unlock()
		return true
	}
	a.mod.mu.Unlock()
	if _, inside := findPart(a.lk.participantsMaxAge(r.Context(), room, 0), me); inside {
		return true
	}
	var in struct {
		Password string `json:"password"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) // the body is optional
	deny := func(code int, msg string) bool {
		writeJSON(w, code, map[string]any{"error": msg, "need_password": true})
		return false
	}
	if in.Password == "" {
		return deny(http.StatusForbidden, "essa sala tem senha")
	}
	key := "room:" + me
	if a.lim.blocked(key) {
		return deny(http.StatusTooManyRequests, "muitas tentativas; espere alguns minutos")
	}
	if !checkPassword(ch.pass, in.Password) {
		a.lim.fail(key)
		return deny(http.StatusForbidden, "senha da sala incorreta")
	}
	a.lim.reset(key)
	return true
}

// ---- screen sharing: one per room, first come first served ----

func (a *App) claimScreen(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	if ch.AFK {
		httpErr(w, http.StatusForbidden, "na sala "+ch.Name+" não dá para transmitir")
		return
	}
	me, room := identityOf(u), roomName(ch)
	parts := a.lk.participantsMaxAge(r.Context(), room, 0)
	if _, in := findPart(parts, me); !in {
		httpErr(w, http.StatusConflict, "entre na sala antes de transmitir")
		return
	}

	a.mod.mu.Lock()
	defer a.mod.mu.Unlock()

	busy := func(ident string) {
		p, _ := findPart(parts, ident)
		name := p.Name
		if name == "" {
			name = "Outra pessoa"
		}
		httpErr(w, http.StatusConflict, name+" já está transmitindo a tela nesta sala")
	}
	// Someone publishing a screen without holding the slot (e.g. server restarted) still wins.
	for _, p := range parts {
		if p.Streaming && p.Identity != me {
			if l, ok := a.mod.screen[room]; !ok || l.identity != p.Identity {
				a.mod.screen[room] = screenLock{identity: p.Identity, since: time.Now()}
			}
			busy(p.Identity)
			return
		}
	}
	if l, ok := a.mod.screen[room]; ok && l.identity != me {
		if _, present := findPart(parts, l.identity); present && time.Since(l.since) < claimGrace {
			busy(l.identity)
			return
		}
		// Stale slot: holder left or never started. Take it and make sure they can't publish.
		delete(a.mod.screen, room)
		if _, present := findPart(parts, l.identity); present {
			_ = a.lk.updatePermission(r.Context(), room, l.identity, a.mod.sourcesLocked(l.identity, room))
		}
	}

	a.mod.screen[room] = screenLock{identity: me, since: time.Now()}
	if err := a.lk.updatePermission(r.Context(), room, me, a.mod.sourcesLocked(me, room)); err != nil {
		delete(a.mod.screen, room)
		internalErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) releaseScreen(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	me, room := identityOf(u), roomName(ch)
	a.mod.mu.Lock()
	defer a.mod.mu.Unlock()
	if l, ok := a.mod.screen[room]; ok && l.identity == me {
		delete(a.mod.screen, room)
		_ = a.lk.updatePermission(r.Context(), room, me, a.mod.sourcesLocked(me, room))
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- admin moderation ----

func (a *App) stopScreen(w http.ResponseWriter, r *http.Request, _ *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	room := roomName(ch)
	parts := a.lk.participantsMaxAge(r.Context(), room, 0)

	a.mod.mu.Lock()
	defer a.mod.mu.Unlock()
	targets := map[string]bool{}
	if l, ok := a.mod.screen[room]; ok {
		targets[l.identity] = true
	}
	for _, p := range parts {
		if p.Streaming {
			targets[p.Identity] = true
		}
	}
	delete(a.mod.screen, room)
	for ident := range targets {
		if _, present := findPart(parts, ident); !present {
			continue
		}
		// Revoking the source makes LiveKit unpublish the screen track immediately.
		_ = a.lk.updatePermission(r.Context(), room, ident, a.mod.sourcesLocked(ident, room))
		_ = a.lk.sendData(r.Context(), room, []string{ident}, map[string]any{"type": "screen_stopped"})
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) muteParticipant(w http.ResponseWriter, r *http.Request, _ *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	var in struct {
		Identity string `json:"identity"`
		Muted    bool   `json:"muted"`
	}
	if !decode(w, r, &in) {
		return
	}
	room := roomName(ch)
	if _, ok := a.targetIn(w, r, room, in.Identity); !ok {
		return
	}
	a.mod.mu.Lock()
	if in.Muted {
		a.mod.muted[in.Identity] = true
	} else {
		delete(a.mod.muted, in.Identity)
	}
	sources := a.mod.sourcesLocked(in.Identity, room)
	a.mod.mu.Unlock()

	if err := a.lk.updatePermission(r.Context(), room, in.Identity, sources); err != nil {
		internalErr(w, err)
		return
	}
	_ = a.lk.sendData(r.Context(), room, []string{in.Identity}, map[string]any{"type": "server_mute", "muted": in.Muted})
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) moveParticipant(w http.ResponseWriter, r *http.Request, _ *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	var in struct {
		Identity string `json:"identity"`
		To       int64  `json:"to"`
	}
	if !decode(w, r, &in) {
		return
	}
	dest, err := a.db.channelByID(in.To)
	if err != nil {
		httpErr(w, http.StatusNotFound, "sala de destino não encontrada")
		return
	}
	if dest.ID == ch.ID {
		httpErr(w, http.StatusBadRequest, "a pessoa já está nessa sala")
		return
	}
	room := roomName(ch)
	if _, ok := a.targetIn(w, r, room, in.Identity); !ok {
		return
	}
	// A room password does not stop an admin's move.
	a.mod.mu.Lock()
	a.mod.invited[in.Identity] = invite{room: roomName(dest), at: time.Now()}
	a.mod.mu.Unlock()
	// Self-hosted LiveKit has no MoveParticipant; the client switches rooms when told to.
	if err := a.lk.sendData(r.Context(), room, []string{in.Identity},
		map[string]any{"type": "move", "channel_id": dest.ID, "channel_name": dest.Name}); err != nil {
		internalErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) kickParticipant(w http.ResponseWriter, r *http.Request, _ *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	var in struct {
		Identity string `json:"identity"`
	}
	if !decode(w, r, &in) {
		return
	}
	room := roomName(ch)
	if _, ok := a.targetIn(w, r, room, in.Identity); !ok {
		return
	}
	_ = a.lk.sendData(r.Context(), room, []string{in.Identity}, map[string]any{"type": "kicked"})
	a.lk.kick(r.Context(), room, in.Identity)
	a.mod.mu.Lock()
	if l, ok := a.mod.screen[room]; ok && l.identity == in.Identity {
		delete(a.mod.screen, room)
	}
	a.mod.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

// wsOrigin turns the LiveKit URL into a CSP source for connect-src.
func wsOrigin(s string) string {
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

// setWatching records whether the user has the room's live open, so the
// others can see who is watching.
func (a *App) setWatching(w http.ResponseWriter, r *http.Request, u *User) {
	ch, ok := a.loadChannel(w, r)
	if !ok {
		return
	}
	var in struct {
		Watching bool `json:"watching"`
	}
	if !decode(w, r, &in) {
		return
	}
	me := identityOf(u)
	a.mod.mu.Lock()
	if in.Watching {
		a.mod.watching[me] = roomName(ch)
	} else if a.mod.watching[me] == roomName(ch) {
		delete(a.mod.watching, me)
	}
	a.mod.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

// setDeaf records whether the user has turned their sound off.
func (a *App) setDeaf(w http.ResponseWriter, r *http.Request, u *User) {
	var in struct {
		Deaf bool `json:"deaf"`
	}
	if !decode(w, r, &in) {
		return
	}
	me := identityOf(u)
	a.mod.mu.Lock()
	if in.Deaf {
		a.mod.deaf[me] = true
	} else {
		delete(a.mod.deaf, me)
	}
	a.mod.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}
