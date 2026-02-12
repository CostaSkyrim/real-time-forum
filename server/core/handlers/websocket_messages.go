package handlers

import (
	"log"
	"net/http"
	"strconv"
	"time"

	"forum/persistence/database"
	"forum/server/core/config"
	"forum/server/core/websocket"
)

func WebSocketHandler(w http.ResponseWriter, r *http.Request, db *database.DataBase, activeUser *config.User) {
	if activeUser.ID == 0 {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	// Verify user ID from query parameter matches authenticated user
	queryUserIdStr := r.URL.Query().Get("user_id")
	if queryUserIdStr != "" {
		queryUserId, err := strconv.ParseInt(queryUserIdStr, 10, 64)
		if err == nil && queryUserId != activeUser.ID {
			log.Printf("User ID mismatch: query=%d, session=%d\n", queryUserId, activeUser.ID)
			http.Error(w, "Unauthorized: user ID mismatch", http.StatusUnauthorized)
			return
		}
	}

	log.Printf("Message websocket handler for user: %d (confirmed)\n", activeUser.ID)

	conn, err := websocket.Upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("Websocket upgrade error: %v\n", err)
		return
	}

	hub := websocket.GetWebsocketHub()

	client := &websocket.Client{
		UserID: activeUser.ID,
		Hub:    hub,
		Conn:   conn,
		Send:   make(chan websocket.Message, 256),
	}

	// DEBUG
	log.Printf("Created WebSocket client for user ID: %d\n", activeUser.ID)

	// Send welcome message with user ID
	welcomeMsg := websocket.Message{
		Type: "welcome",
		Payload: map[string]interface{}{
			"user_id": activeUser.ID,
			"message": "WebSocket connected",
		},
		Timestamp: time.Now(),
	}

	select {
	case client.Send <- welcomeMsg:
	default:
		log.Printf("Welcome channel full for user %d", activeUser.ID)
	}

	hub.RegisterClient(client)
	defer hub.UnregisterClient(client)

	go client.WritePump()
	client.ReadPump()
}
