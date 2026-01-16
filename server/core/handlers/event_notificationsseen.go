package handlers

import (
	"fmt"
	"net/http"

	"forum/persistence/database"
	"forum/server/core/config"
)

// lets the server know which notifications the user has seen
func NotificationsSeenHandler(writer http.ResponseWriter, request *http.Request, db *database.DataBase, activeUser *config.User) {
	fmt.Println("notificationsSeen Handler called!")

	type notificationsSeenRequest struct {
		NotificationIds []int64 `json:"notification_ids"`
	}

	notificationsSeenReq := &notificationsSeenRequest{}
	err := jsonRequestExtractor(request, notificationsSeenReq)
	if err != nil {
		jsonProblemResponder(writer, http.StatusBadRequest, "", "see handler: "+err.Error())
		return
	}

	if len(notificationsSeenReq.NotificationIds) > 0 {
		tx, err := db.ExportTx()
		if err != nil {
			jsonProblemResponder(writer, http.StatusInternalServerError, "", "failed to start transaction")
			return
		}
		defer tx.Rollback()

		err = db.MarkNotificationsAsSeen(tx, activeUser.ID, notificationsSeenReq.NotificationIds)
		if err != nil {
			jsonProblemResponder(writer, http.StatusInternalServerError, "", "failed to mark notifications as seen")
			return
		}

		err = tx.Commit()
		if err != nil {
			jsonProblemResponder(writer, http.StatusInternalServerError, "", "failed to commit transaction")
			return
		}
	}

	data := struct {
		Success bool `json:"success"`
	}{
		Success: true,
	}

	err = jsonOkResponder(writer, data)
	if err != nil {
		fmt.Println("NotificationsSeenHandler: Failed to send final response!")
	}
}
