package websocket

import (
	"fmt"
	"log"

	"forum/common/custom_errs"
)

func (h *Hub) initPrivateMessageHandling() {
	if cap(h.privateMessage) == 0 {
	}
}

func (h *Hub) SavePrivateMessage(senderID, receiverID int64, content string) (int64, error) {
	return h.messageRepo.SavePrivateMessage(senderID, receiverID, content)
}

func (h *Hub) SendPrivateMessage(receiverID int64, msg Message) error {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	clients, ok := h.clients[receiverID]
	if !ok || len(clients) == 0 {
		return fmt.Errorf("user %d has no active connections", receiverID)
	}

	var sentToAny bool
	var lastErr error

	for client := range clients {
		select {
		case client.Send <- msg:
			sentToAny = true
			log.Printf("Sent private message to user %d", receiverID)
		default:
			log.Printf("Client %d channel full, message stays unread", receiverID)
			lastErr = custom_errs.ErrChannelFull
		}
	}
	if sentToAny {
		return nil
	}
	return lastErr
}

func (h *Hub) BroadcastPrivateMessage(receiverIDs []int64, msg Message) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for _, receiverID := range receiverIDs {
		for client := range h.clients[receiverID] {
			select {
			case client.Send <- msg:
			default:
				log.Printf("Client %d channel full, skipping private message", receiverID)
			}
		}
	}
}
