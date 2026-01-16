import { createNotificationElement, fetchNotifs } from "./elementConstructor";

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
        const wsUrl = `${protocol}//${window.location.host}/ws/notifications`;

        console.log('Connecting to Websocket:', wsUrl)
        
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
        console.log('Websocket message:', message);

        switch(message.type) {
            case 'notification_count':
                this.updateNotificationCount(message.payload.count);
                break;
            case 'new_notification':
                this.updateNotificationBadgeGlobally();

                if (window.location.pathname.includes('notificationsfeed')) {
                    this.refreshNotificationsList();
                } else {
                    this.showToastNotification();
                }
                break;
            case 'pong':
                //keep-alive response
                break;
        }
    }

    updateNotificationBadgeGlobally() {
        const badge = document.getElementById('notification-badge');
        if (badge) {
            const currentCount = parseInt(badge.textContent) || 0;
            badge.textContent = currentCount + 1;
            badge.style.display = 'flex';

            badge.classList.add('pulse');
            setTimeout(() => badge.classList.remove('pulse'), 1000);

            const button = document.getElementById('notifications-button');
            if (button) {
                button.classList.add('notification-active')
            }
        }
    }

    showToastNotification() {
        const toast = document.createElement('div');
        toast.className = 'new-notification-toast';
        toast.innerHTML = `
            <span>🔔 New notification!</span>
            <a href="/notificationfeed">View</a>
        `;
        toast.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #007bff;
            color: white;
            padding: 12px 16px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            z-index: 1000;
            display: flex;
            align-items: center;
            gap: 12px;
            animation: slideIn 0.3s ease;
        `;

        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    }

    updateNotificationCount(count) {
        const notificationBadge = document.getElementById('notification-badge');
        if (notificationBadge) {
            notificationBadge.textContent = count > 0 ? count : '';
            notificationBadge.style.display = count > 0 ? 'flex' : 'none';
        }
    }

    refreshNotificationsList() {
        window.nextNotifPage = 1;

        fetchNotifs(15, 0)
            .then(notifications => {
                const activeUserRole = document.getElementById('active-user-role')?.dataset.value;
                const activeUserName = document.getElementById('active-user-name')?.dataset.value;

                const container = document.getElementById('notification-container');

                if (container) {
                    container.innerHTML = '';
                    notifications.forEach(notif => {
                        const notifElement = createNotificationElement(notif);
                        container.appendChild(notifElement);
                    });
                }
                window.stopLoadingNotifications = false;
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