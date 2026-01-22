package handlers

import (
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"forum/persistence/database"
	"forum/server/core/config"
	"forum/server/core/websocket"
)

var (
	hub     *websocket.Hub
	hubOnce sync.Once
)

func GetWebSocketHub(db *database.DataBase) *websocket.Hub {
	hubOnce.Do(func() {
		hub = websocket.NewHub(db)
		go hub.Run()
	})
	return hub
}

func NotificationWebSocketHandler(writer http.ResponseWriter, request *http.Request, db *database.DataBase, activeUser *config.User) {
	fmt.Println("Notification websocket handler called!")

	conn, err := websocket.Upgrader.Upgrade(writer, request, nil)
	if err != nil {
		fmt.Printf("Websocket upgrade error: %v\n", err)
		return
	}

	hub := GetWebSocketHub(db)

	client := &websocket.Client{
		UserID: activeUser.ID,
		Hub:    hub,
		Conn:   conn,
		Send:   make(chan websocket.Message, 256),
	}

	hub.RegisterClient(client)

	go func() {
		hasUnseen, count, err := db.CountNotifications(nil, nil, int(activeUser.ID))
		if err != nil {
			log.Printf("Failed to get initial notification count for user %d: %v", activeUser.ID, err)
			return
		}

		if hasUnseen {
			select {
			case client.Send <- websocket.Message{
				Type: "notification_count",
				Payload: websocket.NotificationMessage{
					Count: count,
				},
			}:
			case <-time.After(5 * time.Second):
				log.Printf("Timeout sending notification count to user ID %d", activeUser.ID)
			}
		}
	}()

	go client.WritePump()
	client.ReadPump()
}
