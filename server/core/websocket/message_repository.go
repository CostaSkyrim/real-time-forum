package websocket

import (
	"forum/persistence/database"
	"time"
)

type MessageRepository struct {
	db *database.DataBase
}

func NewMessageRepository(db *database.DataBase) *MessageRepository {
	return &MessageRepository{db: db}
}

func (r *MessageRepository) SavePrivateMessages(senderID, receiverID int64, content string) (int64, error) {
	result, err := r.db.DB.Exec(`
		INSERT INTO private_messages (senderID, receiverID, content, timestamp)
		VALUES (?, ?, ?, ?)`,
		senderID, receiverID, content, time.Now(),
	)
	if err != nil {
		return 0, err
	}

	return result.LastInsertId()
}

func (r *MessageRepository) GetUnreadMessages(userID int64) ([]map[string]any, error) {
	rows, err := r.db.DB.Query(`
		SELECT
			pm.id,
			pm.sender_id,
			pm.content,
			pm.timestamp,
			u.username as sender_name
		FROM private_messages pm
		JOIN users u ON pm.sender_id = u.id
		WHERE pm.receiver_id = ? AND pm.is_read = FALSE
		ORDER BY pm.timestamp ASC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var messages []map[string]any
	for rows.Next() {
		var id, senderID int64
		var content, timestamp, senderName string

		err := rows.Scan(&id, &senderID, &content, &timestamp, &senderName)
		if err != nil {
			continue
		}

		messages = append(messages, map[string]any{
			"id":          id,
			"sender_id":   senderID,
			"sender_name": senderName,
			"content":     content,
			"timestamp":   timestamp,
			"type":        "private_message",
		})
	}

	return messages, nil
}

func (r *MessageRepository) MarkMessagesAsRead(messageID int64) error {
	_, err := r.db.DB.Exec(`
		UPDATE private_messages
		SET is_read = true
		WHERE id = ?`,
		messageID,
	)
	return err
}

func (r *MessageRepository) GetConversation(user1ID, user2ID int64, limit, offset int) ([]map[string]any, error) {
	rows, err := r.db.DB.Query(`
		SELECT
			pm.id,
			pm.sender_id,
			pm.receiver_id,
			pm.content,
			pm.timestamp,
			pm.is_read,
			sender.username as sender_name,
			receiver.username as receiver_name
		FROM private_messages pm
		JOIN users sender ON pm.sender_id = sender.id
		JOIN users receiver ON pm.receiver_id = receiver.id
		WHERE (pm.sender_id = ? AND pm.receiver_id = ?)
		   OR (pm.sender_id = ? AND pm.receiver_id = ?)
		ORDER BY pm.timestamp DESC
		LIMIT ? OFFSET ?`,
		user1ID, user2ID, user2ID, user1ID, limit, offset,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var messages []map[string]any
	for rows.Next() {
		var id, senderID, receiverID int64
		var content, timestamp string
		var isRead bool
		var senderName, receiverName string

		err := rows.Scan(&id, &senderID, &receiverID, &content, &timestamp, &isRead, &senderName, &receiverName)
		if err != nil {
			continue
		}

		messages = append(messages, map[string]any{
			"id":            id,
			"sender_id":     senderID,
			"sender_name":   senderName,
			"receiver_id":   receiverID,
			"receiver_name": receiverName,
			"content":       content,
			"timestamp":     timestamp,
			"is_read":       isRead,
			"type":          "private_message",
		})
	}

	return messages, nil
}
