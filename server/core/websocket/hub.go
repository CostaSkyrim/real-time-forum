package websocket

import (
	"log"
	"net/http"
	"sync"
	"time"

	"forum/persistence/database"

	"github.com/gorilla/websocket"
)

type Message struct {
	Type       string    `json:"type"`
	Payload    any       `json:"payload"`
	SenderID   int64     `json:"sender_id"`
	ReceiverID int64     `json:"receiver_id,omitempty"`
	Timestamp  time.Time `json:"timestamp"`
	MessageID  string    `json:"message_id,omitempty"`
}

type PrivateMessagePayload struct {
	Content    string `json:"content"`
	ReceiverID int64  `json:"receiver_id"`
}

type NotificationMessage struct {
	Count int `json:"count"`
}

type Client struct {
	UserID int64
	Hub    *Hub
	Conn   *websocket.Conn
	Send   chan Message
}

type Hub struct {
	clients        map[int64]*Client
	register       chan *Client
	unregister     chan *Client
	broadcast      chan Message
	privateMessage chan Message
	mutex          sync.RWMutex
	db             *database.DataBase
}

var Upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

func NewHub(db *database.DataBase) *Hub {
	return &Hub{
		clients:        make(map[int64]*Client),
		register:       make(chan *Client),
		unregister:     make(chan *Client),
		broadcast:      make(chan Message),
		privateMessage: make(chan Message),
		db:             db,
	}
}

func (h *Hub) RegisterClient(client *Client) {
	h.register <- client
}

func (h *Hub) UnregisterClient(client *Client) {
	h.unregister <- client
}

func (h *Hub) BroadcastMessage(message Message) {
	h.broadcast <- message
}

func (h *Hub) Run() {
	messageRepo := NewMessageRepository(h.db)

	for {
		select {
		case client := <-h.register:
			h.mutex.Lock()
			h.clients[client.UserID] = client
			h.mutex.Unlock()
			log.Printf("Client registered: %d", client.UserID)

			// Send unread messages and conversation list when user connects
			go h.handleUserRegistration(client.UserID, messageRepo)

		case client := <-h.unregister:
			h.mutex.Lock()
			if _, ok := h.clients[client.UserID]; ok {
				delete(h.clients, client.UserID)
				close(client.Send)
			}
			h.mutex.Unlock()
			log.Printf("Client unregistered: %d", client.UserID)

		case message := <-h.broadcast:
			h.mutex.RLock()
			for userID, client := range h.clients {
				select {
				case client.Send <- message:
				default:
					close(client.Send)
					delete(h.clients, userID)
				}
			}
			h.mutex.RUnlock()

		case message := <-h.privateMessage:
			h.handlePrivateMessage(message, messageRepo)
		}
	}
}

func (h *Hub) handleUserRegistration(userID int64, repo *MessageRepository) {
	conversations, err := repo.GetConversationList(userID, 20, 0)
	if err != nil {
		log.Printf("Error fetching conversation list for user %d: %v", userID, err)
		return
	}

	// Get unread messages
	unreadMessages, err := repo.GetUnreadMessages(userID)
	if err != nil {
		log.Printf("Error fetching unread messages for user %d: %v", userID, err)
		return
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	if client, ok := h.clients[userID]; ok {
		// Send conversation list
		if len(conversations) > 0 {
			client.Send <- Message{
				Type:      "conversation_list",
				Timestamp: time.Now(),
				Payload: map[string]any{
					"conversations": conversations,
				},
			}
		}

		// Send unread messages if any
		if len(unreadMessages) > 0 {
			client.Send <- Message{
				Type:      "unread_messages",
				Timestamp: time.Now(),
				Payload: map[string]any{
					"messages": unreadMessages,
					"count":    len(unreadMessages),
				},
			}
		}

		// Send total unread count
		unreadCount := 0
		for _, conv := range conversations {
			if count, ok := conv["unread_count"].(int64); ok {
				unreadCount += int(count)
			}
		}

		client.Send <- Message{
			Type:      "notification_count",
			Timestamp: time.Now(),
			Payload: NotificationMessage{
				Count: unreadCount,
			},
		}
	}
}

func (h *Hub) handlePrivateMessage(msg Message, repo *MessageRepository) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	switch msg.Type {
	case "private_message":
		h.processPrivateMessage(msg, repo)
	case "mark_as_read":
		h.processMarkAsRead(msg, repo)
	case "typing_indicator":
		h.processTypingIndicator(msg)
	case "get_conversation_list":
		h.processGetConversationList(msg, repo)
	}
}

