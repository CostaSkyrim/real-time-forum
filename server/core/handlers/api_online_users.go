package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"

	"forum/persistence/database"
	"forum/server/core/config"
)

// OnlineUsersResponse represents the response structure for online users
type OnlineUsersResponse struct {
	Users []UserOnlineInfo `json:"users"`
}

// UserOnlineInfo represents basic info about an online user
type UserOnlineInfo struct {
	ID         int64  `json:"id"`
	UserName   string `json:"user_name"`
	ProfilePic string `json:"profile_pic"`
}

// GetOnlineUsersHandler returns a list of currently online users
// For now, this returns all active users from the database
// Once WebSocket tracking is implemented, this should only return users with active connections
func GetOnlineUsersHandler(writer http.ResponseWriter, request *http.Request, db *database.DataBase, activeUser *config.User) {
	users, err := getAllActiveUsers(db)
	if err != nil {
		fmt.Println("Error getting online users:", err)
		users = []UserOnlineInfo{} // Return empty list on error
	}

	response := OnlineUsersResponse{
		Users: users,
	}

	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(http.StatusOK)

	if err := json.NewEncoder(writer).Encode(response); err != nil {
		fmt.Println("Failed to encode online users response:", err)
	}
}

// getAllActiveUsers fetches all active users from the database
func getAllActiveUsers(db *database.DataBase) ([]UserOnlineInfo, error) {
	users, err := db.GetAllActiveUsers()
	if err != nil {
		return nil, err
	}

	var result []UserOnlineInfo
	for _, u := range users {
		pic := "default_pfp.jpg"
		if u.ProfilePic != nil && *u.ProfilePic != "" {
			pic = *u.ProfilePic
		}

		result = append(result, UserOnlineInfo{
			ID:         u.ID,
			UserName:   u.UserName,
			ProfilePic: pic,
		})
	}

	return result, nil
}
