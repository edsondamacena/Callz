package main

import (
	"context"
	"os"
	"testing"
)

// Runs only against a live LiveKit: LK_TEST_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
func TestRoomServiceAuth(t *testing.T) {
	url := os.Getenv("LK_TEST_URL")
	if url == "" {
		t.Skip("LK_TEST_URL not set")
	}
	lk := newLiveKit(Config{LKAPIURL: url, LKKey: os.Getenv("LIVEKIT_API_KEY"), LKSecret: os.Getenv("LIVEKIT_API_SECRET")})
	ctx := context.Background()
	if err := lk.call(ctx, "CreateRoom", map[string]any{"roomCreate": true}, map[string]string{"name": "ch-test"}, nil); err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	var out map[string]any
	if err := lk.call(ctx, "ListParticipants", map[string]any{"roomAdmin": true, "room": "ch-test"}, map[string]string{"room": "ch-test"}, &out); err != nil {
		t.Fatalf("ListParticipants: %v", err)
	}
	if err := lk.call(ctx, "DeleteRoom", map[string]any{"roomCreate": true}, map[string]string{"room": "ch-test"}, nil); err != nil {
		t.Fatalf("DeleteRoom: %v", err)
	}
}
