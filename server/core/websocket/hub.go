package websocket

import (
	"fmt"
	"log"
	"net/http"
	"strconv"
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
	onlineUsers    map[int64]time.Time
	register       chan *Client
	unregister     chan *Client
	broadcast      chan Message
	privateMessage chan Message
	mutex          sync.RWMutex
	db             *database.DataBase
	cleanupTicker  *time.Ticker
	messageRepo    *MessageRepository
}

var Upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

func NewHub(db *database.DataBase) *Hub {
	hub := &Hub{
		clients:        make(map[int64]*Client),
		onlineUsers:    make(map[int64]time.Time),
		register:       make(chan *Client),
		unregister:     make(chan *Client),
		broadcast:      make(chan Message),
		privateMessage: make(chan Message),
		db:             db,
		cleanupTicker:  time.NewTicker(30 * time.Second),
		messageRepo:    NewMessageRepository(db),
	}

	go hub.startCleanupRoutine()

	return hub
}

func (h *Hub) startCleanupRoutine() {
	for range h.cleanupTicker.C {
		h.cleanupStaleConnections()
	}
}

func (h *Hub) cleanupStaleConnections() {
	h.mutex.Lock()
	defer h.mutex.Unlock()

	threshold := time.Now().Add(-2 * time.Minute)

	for userID, lastHeartbeat := range h.onlineUsers {
		if lastHeartbeat.Before(threshold) {
			log.Printf("User %d timed out, marking offline", userID)

			go h.markUserOfflineInDB(userID)

			delete(h.onlineUsers, userID)

			h.broadcastPresenceChange(userID, false)

			if client, ok := h.clients[userID]; ok {
				client.Conn.Close()
				delete(h.clients, userID)
			}
		}
	}
}

func (h *Hub) markUserOfflineInDB(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d offline: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.MarkUserOffline(tx, userID)
	if err != nil {
		log.Printf("Failed to mark user %d as offline: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed to commit transaction for user %d offline: %v", userID, err)
	}
}

func (h *Hub) markUserOnlineInDB(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d online: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.MarkUserOnline(tx, userID)
	if err != nil {
		log.Printf("Failed to mark user %d as online: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed t commit transaction for user %d online: %v", userID, err)
	}
}

func (h *Hub) updateUserLastSeen(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d last seen: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.UpdateUserLastSeen(tx, userID)
	if err != nil {
		log.Printf("Failed to update user %d last seen: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed to commit transaction for user %d last seen: %v", userID, err)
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
	for {
		select {
		case client := <-h.register:
			h.handleClientRegistration(client)

		case client := <-h.unregister:
			h.handleClientUnregistration(client)

		case message := <-h.broadcast:
			h.handleBroadcast(message)

		case message := <-h.privateMessage:
			h.handlePrivateMessage(message)
		}
	}
}

func (h *Hub) handleUserRegistration(userID int64) {
	conversations, err := h.messageRepo.GetConversationList(userID, 20, 0)
	if err != nil {
		log.Printf("Error fetching conversation list for user %d: %v", userID, err)
		return
	}

	// Get unread messages
	unreadMessages, err := h.messageRepo.GetUnreadMessages(userID)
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

func (h *Hub) handleClientRegistration(client *Client) {
	h.mutex.Lock()
	h.clients[client.UserID] = client
	h.onlineUsers[client.UserID] = time.Now()
	h.mutex.Unlock()

	log.Printf("Client registered: %d", client.UserID)

	go h.markUserOnlineInDB(client.UserID)

	h.broadcastPresenceChange(client.UserID, true)

	h.sendOnlineUsersToClient(client.UserID)

	go h.SendUserListUpdate(client.UserID)

	go h.handleUserRegistration(client.UserID)
}

func (h *Hub) handleClientUnregistration(client *Client) {
	h.mutex.Lock()

	userID := client.UserID

	if _, ok := h.clients[userID]; ok {
		delete(h.clients, userID)
		close(client.Send)
	}

	delete(h.onlineUsers, userID)

	h.mutex.Unlock()

	log.Printf("Client unregistered: %d", userID)

	go h.markUserOfflineInDB(userID)

	h.broadcastPresenceChange(userID, false)
}

func (h *Hub) handleBroadcast(message Message) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for _, client := range h.clients {
		select {
		case client.Send <- message:
		default:
			log.Printf("Client %d channel full, skipping broadcast", client.UserID)
		}
	}
}

func (h *Hub) BroadcastToAll(messageType string, payload interface{}) {
	message := Message{
		Type:      messageType,
		Timestamp: time.Now(),
		Payload:   payload,
	}

	h.broadcast <- message
}

func (h *Hub) BroadcastToUsers(userIDs []int64, messageType string, payload interface{}) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	message := Message{
		Type:      messageType,
		Timestamp: time.Now(),
		Payload:   payload,
	}

	for _, userID := range userIDs {
		if client, ok := h.clients[userID]; ok {
			select {
			case client.Send <- message:
			default:
				log.Printf("Client %d channel full, skipping targeted broadcast", userID)
			}
		}
	}
}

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
		Type:      "new_notification",
		Timestamp: time.Now(),
		Payload: NotificationMessage{
			Count: 1,
		},
	}

	select {
	case client.Send <- message:
		return nil
	case <-time.After(100 * time.Millisecond):
		log.Printf("Notification cahnnel full for user %d (len=%d, cap=%d)", userID, len(client.Send), cap(client.Send))

		if len(client.Send) == cap(client.Send) {
			go func() {
				time.Sleep(50 * time.Millisecond)
				h.mutex.RLock()
				currentClient, exists := h.clients[userID]
				h.mutex.RUnlock()

				if exists && currentClient == client && len(client.Send) == cap(client.Send) {
					h.UnregisterClient(client)
				}
			}()
		}

		return fmt.Errorf("notification channel busy for user %d", userID)
	}
}

