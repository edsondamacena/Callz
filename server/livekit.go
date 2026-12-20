package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const joinTokenTTL = 6 * time.Hour

type LiveKit struct {
	key, secret, apiURL string
	http                *http.Client

	mu    sync.Mutex
	cache map[string]cachedRoom
}

type cachedRoom struct {
	at    time.Time
	parts []Participant
}

type Participant struct {
	Identity  string `json:"identity"`
	Name      string `json:"name"`
	Muted     bool   `json:"muted"`
	Streaming bool   `json:"streaming"`
}

func newLiveKit(cfg Config) *LiveKit {
	return &LiveKit{
		key:    cfg.LKKey,
		secret: cfg.LKSecret,
		apiURL: strings.TrimRight(cfg.LKAPIURL, "/"),
		http:   &http.Client{Timeout: 4 * time.Second},
		cache:  map[string]cachedRoom{},
	}
}

func roomName(c *Channel) string { return fmt.Sprintf("ch-%d", c.ID) }

func identityOf(u *User) string { return fmt.Sprintf("u%d", u.ID) }

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

// sign builds an HS256 LiveKit access token.
func (lk *LiveKit) sign(identity, name string, video map[string]any, ttl time.Duration) (string, error) {
	now := time.Now()
	claims := map[string]any{
		"iss":   lk.key,
		"nbf":   now.Add(-30 * time.Second).Unix(),
		"exp":   now.Add(ttl).Unix(),
		"video": video,
	}
	if identity != "" {
		claims["sub"] = identity
		claims["jti"] = identity
	}
	if name != "" {
		claims["name"] = name
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	signing := b64([]byte(`{"alg":"HS256","typ":"JWT"}`)) + "." + b64(payload)
	mac := hmac.New(sha256.New, []byte(lk.secret))
	mac.Write([]byte(signing))
	return signing + "." + b64(mac.Sum(nil)), nil
}

// joinToken grants only the sources the user may publish right now; screen
// sharing is granted later, per room, through updatePermission.
func (lk *LiveKit) joinToken(u *User, c *Channel, sources []string) (string, error) {
	video := map[string]any{
		"roomJoin":       true,
		"room":           roomName(c),
		"canSubscribe":   true,
		"canPublishData": false,
		// An empty source list means "any source" to LiveKit, so no sources must be canPublish=false.
		"canPublish":        len(sources) > 0,
		"canPublishSources": lower(sources),
	}
	return lk.sign(identityOf(u), u.DisplayName, video, joinTokenTTL)
}

func lower(in []string) []string {
	out := make([]string, len(in))
	for i, s := range in {
		out[i] = strings.ToLower(s)
	}
	return out
}

func (lk *LiveKit) updatePermission(ctx context.Context, room, identity string, sources []string) error {
	perm := map[string]any{
		"canSubscribe":      true,
		"canPublishData":    false,
		"canPublish":        len(sources) > 0,
		"canPublishSources": sources,
	}
	lk.invalidate(room)
	return lk.call(ctx, "UpdateParticipant", map[string]any{"roomAdmin": true, "room": room},
		map[string]any{"room": room, "identity": identity, "permission": perm}, nil)
}

// sendData delivers a control message from the server to specific participants.
func (lk *LiveKit) sendData(ctx context.Context, room string, to []string, msg any) error {
	b, _ := json.Marshal(msg)
	return lk.call(ctx, "SendData", map[string]any{"roomAdmin": true, "room": room}, map[string]any{
		"room": room, "data": base64.StdEncoding.EncodeToString(b), "kind": "RELIABLE",
		"destination_identities": to, "topic": "opencall",
	}, nil)
}

func (lk *LiveKit) invalidate(room string) {
	lk.mu.Lock()
	delete(lk.cache, room)
	lk.mu.Unlock()
}

func (lk *LiveKit) call(ctx context.Context, method string, video map[string]any, in, out any) error {
	tok, err := lk.sign("", "", video, time.Minute)
	if err != nil {
		return err
	}
	body, _ := json.Marshal(in)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, lk.apiURL+"/twirp/livekit.RoomService/"+method, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := lk.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("livekit %s: %d %s", method, resp.StatusCode, strings.TrimSpace(string(data)))
	}
	if out != nil {
		return json.Unmarshal(data, out)
	}
	return nil
}

// participants returns who is in a room, cached briefly so channel lists
// polled by every client don't hammer LiveKit. Errors yield an empty list.
func (lk *LiveKit) participants(ctx context.Context, room string) []Participant {
	return lk.participantsMaxAge(ctx, room, time.Second)
}

// participantsMaxAge with maxAge 0 always asks LiveKit; used where a stale
// answer could let two people share a screen at once.
func (lk *LiveKit) participantsMaxAge(ctx context.Context, room string, maxAge time.Duration) []Participant {
	lk.mu.Lock()
	if c, ok := lk.cache[room]; ok && time.Since(c.at) < maxAge {
		lk.mu.Unlock()
		return c.parts
	}
	lk.mu.Unlock()

	var resp struct {
		Participants []struct {
			Identity string `json:"identity"`
			Name     string `json:"name"`
			Tracks   []struct {
				Source string `json:"source"`
				Muted  bool   `json:"muted"`
			} `json:"tracks"`
		} `json:"participants"`
	}
	parts := []Participant{}
	if err := lk.call(ctx, "ListParticipants", map[string]any{"roomAdmin": true, "room": room}, map[string]string{"room": room}, &resp); err == nil {
		for _, p := range resp.Participants {
			out := Participant{Identity: p.Identity, Name: p.Name, Muted: true}
			for _, t := range p.Tracks {
				switch t.Source {
				case "MICROPHONE":
					out.Muted = t.Muted
				case "SCREEN_SHARE":
					out.Streaming = true
				}
			}
			parts = append(parts, out)
		}
	}
	lk.mu.Lock()
	lk.cache[room] = cachedRoom{at: time.Now(), parts: parts}
	lk.mu.Unlock()
	return parts
}

// countParticipants asks LiveKit directly; unlike participants() it reports
// errors, so "can't tell" is never mistaken for "empty".
func (lk *LiveKit) countParticipants(ctx context.Context, room string) (int, error) {
	var resp struct {
		Participants []json.RawMessage `json:"participants"`
	}
	if err := lk.call(ctx, "ListParticipants", map[string]any{"roomAdmin": true, "room": room}, map[string]string{"room": room}, &resp); err != nil {
		// LiveKit forgets a room shortly after the last person leaves.
		if strings.Contains(err.Error(), "ListParticipants: 404 ") {
			return 0, nil
		}
		return 0, err
	}
	return len(resp.Participants), nil
}

func (lk *LiveKit) kick(ctx context.Context, room, identity string) {
	lk.invalidate(room)
	_ = lk.call(ctx, "RemoveParticipant", map[string]any{"roomAdmin": true, "room": room},
		map[string]string{"room": room, "identity": identity}, nil)
}

func (lk *LiveKit) deleteRoom(ctx context.Context, room string) {
	_ = lk.call(ctx, "DeleteRoom", map[string]any{"roomCreate": true}, map[string]string{"room": room}, nil)
}
