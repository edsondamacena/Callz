package main

import (
	"context"
	"log"
	"time"
)

// emptyFor is how long a room must stay empty before it disappears: enough to
// survive a reconnect or someone being moved between rooms.
const emptyFor = 20 * time.Second

func (a *App) removeChannel(ctx context.Context, ch *Channel) error {
	if err := a.db.deleteChannel(ch.ID); err != nil {
		return err
	}
	room := roomName(ch)
	a.mod.mu.Lock()
	delete(a.mod.screen, room)
	a.mod.mu.Unlock()
	a.lk.deleteRoom(ctx, room)
	a.lk.invalidate(room)
	return nil
}

// cleanupRooms deletes every room but the fixed one once nobody is in it.
// When LiveKit can't be asked, nothing is deleted.
func (a *App) cleanupRooms() {
	emptySince := map[int64]time.Time{}
	for range time.Tick(5 * time.Second) {
		chs, err := a.db.listChannels()
		if err != nil {
			continue
		}
		seen := map[int64]bool{}
		for i := range chs {
			ch := &chs[i]
			if ch.Permanent {
				continue
			}
			seen[ch.ID] = true
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			n, err := a.lk.countParticipants(ctx, roomName(ch))
			cancel()
			if err != nil || n > 0 {
				delete(emptySince, ch.ID)
				continue
			}
			since, ok := emptySince[ch.ID]
			if !ok {
				emptySince[ch.ID] = time.Now()
				continue
			}
			if time.Since(since) < emptyFor {
				continue
			}
			ctx, cancel = context.WithTimeout(context.Background(), 5*time.Second)
			if err := a.removeChannel(ctx, ch); err != nil {
				log.Printf("apagar sala vazia %q: %v", ch.Name, err)
			} else {
				log.Printf("sala vazia %q apagada", ch.Name)
			}
			cancel()
			delete(emptySince, ch.ID)
		}
		for id := range emptySince {
			if !seen[id] {
				delete(emptySince, id)
			}
		}
	}
}
