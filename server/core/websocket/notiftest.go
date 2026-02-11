package websocket

import (
	"log"
	"time"
)

type UserPresenceData struct {
	ID              int64     `json:"id"`
	UserName        string    `json:"user_name"`
	ProfilePic      string    `json:"profile_pic"`
	Online          bool      `json:"online"`
	LastSeen        time.Time `json:"last_seen"`
	UnreadCount     int       `json:"unread_count"`
	LastMessageTime time.Time `json:"last_message_time,omitempty"`
	HasUnread       bool      `json:"has_unread"`
}

type ConversationPriorityData struct {
	UserID          int64     `json:"user_id"`
	LastMessageTime time.Time `json:"last_message_time"`
	UnreadCount     int       `json:"unread_count"`
}

func (h *Hub) SendUserListUpdate(targetUserID int64) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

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

			if lastMessage, ok := conv["last_message_time"].(time.Time); ok {
				lastMessageMap[otherUserId] = lastMessage
			}
		}
	}

	usersList := make([]UserPresenceData, 0, len(allUsers))

	for _, user := range allUsers {
		if user.ID == targetUserID {
			continue
		}

		unreadCount := unreadMap[user.ID]
		hasUnread := unreadCount > 0
		lastMessageTime := lastMessageMap[user.ID]

		usersList = append(usersList, UserPresenceData{
			ID:              user.ID,
			UserName:        user.UserName,
			ProfilePic:      user.ProfilePic,
			Online:          user.IsOnline,
			LastSeen:        user.LastSeen,
			UnreadCount:     unreadCount,
			HasUnread:       hasUnread,
			LastMessageTime: lastMessageTime,
		})
	}

	usersList = h.sortUsersByPriority(usersList, unreadMap, lastMessageMap)

	if client, ok := h.clients[targetUserID]; ok {
		message := Message{
			Type:      "user_list_update",
			Timestamp: time.Now(),
			Payload: map[string]interface{}{
				"users": usersList,
				"count": len(usersList),
			},
		}

		select {
		case client.Send <- message:
			log.Printf("Sent user list update to user %d with %d users", targetUserID, len(usersList))
		default:
			log.Printf("Client %d channel full, skipping user list update", targetUserID)
		}
	}
}

func (h *Hub) sortUsersByPriority(users []UserPresenceData, unreadMap map[int64]int, lastMessageMap map[int64]time.Time) []UserPresenceData {
	unreadUsers := make([]UserPresenceData, 0)
	onlineUsers := make([]UserPresenceData, 0)
	offlineUsers := make([]UserPresenceData, 0)

	for _, user := range users {
		if user.HasUnread {
			unreadUsers = append(unreadUsers, user)
		} else if user.Online {
			onlineUsers = append(onlineUsers, user)
		} else {
			offlineUsers = append(offlineUsers, user)
		}
	}

	for i := 0; i < len(unreadUsers)-1; i++ {
		for j := i + 1; j < len(unreadUsers); j++ {
			timeI := lastMessageMap[unreadUsers[i].ID]
			timeJ := lastMessageMap[unreadUsers[j].ID]
			if timeI.Before(timeJ) {
				unreadUsers[i], unreadUsers[j] = unreadUsers[j], unreadUsers[i]
			}
		}
	}

	for i := 0; i < len(onlineUsers)-1; i++ {
		for j := i + 1; j < len(onlineUsers); j++ {
			if onlineUsers[i].UserName > onlineUsers[j].UserName {
				onlineUsers[i], onlineUsers[j] = onlineUsers[j], onlineUsers[i]
			}
		}
	}

	for i := 0; i < len(offlineUsers)-1; i++ {
		for j := i + 1; j < len(offlineUsers); j++ {
			if offlineUsers[i].LastSeen.Before(offlineUsers[j].LastSeen) {
				offlineUsers[i], offlineUsers[j] = offlineUsers[j], offlineUsers[i]
			}
		}
	}

	result := make([]UserPresenceData, 0, len(users))
	result = append(result, unreadUsers...)
	result = append(result, onlineUsers...)
	result = append(result, offlineUsers...)

	return result
}

func (h *Hub) SendUnreadCountUpdate(targetUserID, conversationPartnerID int64, unreadCount int) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	if client, ok := h.clients[targetUserID]; ok {
		message := Message{
			Type:      "unread_count_update",
			Timestamp: time.Now(),
			Payload: map[string]interface{}{
				"user_id":      conversationPartnerID,
				"unread_count": unreadCount,
				"has_unread":   unreadCount > 0,
			},
		}

		select {
		case client.Send <- message:
			log.Printf("Sent unread count update to user %d for conversation with %d: %d unread", targetUserID, conversationPartnerID, unreadCount)
		default:
			log.Printf("Client %d channel full, skipping unread count update", targetUserID)
		}
	}
}

func (h *Hub) SendUserPriorityBoost(targetUserID, conversationPartnerID int64) {
	h.mutex.RLock()
	defer h.mutex.RUnlock()

	if client, ok := h.clients[targetUserID]; ok {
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
			Type:      "user_priority_boost",
			Timestamp: time.Now(),
			Payload: map[string]interface{}{
				"user_id":      conversationPartnerID,
				"user_name":    userPresence.UserName,
				"profile_pic":  userPresence.ProfilePic,
				"has_unread":   true,
				"boost_reason": "new_message",
			},
		}

		select {
		case client.Send <- message:
			log.Printf("Sent priority boost to user %d for conversation with %d", targetUserID, conversationPartnerID)
		default:
			log.Printf("Client %d channel full, skipping priority boost", targetUserID)
		}
	}
}
