package websocket

import (
	"log"
	"sort"
	"time"
)

type UserPresenceData struct {
	ID              int64      `json:"id"`
	UserName        string     `json:"user_name"`
	ProfilePic      string     `json:"profile_pic"`
	Online          bool       `json:"online"`
	LastSeen        time.Time  `json:"last_seen"`
	UnreadCount     int        `json:"unread_count"`
	LastMessageTime *time.Time `json:"last_message_time"`
	HasUnread       bool       `json:"has_unread"`
}

type ConversationPriorityData struct {
	UserID          int64      `json:"user_id"`
	LastMessageTime *time.Time `json:"last_message_time"`
	UnreadCount     int        `json:"unread_count"`
}

func (h *Hub) SendUserListUpdate(targetUserID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user list update: %v", err)
		return
	}
	defer tx.Rollback()

	allUsers, err := h.db.GetAllUsersWithPresence(tx)
	if err != nil {
		log.Printf("Failed to get all users: %v", err)
		return
	}

	conversations, err := h.messageRepo.GetConversationList(targetUserID, 100, 0)
	if err != nil {
		log.Printf("Failed to get conversation list for user: %d: %v", targetUserID, err)
		return
	}

	tx.Commit()

	unreadMap := make(map[int64]int)
	lastMessageMap := make(map[int64]time.Time)

	for _, conv := range conversations {
		if otherUserId, ok := conv["user_id"].(int64); ok {
			if unreadCount, ok := conv["unread_count"].(int64); ok {
				unreadMap[otherUserId] = int(unreadCount)
			}

			switch v := conv["last_message_time"].(type) {
			case time.Time:
				lastMessageMap[otherUserId] = v

			case string:
				if t, err := time.Parse(time.RFC3339Nano, v); err == nil {
					lastMessageMap[otherUserId] = t
				} else {
					log.Printf("Failed to parse last_message_time string: %q, error: %v", v, err)
				}

			case []byte:
				if t, err := time.Parse(time.RFC3339Nano, string(v)); err == nil {
					lastMessageMap[otherUserId] = t
				} else {
					log.Printf("Failed to parse last_message_time bytes: %s, error: %v", string(v), err)
				}
			}
		}
	}

	// TEMP
	for id, t := range lastMessageMap {
		log.Printf("user %d last message at %s", id, t)
	}

	usersList := make([]UserPresenceData, 0, len(allUsers))

	for _, user := range allUsers {
		if user.ID == targetUserID {
			continue
		}

		unreadCount := unreadMap[user.ID]
		hasUnread := unreadCount > 0
		lastMessageTime := lastMessageMap[user.ID]
		var lastMsgPtr *time.Time
		if !lastMessageTime.IsZero() {
			lastMsgPtr = &lastMessageTime
		}

		// TEMP, DEBUG
		log.Printf(
			"conv user=%d last_message_time=%v (%T)",
			user.ID,
			lastMessageTime,
			lastMessageTime,
		)

		usersList = append(usersList, UserPresenceData{
			ID:              user.ID,
			UserName:        user.UserName,
			ProfilePic:      user.ProfilePic,
			Online:          user.IsOnline,
			LastSeen:        user.LastSeen,
			UnreadCount:     unreadCount,
			HasUnread:       hasUnread,
			LastMessageTime: lastMsgPtr,
		})
	}

	h.sortUsersByPriority(usersList)
	message := Message{
		Type:      MsgUserListUpdate,
		Timestamp: time.Now(),
		Payload: map[string]interface{}{
			"users": usersList,
			"count": len(usersList),
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[targetUserID] {
		select {
		case client.Send <- message:
			log.Printf("Sent user list update to user %d with %d users", targetUserID, len(usersList))
		default:
			log.Printf("Client %d channel full, skipping user list update", targetUserID)
		}
	}
}

func (h *Hub) sortUsersByPriority(users []UserPresenceData) {
	sort.Slice(users, func(i, j int) bool {
		timeI := users[i].LastMessageTime
		timeJ := users[j].LastMessageTime

		hasMessagesI := timeI != nil
		hasMessagesJ := timeJ != nil

		if hasMessagesI != hasMessagesJ {
			return hasMessagesI
		}

		// Newest message first
		if hasMessagesI && hasMessagesJ {
			return timeI.After(*timeJ)
		}

		// Online users first
		if users[i].Online != users[j].Online {
			return users[i].Online
		}

		// Alphabetical fallback
		return users[i].UserName < users[j].UserName
	})
}

func (h *Hub) SendUnreadCountUpdate(targetUserID, conversationPartnerID int64, unreadCount int) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	message := Message{
		Type:      MsgUnreadCountUpdate,
		Timestamp: time.Now(),
		Payload: UnreadCountUpdatePayload{
			UserID:      conversationPartnerID,
			UnreadCount: unreadCount,
			HasUnread:   unreadCount > 0,
		},
	}

	for client := range h.clients[targetUserID] {
		select {
		case client.Send <- message:
			log.Printf("Sent unread count update to user %d for conversation with %d: %d unread", targetUserID, conversationPartnerID, unreadCount)
		default:
			log.Printf("Client %d channel full, skipping unread count update", targetUserID)
		}
	}
}

func (h *Hub) SendUserPriorityBoost(targetUserID, conversationPartnerID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for priority boost: %v", err)
		return
	}
	defer tx.Rollback()

	userPresence, err := h.db.GetUserPresence(tx, conversationPartnerID)
	if err != nil {
		log.Printf("Failed to get user presence for user %d: %v", conversationPartnerID, err)
		return
	}

	tx.Commit()

	message := Message{
		Type:      MsgUserPriorityBoost,
		Timestamp: time.Now(),
		Payload: UserPriorityBoostPayload{
			UserID:      conversationPartnerID,
			UserName:    userPresence.UserName,
			ProfilePic:  userPresence.ProfilePic,
			HasUnread:   true,
			BoostReason: "new_message",
		},
	}

	h.mutex.RLock()
	defer h.mutex.RUnlock()

	for client := range h.clients[targetUserID] {
		select {
		case client.Send <- message:
			log.Printf("Sent priority boost to user %d for conversation with %d", targetUserID, conversationPartnerID)
		default:
			log.Printf("Client %d channel full, skipping priority boost", targetUserID)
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
