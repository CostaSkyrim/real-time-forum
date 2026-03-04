package websocket

import (
	"database/sql"
	"forum/persistence/database"
)

type MessageRepository struct {
	db *database.DataBase
}

func NewMessageRepository(db *database.DataBase) *MessageRepository {
	return &MessageRepository{db: db}
}

func (r *MessageRepository) SavePrivateMessage(senderID, receiverID int64, content string) (int64, error) {
	return r.db.SavePrivateMessage(nil, senderID, receiverID, content)
}

func (r *MessageRepository) SavePrivateMessageTx(tx *sql.Tx, senderID, receiverID int64, content string) (int64, error) {
	return r.db.SavePrivateMessage(tx, senderID, receiverID, content)
}

func (r *MessageRepository) GetUnreadMessages(userID int64) ([]map[string]any, error) {
	return r.db.GetUnreadMessages(userID)
}

func (r *MessageRepository) GetUnreadCountBetween(receiverID, senderID int64) (int, error) {
	return r.db.GetUnreadCountBetween(receiverID, senderID)
}

func (r *MessageRepository) MarkMessageAsRead(messageID int64) error {
	return r.db.MarkMessageAsRead(nil, messageID)
}

func (r *MessageRepository) MarkMessageAsReadTx(tx *sql.Tx, messageID int64) error {
	return r.db.MarkMessageAsRead(tx, messageID)
}

func (r *MessageRepository) GetConversation(user1ID, user2ID int64, limit, offset int) ([]map[string]any, error) {
	return r.db.GetConversation(user1ID, user2ID, limit, offset)
}

func (r *MessageRepository) GetConversationList(userID int64, limit, offset int) ([]map[string]any, error) {
	return r.db.GetConversationList(userID, limit, offset)
}
