package database

import (
	"database/sql"
	"fmt"
	"log"
	"time"
)

func (db *DataBase) SavePrivateMessage(tx *sql.Tx, senderID, receiverID int64, content string) (int64, error) {
	errorMsg := "save private message: %w"

	log.Printf("SavePrivateMessage: sender=%d, receiver=%d, content='%s'", senderID, receiverID, content)

	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	result, err := exor.ExecContext(
		ctx,
		INSERT_PRIVATE_MESSAGE,
		senderID,
		receiverID,
		content,
		time.Now(),
		false,
	)
	if err != nil {
		log.Printf("SavePrivateMessage error: %v", err)
		return 0, fmt.Errorf(errorMsg, err)
	}

	messageID, err := result.LastInsertId()
	if err != nil {
		log.Printf("SavePrivateMessage LastInsertId error: %v", err)
		return 0, fmt.Errorf(errorMsg, err)
	}

	log.Printf("SavePrivateMessage success: messageID=%d", messageID)
	return messageID, nil
}

func (db *DataBase) GetUnreadMessages(userID int64) ([]map[string]any, error) {
	errorMsg := "get unread messages: %w"

	ctx, cancel, exor := db.newCtxTx(nil)
	defer cancel()

	rows, err := exor.QueryContext(
		ctx,
		GET_UNREAD_MESSAGES,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf(errorMsg, err)
	}
	defer rows.Close()

	var messages []map[string]any
	for rows.Next() {
		var id, senderID int64
		var content, senderName string
		var timestamp time.Time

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

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf(errorMsg, err)
	}

	return messages, nil
}

func (db *DataBase) GetUnreadCountBetween(receiverID, senderID int64) (int, error) {
	ctx, cancel, exor := db.newCtxTx(nil)
	defer cancel()

	var count int
	err := exor.QueryRowContext(ctx, `
        SELECT COUNT(*) 
        FROM private_messages 
        WHERE receiver_id = ? AND sender_id = ? AND is_read = FALSE
    `, receiverID, senderID).Scan(&count)
	if err != nil {
		return 0, err
	}
	return count, nil
}

func (db *DataBase) MarkMessageAsRead(tx *sql.Tx, messageID int64) error {
	errorMsg := "mark message as read: %w"

	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	_, err := exor.ExecContext(
		ctx,
		MARK_MESSAGE_READ,
		messageID,
	)
	if err != nil {
		return fmt.Errorf(errorMsg, err)
	}

	return nil
}

func (db *DataBase) GetConversation(user1ID, user2ID int64, limit, offset int) ([]map[string]any, error) {
	errorMsg := "get conversation: %w"

	ctx, cancel, exor := db.newCtxTx(nil)
	defer cancel()

	rows, err := exor.QueryContext(
		ctx,
		GET_CONVERSATION,
		user1ID,
		user2ID,
		user2ID,
		user1ID,
		limit,
		offset,
	)
	if err != nil {
		log.Printf("GetConversation query error: %v", err)
		return nil, fmt.Errorf(errorMsg, err)
	}
	defer rows.Close()

	var messages []map[string]any
	for rows.Next() {
		var id, senderID, receiverID int64
		var content, senderName, receiverName string
		var timestamp time.Time
		var isRead bool

		err := rows.Scan(
			&id,
			&senderID,
			&receiverID,
			&content,
			&timestamp,
			&isRead,
			&senderName,
			&receiverName,
		)
		if err != nil {
			log.Printf("GetConversation scan error: %v", err)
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

	if err = rows.Err(); err != nil {
		log.Printf("GetConversation rows error: %v", err)
		return nil, fmt.Errorf(errorMsg, err)
	}

	log.Printf("GetConversation returning %d messages", len(messages))

	return messages, nil
}

func (db *DataBase) GetConversationList(userID int64, limit, offset int) ([]map[string]any, error) {
	errorMsg := "get conversation list: %w"

	ctx, cancel, exor := db.newCtxTx(nil)
	defer cancel()

	rows, err := exor.QueryContext(
		ctx,
		GET_CONVERSATION_LIST,
		userID,
		userID,
		userID,
		userID,
		userID,
		userID,
		userID,
		limit,
		offset,
	)
	if err != nil {
		return nil, fmt.Errorf(errorMsg, err)
	}
	defer rows.Close()

	var conversations []map[string]any
	for rows.Next() {
		var otherUserID int64
		var otherUserName string
		var lastMessageContent string
		var unreadCount int
		var lastTimestamp interface{}

		err := rows.Scan(&otherUserID, &otherUserName, &lastMessageContent, &unreadCount, &lastTimestamp)
		if err != nil {
			log.Printf("GetConversationList scan error: %v", err)
			continue
		}

		conversations = append(conversations, map[string]any{
			"user_id":           otherUserID,
			"user_name":         otherUserName,
			"last_message":      lastMessageContent,
			"unread_count":      unreadCount,
			"last_message_time": lastTimestamp,
		})
	}

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf(errorMsg, err)
	}

	return conversations, nil
}
