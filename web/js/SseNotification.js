class NotificationWebSocket {
    constructor() {
        this.socket = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000;
        this.isConnected = false;
    }

    connect() {
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        const wsUrl = `${protocol}//${window.location.host}/api/notifications/ws`;

        this.socket = new WebSocket(wsUrl);

        this.socket.onopen = () => {
            console.log('WebSocket connected');
            this.isConnected = true;
            this.reconnectAttempts = 0;
        };

        this.socket.onmessage = (event) => {
            const message = JSON.parse(event.data);
            this.handleMessage(message);
        };

        this.socket.onclose = () => {
            console.log('WebSocket disconnected');
            this.isConnected = false;
            this.attemptReconnect();
        };

        this.socket.onerror = (error) => {
            console.error('Websocket error:', error);
        };
    }

    handleMessage(message) {
        switch(message.type) {
            case 'notification_count':
                this.updateNotificationCount(message.payload.count);
                break;
            case 'new_notification':
                this.refreshNotifications();
                this.fetchNotificationCount();
                break;
            case 'pong':
                //keep-alive response
                break;
        }
    }

    updateNotificationCount(count) {
        const notificationBadge = document.getElementById('notification-badge');
        if (notificationBadge) {
            notificationBadge.textContent = count > 0 ? count : '';
            notificationBadge.style.display = count > 0 ? 'flex' : 'none';
        }
    }

    refreshNotifications() {
        fetchMoreNotifs()
            .then(notifications => {
                const activeUserRole = document.getElementById('active-user-role').dataset.value;
                const activeUserName = document.getElementById('active-user-name').dataset.value;

                if (notifications && notifications.length > 0) {
                    appendNotifs(notifications, activeUserRole, activeUserName);
                }
            });
    }

    fetchNotificationCount() {
        fetch('api/notifications/count')
            .then(response => response.json())
            .then(data => {
                this.updateNotificationCount(data.count);
            });
    }

    attemptReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            console.log(`Attempting reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);

            setTimeout(() => {
                this.connect();
            }, this.reconnectDelay * this.reconnectAttempts);
        }
    }

    disconnect() {
        if (this.socket) {
            this.socket.close();
            this.isConnected = false;
        }
    }

    send(message) {
        if (this.isConnected && this.socket) {
            this.socket.send(JSON.stringify(message));
        }
    }
}

let notificationSocket;

function initializeNotificationWebSocket() {
    notificationSocket = new NotificationWebSocket();
    notificationSocket.connect();

    setInterval(() => {
        if (notificationSocket.isConnected) {
            notificationSocket.send({ type: 'ping' });
        }
    }, 30000);
}

function initializePageScript() {
    document.addEventListener("DOMContentLoaded", function() {
        initializeNotificationWebSocket();

        let notificationsJson = document.getElementById("notifications-data").dataset.json;
        try {
            let notifications = JSON.parse(notificationsJson);
            const activeUserRole = document.getElementById("active-user-role").dataset.value;
            const activeUserName = document.getElementById("active-user-name").dataset.value;

            refreshNotifications(notifications);
        } catch (error) {
            console.error("Error parsing JSON:", error);
        }
    });
}

window.addEventListener('beforeunload', () => {
    if (notificationSocket) {
        notificationSocket.disconnect();
    }
});