package websocket

import (
	"log"
)

func (h *Hub) markUserOfflineInDB(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d offline: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.MarkUserOffline(tx, userID)
	if err != nil {
		log.Printf("Failed to mark user %d as offline: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed to commit transaction for user %d offline: %v", userID, err)
	}
}

func (h *Hub) markUserOnlineInDB(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d online: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.MarkUserOnline(tx, userID)
	if err != nil {
		log.Printf("Failed to mark user %d as online: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed t commit transaction for user %d online: %v", userID, err)
	}
}

func (h *Hub) updateUserLastSeen(userID int64) {
	tx, err := h.db.ExportTx()
	if err != nil {
		log.Printf("Failed to start transaction for user %d last seen: %v", userID, err)
		return
	}
	defer tx.Rollback()

	err = h.db.UpdateUserLastSeen(tx, userID)
	if err != nil {
		log.Printf("Failed to update user %d last seen: %v", userID, err)
		return
	}

	err = tx.Commit()
	if err != nil {
		log.Printf("Failed to commit transaction for user %d last seen: %v", userID, err)
	}
}
