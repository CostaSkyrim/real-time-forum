package websocket

import (
	"log"
	"net/http"
	"sync"
	"time"

	"forum/persistence/database"

	"github.com/gorilla/websocket"
)

type Message struct {
	Type       string    `json:"type"`
	Payload    any       `json:"payload"`
	SenderID   int64     `json:"sender_id"`
	ReceiverID int64     `json:"receiver_id,omitempty"`
	Timestamp  time.Time `json:"timestamp"`
	MessageID  string    `json:"message_id,omitempty"`
}

type PrivateMessagePayload struct {
	Content    string `json:"content"`
	ReceiverID int64  `json:"receiver_id"`
}

type NotificationMessage struct {
	Count int `json:"count"`
}

type Client struct {
	UserID int64
	Hub    *Hub
	Conn   *websocket.Conn
	Send   chan Message
}

type Hub struct {
	clients        map[int64]*Client
	register       chan *Client
	unregister     chan *Client
	broadcast      chan Message
	privateMessage chan Message
	mutex          sync.RWMutex
	db             *database.DataBase
}

var Upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

func NewHub(db *database.DataBase) *Hub {
	return &Hub{
		clients:        make(map[int64]*Client),
		register:       make(chan *Client),
		unregister:     make(chan *Client),
		broadcast:      make(chan Message),
		privateMessage: make(chan Message),
		db:             db,
	}
}

func (h *Hub) RegisterClient(client *Client) {
	h.register <- client
}

func (h *Hub) UnregisterClient(client *Client) {
	h.unregister <- client
}

func (h *Hub) BroadcastMessage(message Message) {
	h.broadcast <- message
}

func (h *Hub) Run() {
	for {
		select {
		case client := <-h.register:
			h.mutex.Lock()
			h.clients[client.UserID] = client
			h.mutex.Unlock()
			log.Printf("Client registered: %d", client.UserID)

		case client := <-h.unregister:
			h.mutex.Lock()
			if _, ok := h.clients[client.UserID]; ok {
				delete(h.clients, client.UserID)
				close(client.Send)
			}
			h.mutex.Unlock()
			log.Printf("Client unregistered: %d", client.UserID)

		case message := <-h.broadcast:
			h.mutex.RLock()
			clientsToRemove := make([]int64, 0)
			for userID, client := range h.clients {
				select {
				case client.Send <- message:
				default:
					clientsToRemove = append(clientsToRemove, userID)
				}
			}
			h.mutex.RUnlock()

			if len(clientsToRemove) > 0 {
				h.mutex.Lock()
				for _, userID := range clientsToRemove {
					if client, ok := h.clients[userID]; ok {
						close(client.Send)
						delete(h.clients, userID)
						log.Printf("Removed unresponsive client: %d", userID)
					}
				}
				h.mutex.Unlock()
			}
		}
	}
}

func (c *Client) ReadPump() {
	defer func() {
		c.Hub.UnregisterClient(c)
		c.Conn.Close()
	}()

	c.Conn.SetReadLimit(512)
	c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.Conn.SetPongHandler(func(string) error {
		c.Conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	for {
		var msg Message
		err := c.Conn.ReadJSON(&msg)
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("Websocket error: %v", err)
			}
			break
		}
		// Handle incoming messages if needed
		switch msg.Type {
		case "ping":
			c.Send <- Message{Type: "pong"}
		}
	}
}

func (c *Client) WritePump() {
	ticker := time.NewTicker((54 * time.Second))
	defer func() {
		ticker.Stop()
		c.Conn.Close()
	}()

	for {
		select {
		case message, ok := <-c.Send:
			c.Conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if !ok {
				c.Conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}

			if err := c.Conn.WriteJSON(message); err != nil {
				return
			}

		case <-ticker.C:
			c.Conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := c.Conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
