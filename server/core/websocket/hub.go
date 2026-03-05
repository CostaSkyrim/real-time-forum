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
	clients        map[int64]map[*Client]bool
	onlineUsers    map[int64]time.Time
	pendingOffline map[int64]time.Time
	pendingMutex   sync.RWMutex
	register       chan *Client
	unregister     chan *Client
	broadcast      chan Message
	privateMessage chan Message
	mutex          sync.RWMutex
	db             *database.DataBase
	cleanupTicker  *time.Ticker
	messageRepo    *MessageRepository
	onNotifPage    map[int64]bool
}

const (
	OfflineGracePeriod = 3 * time.Second
	CleanupInterval    = 15 * time.Second
	HeartbeatTimeout   = 4 * time.Second
)

var Upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

func NewHub(db *database.DataBase) *Hub {
	hub := &Hub{
		clients:        make(map[int64]map[*Client]bool),
		onlineUsers:    make(map[int64]time.Time),
		pendingOffline: make(map[int64]time.Time),
		register:       make(chan *Client, 100),
		unregister:     make(chan *Client, 100),
		broadcast:      make(chan Message, 200),
		privateMessage: make(chan Message, 200),
		db:             db,
		cleanupTicker:  time.NewTicker(CleanupInterval),
		messageRepo:    NewMessageRepository(db),
		onNotifPage:    make(map[int64]bool),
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
	var staleUsers []int64
	var expiredPending []int64

	now := time.Now()
	staleThreshold := now.Add(-HeartbeatTimeout)
	graceThreshold := now.Add(-OfflineGracePeriod)

	h.mutex.RLock()
	for userID, lastHeartbeat := range h.onlineUsers {
		if lastHeartbeat.Before(staleThreshold) {
			staleUsers = append(staleUsers, userID)
		}
	}
	h.mutex.RUnlock()

	for _, userID := range staleUsers {
		h.forceUserDisconnect(userID)
	}

	h.pendingMutex.Lock()
	for userID, disconnectTime := range h.pendingOffline {
		if disconnectTime.Before(graceThreshold) {
			expiredPending = append(expiredPending, userID)
		}
	}
	h.pendingMutex.Unlock()

	for _, userID := range expiredPending {
		h.forceUserDisconnect(userID)
		h.pendingMutex.Lock()
		delete(h.pendingOffline, userID)
		h.pendingMutex.Unlock()
	}
}

func (h *Hub) forceUserDisconnect(userID int64) {
	h.mutex.RLock()
	clients, hasClients := h.clients[userID]
	clientCount := 0
	if hasClients {
		clientCount = len(clients)
	}
	h.mutex.RUnlock()

	if clientCount > 0 {
		log.Printf("User %d reconnected", userID)
		h.pendingMutex.Lock()
		delete(h.pendingOffline, userID)
		h.pendingMutex.Unlock()
		return
	}

	h.mutex.Lock()
	delete(h.onlineUsers, userID)
	h.mutex.Unlock()

	h.pendingMutex.Lock()
	delete(h.pendingOffline, userID)
	h.pendingMutex.Unlock()

	go h.markUserOfflineInDB(userID)
	h.broadcastPresenceChange(userID, false)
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

func (h *Hub) SetUserOnNotificationPage(userID int64, isOnPage bool) {
	h.mutex.Lock()
	defer h.mutex.Unlock()

	if isOnPage {
		h.onNotifPage[userID] = true
		go h.markAllNotificationsAsSeen(userID)
	} else {
		delete(h.onNotifPage, userID)
	}
}

func (h *Hub) markAllNotificationsAsSeen(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for marking notifs: %v", err)
		return
	}
	defer tx.Rollback()

	err = h.db.AllNotificationsSeen(tx, userID)
	if err != nil {
		log.Printf("Failed to mark notifs as seen for user %d: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed to commit marking all as seen: %v", err)
		return
	}

	h.SendNotificationCount(userID, 0)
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

	for client := range h.clients[userID] {
		// Send conversation list
		if len(conversations) > 0 {
			select {
			case client.Send <- Message{
				Type:      MsgConversationList,
				Timestamp: time.Now(),
				Payload: ConversationListPayload{
					Conversations: conversations,
				},
			}:
			default:
				log.Printf("Client %d channel full, skipping conversation list", client.UserID)
			}
		}

		// Send unread messages if any
		if len(unreadMessages) > 0 {
			select {
			case client.Send <- Message{
				Type:      MsgUnreadMessages,
				Timestamp: time.Now(),
				Payload: map[string]any{
					"messages": unreadMessages,
					"count":    len(unreadMessages),
				},
			}:
			default:
				log.Printf("Client %d channel full, skipping unread messages", client.UserID)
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
			Type:      MsgNotificationCount,
			Timestamp: time.Now(),
			Payload: NotificationMessage{
				Count: unreadCount,
			},
		}
	}
}

func (h *Hub) handleClientRegistration(client *Client) {
	h.mutex.RLock()
	_, wasOnline := h.onlineUsers[client.UserID]
	h.mutex.RUnlock()

	h.pendingMutex.Lock()
	if _, pending := h.pendingOffline[client.UserID]; pending {
		log.Printf("Connection maintained for user %d", client.UserID)
		delete(h.pendingOffline, client.UserID)
	}
	h.pendingMutex.Unlock()

	h.mutex.Lock()
	if _, ok := h.clients[client.UserID]; !ok {
		h.clients[client.UserID] = make(map[*Client]bool)
	}
	h.clients[client.UserID][client] = true
	h.onlineUsers[client.UserID] = time.Now()
	h.mutex.Unlock()

	log.Printf("Client registered: %d (total connections: %d)", client.UserID, len(h.clients[client.UserID]))

	go h.markUserOnlineInDB(client.UserID)

	if !wasOnline {
		h.broadcastPresenceChange(client.UserID, true)
	}

	// Send all users with their presence status
	h.sendAllUsersWithPresence(client.UserID)

	go h.SendUserListUpdate(client.UserID)

	go h.handleUserRegistration(client.UserID)
}

func (h *Hub) handleClientUnregistration(client *Client) {
	h.mutex.Lock()

	userID := client.UserID
	log.Printf("Starting unregistration for client %p (user %d)", client, userID)

	if clients, ok := h.clients[userID]; ok {
		if _, exists := clients[client]; exists {
			delete(clients, client)
			close(client.Send)
			log.Printf("Removed client %p for user %d, remaining: %d",
				client, userID, len(clients))
		}

		if len(clients) == 0 {
			log.Printf("Starting grace period for user %d", userID)

			h.pendingMutex.Lock()
			h.pendingOffline[userID] = time.Now()
			h.pendingMutex.Unlock()
		}
	}

	h.mutex.Unlock()
}

func (h *Hub) handleBroadcast(message Message) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for _, userClients := range h.clients {
		for client := range userClients {
			select {
			case client.Send <- message:
			default:
				log.Printf("Client %d channel full, skipping broadcast", client.UserID)
			}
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
		for client := range h.clients[userID] {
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
	clients, ok := h.clients[userID]
	onNotifPage := h.onNotifPage[userID]
	h.mutex.RUnlock()

	if onNotifPage {
		go h.markAllNotificationsAsSeen(userID)
		return nil
	}

	if !ok || len(clients) == 0 {
		return fmt.Errorf("user not connected: %d", userID)
	}

	_, totalCount, err := h.db.CountNotifications(nil, nil, int(userID))
	if err != nil {
		totalCount = 1
	}

	message := Message{
		Type:      MsgNewNotification,
		Timestamp: time.Now(),
		Payload: map[string]interface{}{
			"count":     totalCount,
			"increment": 1,
		},
	}

	var sentToAny bool
	var lastErr error

	for client := range clients {
		select {
		case client.Send <- message:
			sentToAny = true
		case <-time.After(100 * time.Millisecond):
			log.Printf("Notification channel full for user %d (len=%d, cap=%d)", userID, len(client.Send), cap(client.Send))
			lastErr = fmt.Errorf("notification channel busy for user %d", userID)
		}
	}

	if sentToAny {
		return nil
	}
	return lastErr
}

func (h *Hub) SendNotificationCount(userID int64, count int) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	message := Message{
		Type:      MsgNotificationCount,
		Timestamp: time.Now(),
		Payload: NotificationMessage{
			Count: count,
		},
	}

	for client := range h.clients[userID] {
		select {
		case client.Send <- message:
		default:
			log.Printf("Client %d channel full, skipping notif count", client.UserID)
		}
	}
}

func (h *Hub) SendToClient(userID int64, message Message) error {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	clients, ok := h.clients[userID]
	if !ok || len(clients) == 0 {
		return fmt.Errorf("user %d not connected", userID)
	}

	var sentToAny bool
	var lastError error

	for client := range clients {
		select {
		case client.Send <- message:
			sentToAny = true
		default:
			lastError = fmt.Errorf("client %d channel full", userID)
			log.Printf("Client %d channel full in SendToClient", client.UserID)
		}
	}

	if sentToAny {
		return nil
	}
	return lastError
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
		Type:      MsgPresenceUpdate,
		Timestamp: time.Now(),
		Payload: PresenceUpdatePayload{
			UserID:     userPresence.ID,
			UserName:   userPresence.UserName,
			ProfilePic: userPresence.ProfilePic,
			Online:     isOnline,
			LastSeen:   userPresence.LastSeen,
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()
	for _, userClients := range h.clients {
		for client := range userClients {
			select {
			case client.Send <- message:
			default:
			}
		}
	}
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

	message := Message{
		Type:      MsgOnlineUsers,
		Timestamp: time.Now(),
		Payload: map[string]interface{}{
			"users": usersPayload,
			"count": len(usersPayload),
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[targetUserID] {
		select {
		case client.Send <- message:
		default:
		}
	}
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
		unreadCount, err := h.messageRepo.GetUnreadCountBetween(targetUserID, user.ID)
		if err != nil {
			log.Printf("Failed to get unread count for user %d: %v", user.ID, err)
			unreadCount = 0
		}
		usersPayload[i] = map[string]interface{}{
			"id":           user.ID,
			"user_name":    user.UserName,
			"profile_pic":  user.ProfilePic,
			"online":       user.IsOnline,
			"last_seen":    user.LastSeen,
			"unread_count": unreadCount,
		}
	}
	message := Message{
		Type:      MsgAllUsers,
		Timestamp: time.Now(),
		Payload: map[string]interface{}{
			"users": usersPayload,
			"count": len(usersPayload),
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[targetUserID] {
		select {
		case client.Send <- message:
		default:
		}
	}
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
	messageID, err := h.SavePrivateMessage(msg.SenderID, int64(receiverID), content)
	if err != nil {
		log.Printf("Error saving private messages: %v", err)
		return
	}

	// Prepare message for receiver
	privateMsg := Message{
		Type:       MsgPrivateMessage,
		SenderID:   msg.SenderID,
		ReceiverID: int64(receiverID),
		MessageID:  strconv.FormatInt(messageID, 10),
		Timestamp:  time.Now(),
		Payload: PrivateMessagePayload{
			ID:        messageID,
			Content:   content,
			SenderID:  msg.SenderID,
			Timestamp: time.Now(),
		},
	}

	err = h.SendPrivateMessage(int64(receiverID), privateMsg)
	if err != nil {
		log.Printf("Failed to send message to receiver %d: %v", int64(receiverID), err)
	} else {
		go h.sendConversationList(int64(receiverID))
		go h.SendUserListUpdate(int64(receiverID))
		go h.SendUserPriorityBoost(int64(receiverID), msg.SenderID)
	}

	// Some acknowledgment to sender
	ackMsg := Message{
		Type: MsgMessageSent,
		Payload: MessageSentPayload{
			MessageID:  messageID,
			ReceiverID: int64(receiverID),
			Status:     "sent",
			Timestamp:  time.Now(),
		},
	}

	h.SendPrivateMessage(msg.SenderID, ackMsg)

	// Update conversation list for sender
	go h.sendConversationList(msg.SenderID)

	go h.SendUserListUpdate(msg.SenderID)
}

func (h *Hub) sendConversationList(userID int64) {
	conversations, err := h.messageRepo.GetConversationList(userID, 50, 0)
	if err != nil {
		log.Printf("Error fetching conversation list for user %d: %v", userID, err)
		return
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[userID] {
		select {
		case client.Send <- Message{
			Type:      MsgConversationList,
			Timestamp: time.Now(),
			Payload: ConversationListPayload{
				Conversations: conversations,
			},
		}:
		default:
			log.Printf("Client %d channel full, skipping conversation list", client.UserID)
		}
		// Calculate and send unread count
		unreadCount := 0
		for _, conv := range conversations {
			if count, ok := conv["unread_count"].(int64); ok {
				unreadCount += int(count)
			}
		}

		client.Send <- Message{
			Type:      MsgNotificationCount,
			Timestamp: time.Now(),
			Payload: NotificationMessage{
				Count: unreadCount,
			},
		}
	}
}

func (h *Hub) processMarkAsRead(msg Message) {
	// DEBUG
	log.Printf("processMarkAsRead called by user %d with payload: %+v", msg.SenderID, msg.Payload)

	payload, ok := msg.Payload.(map[string]any)
	if !ok {
		return
	}

	var conversationPartnerID int64

	// Handle single message mark as read
	if messageID, ok := payload["message_id"].(float64); ok {
		log.Printf("Marking single message %d as read", int64(messageID))
		h.messageRepo.MarkMessageAsRead(int64(messageID))
	}

	// Handle marking all messages from a user as read
	if senderID, ok := payload["sender_id"].(float64); ok && msg.SenderID > 0 {
		conversationPartnerID = int64(senderID)
		log.Printf("Marking all messages from sender %d as read for user %d", conversationPartnerID, msg.SenderID)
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
					log.Printf("Marked message %d as read", msgID)
				}
			}
		}
	}

	// Update conversation list and notification count
	go h.sendConversationList(msg.SenderID)
	go h.SendUserListUpdate(msg.SenderID)

	if conversationPartnerID > 0 {
		unreadCount, err := h.messageRepo.GetUnreadCountBetween(msg.SenderID, conversationPartnerID)
		if err != nil {
			unreadCount = 0
		}
		go h.SendUnreadCountUpdate(msg.SenderID, conversationPartnerID, unreadCount)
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
	typingMsg := Message{
		Type:      MsgTypingIndicator,
		SenderID:  msg.SenderID,
		Timestamp: time.Now(),
		Payload: TypingIndicatorPayload{
			SenderID: msg.SenderID,
			IsTyping: isTyping,
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for receiverClient := range h.clients[int64(receiverID)] {
		select {
		case receiverClient.Send <- typingMsg:
		default:
			log.Printf("Receiver %d channel full, skipping typing indicator", receiverClient.UserID)
		}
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

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[msg.SenderID] {
		select {
		case client.Send <- Message{
			Type:      MsgConversationList,
			Timestamp: time.Now(),
			Payload: ConversationListPayload{
				Conversations: conversations,
				HasMore:       len(conversations) == limit,
				Offset:        offset,
				Limit:         limit,
			},
		}:
		default:
			log.Printf("Client %d channel full, skipping conversation list", client.UserID)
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
		Type:      MsgConversationHistory,
		Timestamp: time.Now(),
		Payload: ConversationHistoryPayload{
			UserID:   int64(otherUserID),
			Messages: messages,
			HasMore:  len(messages) == limit,
			Offset:   offset,
			Limit:    limit,
		},
	}

	c.Send <- response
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

		c.Hub.pendingMutex.Lock()
		if _, pending := c.Hub.pendingOffline[c.UserID]; pending {
			log.Printf("User %d heartbeat received", c.UserID)
			delete(c.Hub.pendingOffline, c.UserID)
		}
		c.Hub.pendingMutex.Unlock()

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
		case MsgPing:
			c.Hub.mutex.Lock()
			c.Hub.onlineUsers[c.UserID] = time.Now()

			c.Hub.pendingMutex.Lock()
			if _, pending := c.Hub.pendingOffline[c.UserID]; pending {
				log.Printf("User %d ping received", c.UserID)
				delete(c.Hub.pendingOffline, c.UserID)
			}
			c.Hub.pendingMutex.Unlock()

			c.Hub.mutex.Unlock()

			go c.Hub.updateUserLastSeen(c.UserID)

			c.Send <- Message{Type: MsgPong, Timestamp: time.Now()}

		case MsgHeartbeat:
			c.Hub.mutex.Lock()
			c.Hub.onlineUsers[c.UserID] = time.Now()

			c.Hub.pendingMutex.Lock()
			if _, pending := c.Hub.pendingOffline[c.UserID]; pending {
				log.Printf("User %d heartbeat received", c.UserID)
				delete(c.Hub.pendingOffline, c.UserID)
			}
			c.Hub.pendingMutex.Unlock()

			c.Hub.mutex.Unlock()

			go c.Hub.updateUserLastSeen(c.UserID)

			c.Send <- Message{Type: MsgHeartbeatAck, Timestamp: time.Now()}
		case MsgGetOnlineUsers:
			go c.Hub.sendOnlineUsersToClient(c.UserID)
		case MsgGetAllUsers:
			go c.Hub.sendAllUsersWithPresence(c.UserID)
		case MsgPrivateMessage, MsgMarkAsRead, MsgTypingIndicator, MsgGetConversationList:
			// Route to hub for processing
			c.Hub.privateMessage <- msg
		case MsgSetNotificationPage:
			payload, ok := msg.Payload.(map[string]interface{})
			if ok {
				if isOnPage, ok := payload["is_on_page"].(bool); ok {
					c.Hub.SetUserOnNotificationPage(c.UserID, isOnPage)
				}
			}
		case MsgGetConversation:
			// Handle request for conversation history
			go c.handleGetConversation(msg)
		case MsgAuth:
			log.Printf("Auth confirmed for user %d", c.UserID)
		}
	}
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