func (h *Hub) SendToClient(userID int64, message Message) error {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	if client, ok := h.clients[userID]; ok {
		select {
		case client.Send <- message:
			return nil
		default:
			return fmt.Errorf("client %d channel full", userID)
		}
	}

	return fmt.Errorf("user %d not connected", userID)
}

func (h *Hub) broadcastPresenceChange(userID int64, isOnline bool) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user presence: %v", err)
		return
	}
	defer tx.Rollback()

	userPresence, err := h.db.GetUserPresence(tx, userID)
	if err != nil {
		log.Printf("Failed to get user presence for user %d: %v", userID, err)
		return
	}

	tx.Commit()

	message := Message{
		Type:      "presence_update",
		Timestamp: time.Now(),
		Payload: map[string]interface{}{
			"user_id":     userPresence.ID,
			"user_name":   userPresence.UserName,
			"profile_pic": userPresence.ProfilePic,
			"online":      isOnline,
			"last_seen":   userPresence.LastSeen,
		},
	}

	h.mutex.RLock()
	for _, client := range h.clients {
		select {
		case client.Send <- message:
		default:
		}
	}
	h.mutex.RUnlock()
}

func (h *Hub) sendOnlineUsersToClient(targetUserID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for online users: %v", err)
		return
	}
	defer tx.Rollback()

	onlineUsers, err := h.db.GetOnlineUsers(tx)
	if err != nil {
		log.Printf("Failed to get online users: %v", err)
		return
	}

	tx.Commit()

	usersPayload := make([]map[string]interface{}, len(onlineUsers))
	for i, user := range onlineUsers {
		usersPayload[i] = map[string]interface{}{
			"id":          user.ID,
			"user_name":   user.UserName,
			"profile_pic": user.ProfilePic,
			"online":      user.IsOnline,
			"last_seen":   user.LastSeen,
		}
	}

	h.mutex.RLock()
	if client, ok := h.clients[targetUserID]; ok {
		message := Message{
			Type:      "online_users",
			Timestamp: time.Now(),
			Payload: map[string]interface{}{
				"users": usersPayload,
				"count": len(usersPayload),
			},
		}

		select {
		case client.Send <- message:
		default:
		}
	}
	h.mutex.RUnlock()
}

func (h *Hub) sendAllUsersWithPresence(targetUserID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for all users: %v", err)
		return
	}
	defer tx.Rollback()

	allUsers, err := h.db.GetAllUsersWithPresence(tx)
	if err != nil {
		log.Printf("Failed to get all users: %v", err)
		return
	}

	tx.Commit()

	usersPayload := make([]map[string]interface{}, len(allUsers))
	for i, user := range allUsers {
		usersPayload[i] = map[string]interface{}{
			"id":          user.ID,
			"user_name":   user.UserName,
			"profile_pic": user.ProfilePic,
			"online":      user.IsOnline,
			"last_seen":   user.LastSeen,
		}
	}

	h.mutex.RLock()
	if client, ok := h.clients[targetUserID]; ok {
		message := Message{
			Type:      "all_users",
			Timestamp: time.Now(),
			Payload: map[string]interface{}{
				"users": usersPayload,
				"count": len(usersPayload),
			},
		}

		select {
		case client.Send <- message:
		default:
		}
	}
	h.mutex.RUnlock()
}

