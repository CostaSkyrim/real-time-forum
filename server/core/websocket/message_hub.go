package websocket

import (
	"forum/persistence/database"
	"log"
	"strconv"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type MessageData struct {
	Type      string                 `json:"type"`
	Payload   map[string]interface{} `json:"payload"`
	Timestamp time.Time              `json:"timestamp"`
}

type MessageClient struct {
	UserID int64
	Hub    *MessageHub
	Conn   *websocket.Conn
	Send   chan MessageData
}

type MessageHub struct {
	db         *database.DataBase
	clients    map[int64][]*MessageClient // map of userID to list of connections
	broadcast  chan MessageData
	register   chan *MessageClient
	unregister chan *MessageClient
	mu         sync.RWMutex
}

func extractInt64FromInterface(v interface{}) (int64, bool) {
	switch val := v.(type) {
	case float64:
		return int64(val), true
	case int64:
		return val, true
	case int:
		return int64(val), true
	case int32:
		return int64(val), true
	case int16:
		return int64(val), true
	case int8:
		return int64(val), true
	case uint64:
		return int64(val), true
	case uint:
		return int64(val), true
	case uint32:
		return int64(val), true
	case uint16:
		return int64(val), true
	case uint8:
		return int64(val), true
	case string:
		if parsed, err := strconv.ParseInt(val, 10, 64); err == nil {
			return parsed, true
		}
		return 0, false
	default:
		return 0, false
	}
}

func NewMessageHub(db *database.DataBase) *MessageHub {
	return &MessageHub{
		db:         db,
		clients:    make(map[int64][]*MessageClient),
		broadcast:  make(chan MessageData, 256),
		register:   make(chan *MessageClient),
		unregister: make(chan *MessageClient),
	}
}

func (h *MessageHub) RegisterClient(client *MessageClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clients[client.UserID] = append(h.clients[client.UserID], client)
	log.Printf("User %d connected to messaging. Total connections: %d", client.UserID, len(h.clients[client.UserID]))
}

func (h *MessageHub) UnregisterClient(client *MessageClient) {
	h.mu.Lock()
	defer h.mu.Unlock()

	connections := h.clients[client.UserID]
	for i, c := range connections {
		if c == client {
			h.clients[client.UserID] = append(connections[:i], connections[i+1:]...)
			break
		}
	}

	if len(h.clients[client.UserID]) == 0 {
		delete(h.clients, client.UserID)
	}

	// Close the channel - recover from panic if already closed
	defer func() {
		if r := recover(); r != nil {
			log.Printf("Channel already closed for user %d", client.UserID)
		}
	}()

	close(client.Send)
	log.Printf("User %d disconnected from messaging", client.UserID)
}

func (h *MessageHub) Run() {
	for {
		select {
		case client := <-h.register:
			h.RegisterClient(client)

		case client := <-h.unregister:
			h.UnregisterClient(client)

		case msg := <-h.broadcast:
			h.broadcastMessage(msg)
		}
	}
}

func (h *MessageHub) broadcastMessage(msg MessageData) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	// Extract sender and receiver from payload
	payload := msg.Payload
	receiverID, ok := payload["receiver_id"].(float64)

	if !ok {
		log.Printf("Invalid message payload: %+v", msg)
		return
	}

	// Send to receiver if connected
	if connections, exists := h.clients[int64(receiverID)]; exists {
		for _, client := range connections {
			select {
			case client.Send <- msg:
			default:
				log.Printf("Message channel full for user %d", int64(receiverID))
			}
		}
	}
}

// Helper function to send a message to specific user
func (h *MessageHub) SendToUser(userID int64, msg MessageData) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if connections, exists := h.clients[userID]; exists {
		for _, client := range connections {
			select {
			case client.Send <- msg:
			default:
				log.Printf("Message channel full for user %d", userID)
			}
		}
	}
}

func (c *MessageClient) ReadPump() {
	defer func() {
		c.Hub.unregister <- c
		c.Conn.Close()
	}()

	c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.Conn.SetPongHandler(func(string) error {
		c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	for {
		var msg MessageData
		err := c.Conn.ReadJSON(&msg)
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("WebSocket error: %v", err)
			}
			break
		}

		msg.Timestamp = time.Now()

		// Handle different message types
		switch msg.Type {
		case "auth":
			// Authentication message - user_id is already set from session
			log.Printf("Auth message received for user %d", c.UserID)
		case "message":
			c.handleNewMessage(msg)
		default:
			log.Printf("Unknown message type: %s, payload: %+v", msg.Type, msg.Payload)
		}
	}
}

func (c *MessageClient) WritePump() {
	ticker := time.NewTicker(54 * time.Second)
	defer func() {
		ticker.Stop()
		c.Conn.Close()
	}()

	for {
		select {
		case msg, ok := <-c.Send:
			c.Conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if !ok {
				c.Conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}

			if err := c.Conn.WriteJSON(msg); err != nil {
				return
			}

		case <-ticker.C:
			c.Conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := c.Conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (c *MessageClient) handleNewMessage(msg MessageData) {
	// Extract message details from payload
	payload := msg.Payload

	senderID := c.UserID

	receiverID, ok := extractInt64FromInterface(payload["receiver_id"])
	if !ok {
		log.Printf("Invalid receiver_id: %v", payload["receiver_id"])
		return
	}

	// Extract content
	content, ok := payload["content"].(string)
	if !ok {
		log.Printf("Invalid content type")
		return
	}

	// Verify sender is the current client
	if senderID != c.UserID {
		log.Printf("Unauthorized: user %d tried to send message as user %d", c.UserID, senderID)
		return
	}

	// Save the message to database
	messageID, err := c.Hub.db.SavePrivateMessage(nil, senderID, receiverID, content)
	if err != nil {
		log.Printf("Failed to save message: %v", err)
		return
	}

	// Prepare response
	response := MessageData{
		Type: "message",
		Payload: map[string]interface{}{
			"id":          messageID,
			"sender_id":   senderID,
			"receiver_id": receiverID,
			"content":     content,
			"timestamp":   time.Now(),
		},
		Timestamp: time.Now(),
	}

	// Send to sender (confirmation)
	c.Send <- MessageData{
		Type: "message_sent",
		Payload: map[string]interface{}{
			"id":        messageID,
			"status":    "ok",
			"timestamp": time.Now(),
		},
	}

	// Broadcast to receiver
	c.Hub.SendToUser(receiverID, response)

	log.Printf("Message saved: ID=%d from=%d to=%d", messageID, senderID, receiverID)
}
