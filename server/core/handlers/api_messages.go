package handlers

import (
	"encoding/json"
	"forum/persistence/database"
	"forum/server/core/config"
	"log"
	"net/http"
	"strconv"
	"strings"
)

// Send a private message
func SendMessageHandler(w http.ResponseWriter, r *http.Request, db *database.DataBase, activeUser *config.User) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// User must be logged in
	if activeUser.ID == 0 {
		jsonProblemResponder(w, http.StatusUnauthorized, "", "user not authenticated")
		return
	}

	var req struct {
		ReceiverID int64  `json:"receiver_id"`
		Content    string `json:"content"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonProblemResponder(w, http.StatusBadRequest, "", "failed to parse request body")
		return
	}

	// Validate input
	if req.ReceiverID == 0 {
		jsonProblemResponder(w, http.StatusBadRequest, "", "receiver_id is required")
		return
	}

	if req.Content == "" {
		jsonProblemResponder(w, http.StatusBadRequest, "", "content is required")
		return
	}

	if len(strings.TrimSpace(req.Content)) == 0 {
		jsonProblemResponder(w, http.StatusBadRequest, "", "content cannot be empty")
		return
	}

	// Prevent self-messaging
	if req.ReceiverID == activeUser.ID {
		jsonProblemResponder(w, http.StatusBadRequest, "", "cannot send message to yourself")
		return
	}

	// Save the message
	messageID, err := db.SavePrivateMessage(nil, activeUser.ID, req.ReceiverID, req.Content)
	if err != nil {
		log.Printf("Failed to save message: %v\n", err)
		jsonProblemResponder(w, http.StatusInternalServerError, "", "failed to save message")
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"id":          messageID,
		"sender_id":   activeUser.ID,
		"receiver_id": req.ReceiverID,
		"content":     req.Content,
		"status":      "ok",
	})
}

// Get conversation between two users
func GetConversationHandler(w http.ResponseWriter, r *http.Request, db *database.DataBase, activeUser *config.User) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// User must be logged in
	if activeUser.ID == 0 {
		jsonProblemResponder(w, http.StatusUnauthorized, "", "user not authenticated")
		return
	}

	// Extract user ID from URL path
	// Format: /api/messages/conversation/{userId}
	pathParts := strings.Split(r.URL.Path, "/")
	if len(pathParts) < 5 {
		log.Printf("Invalid path format: %s, parts: %v", r.URL.Path, pathParts)
		jsonProblemResponder(w, http.StatusBadRequest, "", "invalid path format")
		return
	}

	userIDStr := pathParts[4]
	userID, err := strconv.ParseInt(userIDStr, 10, 64)
	if err != nil {
		log.Printf("Failed to parse user ID from path: %s, error: %v", userIDStr, err)
		jsonProblemResponder(w, http.StatusBadRequest, "", "invalid user id")
		return
	}

	// Parse query parameters
	limit := 50
	offset := 0

	if limitStr := r.URL.Query().Get("limit"); limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil && l > 0 && l <= 200 {
			limit = l
		}
	}

	if offsetStr := r.URL.Query().Get("offset"); offsetStr != "" {
		if o, err := strconv.Atoi(offsetStr); err == nil && o >= 0 {
			offset = o
		}
	}

	// Get conversation
	messages, err := db.GetConversation(activeUser.ID, userID, limit, offset)
	if err != nil {
		log.Printf("Failed to get conversation: %v\n", err)
		log.Printf("GetConversation params: activeUser.ID=%d, userID=%d, limit=%d, offset=%d\n", activeUser.ID, userID, limit, offset)
		jsonProblemResponder(w, http.StatusInternalServerError, "", "failed to get conversation")
		return
	}

	log.Printf("GetConversationHandler: Got %d messages for users %d and %d\n", len(messages), activeUser.ID, userID)

	if messages == nil {
		messages = make([]map[string]any, 0)
	}

	// Convert messages for frontend
	responseMessages := make([]map[string]interface{}, 0)
	for _, msg := range messages {
		responseMessages = append(responseMessages, map[string]interface{}{
			"id":        msg["id"],
			"sender_id": msg["sender_id"],
			"content":   msg["content"],
			"timestamp": msg["timestamp"],
			"isSent":    msg["sender_id"] == activeUser.ID, // frontend needs this
		})
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"messages": responseMessages,
		"status":   "ok",
	})
}

// Get list of conversations for a user
func GetConversationListHandler(w http.ResponseWriter, r *http.Request, db *database.DataBase, activeUser *config.User) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// User must be logged in
	if activeUser.ID == 0 {
		jsonProblemResponder(w, http.StatusUnauthorized, "", "user not authenticated")
		return
	}

	// Parse query parameters
	limit := 20
	offset := 0

	if limitStr := r.URL.Query().Get("limit"); limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil && l > 0 && l <= 100 {
			limit = l
		}
	}

	if offsetStr := r.URL.Query().Get("offset"); offsetStr != "" {
		if o, err := strconv.Atoi(offsetStr); err == nil && o >= 0 {
			offset = o
		}
	}

	// Get conversation list
	conversations, err := db.GetConversationList(activeUser.ID, limit, offset)
	if err != nil {
		log.Printf("Failed to get conversation list: %v\n", err)
		jsonProblemResponder(w, http.StatusInternalServerError, "", "failed to get conversation list")
		return
	}

	if conversations == nil {
		conversations = make([]map[string]any, 0)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"conversations": conversations,
		"status":        "ok",
	})
}

// Get unread messages for a user
func GetUnreadMessagesHandler(w http.ResponseWriter, r *http.Request, db *database.DataBase, activeUser *config.User) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// User must be logged in
	if activeUser.ID == 0 {
		jsonProblemResponder(w, http.StatusUnauthorized, "", "user not authenticated")
		return
	}

	// Get unread messages
	messages, err := db.GetUnreadMessages(activeUser.ID)
	if err != nil {
		log.Printf("Failed to get unread messages: %v\n", err)
		jsonProblemResponder(w, http.StatusInternalServerError, "", "failed to get unread messages")
		return
	}

	if messages == nil {
		messages = make([]map[string]any, 0)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"messages": messages,
		"status":   "ok",
	})
}
