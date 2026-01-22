package database

import (
	"database/sql"
	"fmt"
	"time"
)

func (db *DataBase) SavePrivateMessage(tx *sql.Tx, senderID, receiverID int64, content string) (int64, error) {
	errorMsg := "save private message: %w"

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
		return 0, fmt.Errorf(errorMsg, err)
	}

	messageID, err := result.LastInsertId()
	if err != nil {
		return 0, fmt.Errorf(errorMsg, err)
	}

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
		user1ID,
		user2ID,
		limit,
		offset,
	)

	if err != nil {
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
		return nil, fmt.Errorf(errorMsg, err)
	}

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
		var lastTimestamp time.Time

		err := rows.Scan(&otherUserID, &otherUserName, &lastMessageContent, &unreadCount, &lastTimestamp)
		if err != nil {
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
