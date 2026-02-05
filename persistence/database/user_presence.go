package database

import (
	"database/sql"
	"fmt"
	"time"
)

type UserPresence struct {
	ID         int64     `json:"id"`
	UserName   string    `json:"user_name"`
	ProfilePic string    `json:"profile_pic"`
	IsOnline   bool      `json:"is_online"`
	LastSeen   time.Time `json:"last_seen"`
}

func (db *DataBase) MarkUserOnline(tx *sql.Tx, userID int64) error {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	result, err := exor.ExecContext(ctx, MARK_USER_ONLINE, time.Now(), userID)
	if err != nil {
		return fmt.Errorf("mark user online: %w", err)
	}

	return CatchNoRowsErr(result)
}

func (db *DataBase) MarkUserOffline(tx *sql.Tx, userID int64) error {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	result, err := exor.ExecContext(ctx, MARK_USER_OFFLINE, time.Now(), userID)
	if err != nil {
		return fmt.Errorf("mark user offline: %w", err)
	}

	return CatchNoRowsErr(result)
}

func (db *DataBase) UpdateUserLastSeen(tx *sql.Tx, userID int64) error {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	result, err := exor.ExecContext(ctx, UPDATE_USER_LAST_SEEN, time.Now(), userID)
	if err != nil {
		return fmt.Errorf("update user last seen: %w", err)
	}

	return CatchNoRowsErr(result)
}

func (db *DataBase) GetOnlineUsers(tx *sql.Tx) ([]UserPresence, error) {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	rows, err := exor.QueryContext(ctx, GET_ONLINE_USERS)
	if err != nil {
		return nil, fmt.Errorf("get online users: %w", err)
	}
	defer rows.Close()

	var users []UserPresence
	for rows.Next() {
		var user UserPresence
		err := rows.Scan(&user.ID, &user.UserName, &user.ProfilePic, &user.IsOnline, &user.LastSeen)
		if err != nil {
			continue
		}
		users = append(users, user)
	}

	return users, nil
}

func (db *DataBase) GetAllUsersWithPresence(tx *sql.Tx) ([]UserPresence, error) {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	rows, err := exor.QueryContext(ctx, GET_ALL_USERS_WITH_PRESENCE)
	if err != nil {
		return nil, fmt.Errorf("get all users with presence: %w", err)
	}
	defer rows.Close()

	var users []UserPresence
	for rows.Next() {
		var user UserPresence
		err := rows.Scan(&user.ID, &user.UserName, &user.ProfilePic, &user.IsOnline, &user.LastSeen)
		if err != nil {
			continue
		}
		users = append(users, user)
	}

	return users, nil
}

func (db *DataBase) GetUserPresence(tx *sql.Tx, userID int64) (UserPresence, error) {
	ctx, cancel, exor := db.newCtxTx(tx)
	defer cancel()

	var user UserPresence
	err := exor.QueryRowContext(ctx, GET_USER_PRESENCE, userID).Scan(
		&user.ID, &user.UserName, &user.ProfilePic, &user.IsOnline, &user.LastSeen,
	)
	if err != nil {
		return UserPresence{}, fmt.Errorf("get user presence: %w", err)
	}

	return user, nil
}