func (h *Hub) processPrivateMessage(msg Message, repo *MessageRepository) {
	// Extract payload
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		log.Printf("Invalid private message payload")
		return
	}

	receiverID, ok := payload["receiver_id"].(float64)
	if !ok {
		log.Printf("Invalid receiver_id in private message")
		return
	}

	content, ok := payload["content"].(string)
	if !ok || content == "" {
		log.Printf("Invalid content in private messages")
		return
	}

	// Save to database
	messageID, err := repo.SavePrivateMessage(msg.SenderID, int64(receiverID), content)
	if err != nil {
		log.Printf("Error saving private messages: %v", err)
		return
	}

	// Prepare message for receiver
	privateMsg := Message{
		Type:       "private_message",
		SenderID:   msg.SenderID,
		ReceiverID: int64(receiverID),
		MessageID:  string(messageID),
		Timestamp:  time.Now(),
		Payload: map[string]any{
			"id":        messageID,
			"content":   content,
			"sender_id": msg.SenderID,
			"timestamp": time.Now(),
		},
	}

	// Send receiver if online
	if receiverClient, ok := h.clients[int64(receiverID)]; ok {
		select {
		case receiverClient.Send <- privateMsg:
			// Mark as read since reciever is online
			repo.MarkMessageAsRead(messageID)

			// Update conversation list for receiver
			h.sendConversationList(int64(receiverID), repo)
		default:
			log.Printf("Receiver's channel is full, message stays unread")
		}
	}

	// Some acknowledgment to sender
	if senderClient, ok := h.clients[msg.SenderID]; ok {
		ackMsg := Message{
			Type: "message_sent",
			Payload: map[string]any{
				"message_id":  messageID,
				"receiver_id": int64(receiverID),
				"timestamp":   time.Now(),
			},
			Timestamp: time.Now(),
		}
		senderClient.Send <- ackMsg

		// Update conversation list for sender
		h.sendConversationList(msg.SenderID, repo)
	}
}

func (h *Hub) sendConversationList(userID int64, repo *MessageRepository) {
	conversations, err := repo.GetConversationList(userID, 50, 0)
	if err != nil {
		log.Printf("Error fetching conversation list for user %d: %v", userID, err)
		return
	}

	if client, ok := h.clients[userID]; ok {
		client.Send <- Message{
			Type:      "conversation_list",
			Timestamp: time.Now(),
			Payload: map[string]any{
				"conversations": conversations,
			},
		}

		// Calculate and send unread count
		unreadCount := 0
		for _, conv := range conversations {
			if count, ok := conv["unread_count"].(int64); ok {
				unreadCount += int(count)
			}
		}

		client.Send <- Message{
			Type:      "notification_count",
			Timestamp: time.Now(),
			Payload: NotificationMessage{
				Count: unreadCount,
			},
		}
	}
}

func (h *Hub) processMarkAsRead(msg Message, repo *MessageRepository) {
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		return
	}

	// Handle single message mark as read
	if messageID, ok := payload["message_id"].(float64); ok {
		repo.MarkMessageAsRead(int64(messageID))
	}

	// Handle marking all messages from a user as read
	if senderID, ok := payload["sender_id"].(float64); ok && msg.SenderID > 0 {
		unreadMessages, err := repo.GetUnreadMessages(msg.SenderID)
		if err != nil {
			log.Printf("Error getting unread messages: %v", err)
			return
		}

		// Mark each message from this sender as read
		for _, msgData := range unreadMessages {
			if senderIDVal, ok := msgData["sender_id"].(int64); ok && senderIDVal == int64(senderID) {
				if msgID, ok := msgData["id"].(int64); ok {
					repo.MarkMessageAsRead(msgID)
				}
			}
		}
	}

	// Update conversation list and notification count
	h.sendConversationList(msg.SenderID, repo)
}