func (h *Hub) handlePrivateMessage(msg Message) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	switch msg.Type {
	case "private_message":
		h.processPrivateMessage(msg)
	case "mark_as_read":
		h.processMarkAsRead(msg)
	case "typing_indicator":
		h.processTypingIndicator(msg)
	case "get_conversation_list":
		h.processGetConversationList(msg)
	}
}

func (h *Hub) processPrivateMessage(msg Message) {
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
	messageID, err := h.messageRepo.SavePrivateMessage(msg.SenderID, int64(receiverID), content)
	if err != nil {
		log.Printf("Error saving private messages: %v", err)
		return
	}

	// Prepare message for receiver
	privateMsg := Message{
		Type:       "private_message",
		SenderID:   msg.SenderID,
		ReceiverID: int64(receiverID),
		MessageID:  strconv.FormatInt(messageID, 10),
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
			h.messageRepo.MarkMessageAsRead(messageID)

			// Update conversation list for receiver
			h.sendConversationList(int64(receiverID))

			go h.SendUserListUpdate(int64(receiverID))

			go h.SendUserPriorityBoost(int64(receiverID), msg.SenderID)
		default:
			log.Printf("Receiver's channel is full, message stays unread")

			// even if the channel is full, we still update unread counts
			go func() {
				conversations, _ := h.messageRepo.GetConversationList(int64(receiverID), 100, 0)
				for _, conv := range conversations {
					if userID, ok := conv["user_id"].(int64); ok && userID == msg.SenderID {
						if unreadCount, ok := conv["unread_count"].(int64); ok {
							h.SendUnreadCountUpdate(int64(receiverID), msg.SenderID, int(unreadCount))
						}
						break
					}
				}
			}()
		}
	} else {
		log.Printf("User %d offline, message saved as unread", int64(receiverID))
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
		h.sendConversationList(msg.SenderID)

		go h.SendUserListUpdate(msg.SenderID)
	}
}

func (h *Hub) sendConversationList(userID int64) {
	conversations, err := h.messageRepo.GetConversationList(userID, 50, 0)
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

func (h *Hub) processMarkAsRead(msg Message) {
	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		return
	}

	var conversationPartnerID int64

	// Handle single message mark as read
	if messageID, ok := payload["message_id"].(float64); ok {
		h.messageRepo.MarkMessageAsRead(int64(messageID))
	}

	// Handle marking all messages from a user as read
	if senderID, ok := payload["sender_id"].(float64); ok && msg.SenderID > 0 {
		conversationPartnerID = int64(senderID)
		unreadMessages, err := h.messageRepo.GetUnreadMessages(msg.SenderID)
		if err != nil {
			log.Printf("Error getting unread messages: %v", err)
			return
		}

		// Mark each message from this sender as read
		for _, msgData := range unreadMessages {
			if senderIDVal, ok := msgData["sender_id"].(int64); ok && senderIDVal == int64(senderID) {
				if msgID, ok := msgData["id"].(int64); ok {
					h.messageRepo.MarkMessageAsRead(msgID)
				}
			}
		}
	}

	// Update conversation list and notification count
	h.sendConversationList(msg.SenderID)

	go h.SendUserListUpdate(msg.SenderID)

	if conversationPartnerID > 0 {
		go h.SendUnreadCountUpdate(msg.SenderID, conversationPartnerID, 0)
	}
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

func (h *Hub) processGetConversationList(msg Message) {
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

	conversations, err := h.messageRepo.GetConversationList(msg.SenderID, limit, offset)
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

		c.Hub.mutex.Lock()
		c.Hub.onlineUsers[c.UserID] = time.Now()
		c.Hub.mutex.Unlock()

		go c.Hub.updateUserLastSeen(c.UserID)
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
			c.Hub.mutex.Lock()
			c.Hub.onlineUsers[c.UserID] = time.Now()
			c.Hub.mutex.Unlock()

			go c.Hub.updateUserLastSeen(c.UserID)

			c.Send <- Message{Type: "pong", Timestamp: time.Now()}

		case "heartbeat":
			c.Hub.mutex.Lock()
			c.Hub.onlineUsers[c.UserID] = time.Now()
			c.Hub.mutex.Unlock()

			go c.Hub.updateUserLastSeen(c.UserID)

			c.Send <- Message{Type: "heartbeat_ack", Timestamp: time.Now()}
		case "get_online_users":
			go c.Hub.sendOnlineUsersToClient(c.UserID)
		case "get_all_users":
			go c.Hub.sendAllUsersWithPresence(c.UserID)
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
