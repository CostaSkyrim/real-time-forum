package websocket

import "time"

const (
	// Presence and status messages
	MsgPresenceUpdate    = "presence_update"
	MsgOnlineUsers       = "online_users"
	MsgAllUsers          = "all_users"
	MsgUserListUpdate    = "user_list_update"
	MsgUserPriorityBoost = "user_priority_boost"

	// Heartbeat messages
	MsgPing         = "ping"
	MsgPong         = "pong"
	MsgHeartbeat    = "heartbeat"
	MsgHeartbeatAck = "heartbeat_ack"

	// Private Messaging
	MsgPrivateMessage      = "private_message"
	MsgMessageSent         = "message_sent"
	MsgConversationList    = "conversation_list"
	MsgConversationHistory = "conversation_history"
	MsgGetConversationList = "get_conversation_list"
	MsgGetConversation     = "get_conversation"

	// Read receipts and Typing
	MsgMarkAsRead        = "mark_as_read"
	MsgTypingIndicator   = "typing_indicator"
	MsgUnreadMessages    = "unread_messages"
	MsgUnreadCountUpdate = "unread_count_update"

	// Notifications
	MsgNotificationCount   = "notification_count"
	MsgNewNotification     = "new_notification"
	MsgSetNotificationPage = "set_notification_page"

	// User Requests
	MsgGetOnlineUsers = "get_online_users"
	MsgGetAllUsers    = "get_all_users"
	MsgAuth           = "auth"
)

type PresenceUpdatePayload struct {
	UserID     int64     `json:"user_id"`
	UserName   string    `json:"user_name"`
	ProfilePic string    `json:"profile_pic"`
	Online     bool      `json:"online"`
	LastSeen   time.Time `json:"last_seen"`
}

type PrivateMessagePayload struct {
	ID        int64     `json:"id"`
	Content   string    `json:"content"`
	SenderID  int64     `json:"sender_id"`
	Timestamp time.Time `json:"timestamp"`
}

type MessageSentPayload struct {
	MessageID  int64     `json:"message_id"`
	ReceiverID int64     `json:"receiver_id"`
	Status     string    `json:"status"`
	Timestamp  time.Time `json:"timestamp"`
}

type TypingIndicatorPayload struct {
	SenderID int64 `json:"sender_id"`
	IsTyping bool  `json:"is_typing"`
}

type NotificationCountPayload struct {
	Count int `json:"count"`
}

type UnreadCountUpdatePayload struct {
	UserID      int64 `json:"user_id"`
	UnreadCount int   `json:"unread_count"`
	HasUnread   bool  `json:"has_unread"`
}

type UserPriorityBoostPayload struct {
	UserID      int64  `json:"user_id"`
	UserName    string `json:"user_name"`
	ProfilePic  string `json:"profile_pic"`
	HasUnread   bool   `json:"has_unread"`
	BoostReason string `json:"boost_reason"`
}

type ConversationListPayload struct {
	Conversations []map[string]any `json:"conversations"`
	HasMore       bool             `json:"has_more,omitempty"`
	Offset        int              `json:"offset,omitempty"`
	Limit         int              `json:"limit,omitempty"`
}

type ConversationHistoryPayload struct {
	UserID   int64            `json:"user_id"`
	Messages []map[string]any `json:"messages"`
	HasMore  bool             `json:"has_more"`
	Offset   int              `json:"offset"`
	Limit    int              `json:"limit"`
}
