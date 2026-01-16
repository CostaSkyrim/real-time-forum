package events

import "sync"

type EventType string

const (
	EventNotificationCreated EventType = "notification_created"
	EventUserLoggedIn        EventType = "user_logged_in"
)

type Event struct {
	Type EventType
	Data interface{}
}

type NotificationCreatedEvent struct {
	UserID int64
}

type EventHandler func(event Event)

type EventBus struct {
	handlers map[EventType][]EventHandler
	mu       sync.RWMutex
}

var (
	bus  *EventBus
	once sync.Once
)

func GetEventBus() *EventBus {
	once.Do(func() {
		bus = &EventBus{
			handlers: make(map[EventType][]EventHandler),
		}
	})
	return bus
}

func (eb *EventBus) Subscribe(eventType EventType, handler EventHandler) {
	eb.mu.Lock()
	defer eb.mu.Unlock()
	eb.handlers[eventType] = append(eb.handlers[eventType], handler)
}

func (eb *EventBus) Publish(event Event) {
	eb.mu.RLock()
	handlers := eb.handlers[event.Type]
	eb.mu.RUnlock()

	for _, handler := range handlers {
		go handler(event)
	}
}

func PublishNotificationCreated(userID int64) {
	GetEventBus().Publish(Event{
		Type: EventNotificationCreated,
		Data: NotificationCreatedEvent{
			UserID: userID,
		},
	})
}