func (h *Hub) processTypingIndicator(msg Message) {
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		return
	}

	receiverID, ok := payload["receiver_id"].(float64)
	if !ok {
		return
	}

	isTyping, ok := payload["is_typing"].(bool)
	if !ok {
		return
	}

	// Send typing indicator to receiver
	if receiverClient, ok := h.clients[int64(receiverID)]; ok {
		typingMsg := Message{
			Type:      "typing_indicator",
			SenderID:  msg.SenderID,
			Timestamp: time.Now(),
			Payload: map[string]any{
				"sender_id": msg.SenderID,
				"is_typing": isTyping,
			},
		}
		receiverClient.Send <- typingMsg
	}
}

func (h *Hub) processGetConversationList(msg Message, repo *MessageRepository) {
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		return
	}

	limit := 50
	if l, ok := payload["limit"].(float64); ok {
		limit = int(l)
	}

	offset := 0
	if o, ok := payload["offset"].(float64); ok {
		offset = int(o)
	}

	conversations, err := repo.GetConversationList(msg.SenderID, limit, offset)
	if err != nil {
		log.Printf("Error getting conversation list for user  %d: %v", msg.SenderID, err)
		return
	}

	if client, ok := h.clients[msg.SenderID]; ok {
		client.Send <- Message{
			Type:      "conversation_list",
			Timestamp: time.Now(),
			Payload: map[string]any{
				"conversations": conversations,
				"has_more":      len(conversations) == limit,
				"offset":        offset,
				"limit":         limit,
			},
		}
	}
}

func (c *Client) ReadPump() {
	defer func() {
		c.Hub.UnregisterClient(c)
		c.Conn.Close()
	}()

	c.Conn.SetReadLimit(512)
	c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.Conn.SetPongHandler(func(string) error {
		c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	for {
		var msg Message
		err := c.Conn.ReadJSON(&msg)
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("Websocket error: %v", err)
			}
			break
		}

		// Set sender ID for all messages from this client
		msg.SenderID = c.UserID
		msg.Timestamp = time.Now()

		// Handle incoming messages
		switch msg.Type {
		case "ping":
			c.Send <- Message{Type: "pong", Timestamp: time.Now()}

		case "private_message", "mark_as_read", "typing_indicator", "get_conversation_list":
			// Route to hub for processing
			c.Hub.privateMessage <- msg

		case "get_conversation":
			// Handle request for conversation history
			go c.handleGetConversation(msg)
		}
	}
}

func (c *Client) handleGetConversation(msg Message) {
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		log.Printf("Invalid payload type in get_conversation for user %d", c.UserID)
		return
	}

	// Extract user_id
	userIDVal, ok := payload["user_id"]
	if !ok {
		log.Printf("Missing user_id in get_conversation payload for user %d", c.UserID)
		return
	}

	// Try to convert to float64 (JSON numbers are float64)
	otherUserID, ok := userIDVal.(float64)
	if !ok {
		log.Printf("Invalid user_id type in get_conversation: %T (value: %v) for user %d", userIDVal, userIDVal, c.UserID)
		return
	}

	limit := 50
	if l, ok := payload["limit"].(float64); ok {
		limit = int(l)
	}

	offset := 0
	if o, ok := payload["offset"].(float64); ok {
		offset = int(o)
	}

	messageRepo := NewMessageRepository(c.Hub.db)
	messages, err := messageRepo.GetConversation(
		c.UserID,
		int64(otherUserID),
		limit,
		offset,
	)
	if err != nil {
		log.Printf("Error getting conversation: %v", err)
		return
	}

	response := Message{
		Type:      "conversation_history",
		Timestamp: time.Now(),
		Payload: map[string]any{
			"user_id":  int64(otherUserID),
			"messages": messages,
			"has_more": len(messages) == limit,
			"offset":   offset,
			"limit":    limit,
		},
	}

	c.Send <- response
}

func (c *Client) WritePump() {
	ticker := time.NewTicker((54 * time.Second))
	defer func() {
		ticker.Stop()
		c.Conn.Close()
	}()

	for {
		select {
		case message, ok := <-c.Send:
			c.Conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if !ok {
				c.Conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}

			if err := c.Conn.WriteJSON(message); err != nil {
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
