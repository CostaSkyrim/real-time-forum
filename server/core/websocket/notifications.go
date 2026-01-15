package websocket

import "fmt"

func (h *Hub) SendNotification(userID int64) error {
	if userID == 0 {
		return nil
	}

	h.mutex.RLock()
	client, ok := h.clients[userID]
	h.mutex.RUnlock()

	if !ok {
		return fmt.Errorf("user not connected: %d", userID)
	}

	message := Message{
		Type: "new_notification",
		Payload: NotificationMessage{
			Count: 1,
		},
	}

	select {
	case client.Send <- message:
		return nil
	default:
		h.UnregisterClient(client)
		return fmt.Errorf("client buffer full")
	}
}
