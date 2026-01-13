CREATE TABLE User (
    Id INTEGER PRIMARY KEY AUTOINCREMENT,
    UserName TEXT UNIQUE COLLATE NOCASE NOT NULL,
    Email TEXT UNIQUE COLLATE NOCASE NOT NULL,
    PasswordHash TEXT NOT NULL,
    ProfilePic TEXT,
    Bio TEXT,
    Age INTEGER CHECK (Age >= 18 AND Age <= 130) NOT NULL,
    Gender INTEGER CHECK (Gender IN (1, 2, 3)) NOT NULL, -- 1:male, 2:female, 3:other
    FirstName TEXT NOT NULL,
    LastName TEXT NOT NULL,
    TotalKarma INTEGER NOT NULL DEFAULT 0,
    Created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    Removed INTEGER CHECK (Removed IN (1, 0)) DEFAULT 0,
    Deleted INTEGER CHECK (Deleted IN (1, 0)) DEFAULT 0,
    Role INTEGER NOT NULL,
    HasUnseenNotifications BOOLEAN NOT NULL DEFAULT FALSE, --TODO: this seem deprecated
    OAuthSub TEXT DEFAULT NULL,
    Salt TEXT NOT NULL DEFAULT '',
    Banned INTEGER CHECK (Banned IN (1, 0)) DEFAULT 0,
    BanExpDate TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    BanReason TEXT NOT NULL DEFAULT '',
    BannedBy TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_user_oauth_sub ON User(OAuthSub) WHERE OAuthSub IS NOT NULL;
CREATE INDEX idx_user_username ON User (UserName);
