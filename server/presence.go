package main

import (
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// A user counts as online while their app keeps calling the API (it polls
// every few seconds, slower in the background) or while they are in a room.
const onlineWindow = 45 * time.Second

type presence struct {
	mu   sync.Mutex
	seen map[int64]time.Time
}

func newPresence() *presence { return &presence{seen: map[int64]time.Time{}} }

func (p *presence) touch(id int64) {
	p.mu.Lock()
	p.seen[id] = time.Now()
	p.mu.Unlock()
}

func (p *presence) forget(id int64) {
	p.mu.Lock()
	delete(p.seen, id)
	p.mu.Unlock()
}

func (p *presence) online(id int64) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	t, ok := p.seen[id]
	return ok && time.Since(t) < onlineWindow
}

type memberOut struct {
	ID          int64  `json:"id"`
	Identity    string `json:"identity"`
	DisplayName string `json:"display_name"`
	IsAdmin     bool   `json:"is_admin"`
	Online      bool   `json:"online"`
	ChannelID   int64  `json:"channel_id,omitempty"`
	ChannelName string `json:"channel_name,omitempty"`
}

// state is what the app polls: rooms with participants plus the member list.
func (a *App) state(w http.ResponseWriter, r *http.Request, u *User) {
	chs, users, parts, err := a.snapshot(r)
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"channels": a.buildChannels(u, chs, users, parts),
		"members":  a.buildMembers(chs, users, parts),
	})
}

func (a *App) buildMembers(chs []Channel, users []*User, parts [][]Participant) []memberOut {
	where := map[string]*Channel{}
	for i := range chs {
		for _, p := range parts[i] {
			where[p.Identity] = &chs[i]
		}
	}
	out := []memberOut{}
	for _, x := range users {
		if x.Disabled || x.Pending {
			continue
		}
		ident := identityOf(x)
		m := memberOut{ID: x.ID, Identity: ident, DisplayName: x.DisplayName, IsAdmin: x.IsAdmin}
		if c := where[ident]; c != nil {
			m.Online, m.ChannelID, m.ChannelName = true, c.ID, c.Name
		} else {
			m.Online = a.presence.online(x.ID)
		}
		out = append(out, m)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Online != out[j].Online {
			return out[i].Online
		}
		return strings.ToLower(out[i].DisplayName) < strings.ToLower(out[j].DisplayName)
	})
	return out
}
