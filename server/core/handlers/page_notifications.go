package handlers

// handler for home page

import (
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"path"

	"forum/persistence/database"
	"forum/server/core/config"
)

func NotificationsPageHandler(writer http.ResponseWriter, request *http.Request, db *database.DataBase, activeUser *config.User) {
	fmt.Println("NotificationsPage handler called!")

	isSPA := request.Header.Get("X-Requested-With") == "XMLHttpRequest" ||
		request.URL.Query().Get("partial") == "true"

	activeUserIsLoggedIn := *activeUser != config.User{}

	tx, _ := db.ExportTx()
	defer tx.Rollback()

	hasUnseen, notifications, _, unSeenNotificationCount, err := db.GetNotifications(tx, activeUser.ID, 15, 0)
	if err != nil {
		fmt.Println("Error getting notifications: ", err)
		showErrorPage(writer, *activeUser, activeUserIsLoggedIn, http.StatusInternalServerError, "500 - Internal Server Error")
		return
	}

	notificationsJson, err := json.Marshal(notifications)
	if err != nil {
		fmt.Println("unable to marshal notifications: ", err)
		showErrorPage(writer, *activeUser, activeUserIsLoggedIn, http.StatusBadRequest, "400 - Bad Request")
		return
	}

	if hasUnseen {
		err = db.AllNotificationsSeen(tx, activeUser.ID)
		if err != nil {
			log.Fatal(err)
		}
	}

	err = tx.Commit()
	if err != nil {
		log.Print("notifications page handler: Transaction Failure", err)
		showErrorPage(writer, *activeUser, activeUserIsLoggedIn, http.StatusInternalServerError, "500 - Internal Server Error")
		return
	}

	data := struct {
		GenericResponse
		NotificationsJson string
	}{
		GenericResponse: GenericResponse{
			IsLoggedIn:        activeUserIsLoggedIn,
			ActiveUser:        activeUser,
			ActiveUsername:    activeUser.UserName,
			ActiveProfilePic:  activeUser.ProfilePic,
			NotificationAlert: hasUnseen,
			NotificationCount: unSeenNotificationCount,
			ActiveUserRole:    activeUser.Role,
		},
		NotificationsJson: string(notificationsJson),
	}

	if isSPA {
		templatePath := path.Join("web", "templates", "notificationfeed-partial.html")
		tmpl, err := template.ParseFiles(templatePath)
		if err != nil {
			log.Printf("Error parsing partial template: %v", err)
			jsonProblemResponder(writer, http.StatusInternalServerError, "", "500 - internal server error")
			return
		}

		writer.Header().Set("Content-Type", "text/html")
		tmpl.Execute(writer, data)
	} else {
		templatePath := path.Join("web", "templates", "indexNotifications.html")
		modulesTemplatePath := path.Join("web", "static", "modules.html")

		tmpl, err := template.ParseFiles(templatePath, modulesTemplatePath)
		if err != nil {
			log.Printf("Error parsing template: %v", err)
			showErrorPage(writer, *activeUser, activeUserIsLoggedIn, http.StatusInternalServerError, "500 - internal server error")
			return
		}

		tmpl.ExecuteTemplate(writer, "indexNotifications.html", data)
	}
}
