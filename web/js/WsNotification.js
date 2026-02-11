class NotificationWebSocket {
    constructor() {
        this.socket = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000;
        this.isConnected = false;
        this.pingInterval = null;
    }

    connect() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/notifications`;

        console.log('Connecting to Websocket:', wsUrl)
        
        this.socket = new WebSocket(wsUrl);

        this.socket.onopen = () => {
            console.log('WebSocket connected');
            this.isConnected = true;
            this.reconnectAttempts = 0;

            this.startPingInterval();
        };

        this.socket.onmessage = (event) => {
            try {
                const message = JSON.parse(event.data);
                this.handleMessage(message);
            }catch (error) {
                console.error('Failed to parse WS message:', error)
            }
        };

        this.socket.onclose = () => {
            console.log('WebSocket disconnected');
            this.isConnected = false;
            this.stopPingInterval();
            this.attemptReconnect();
        };

        this.socket.onerror = (error) => {
            console.error('Websocket error:', error);
        };
    }

    startPingInterval() {
        this.stopPingInterval();
        this.pingInterval = setInterval(() => {
            if (this.isConnected && this.socket.readyState === WebSocket.OPEN) {
                this.send({ type: 'ping' });
            }
        }, 30000);
    }

    stopPingInterval() {
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }
    }

    handleMessage(message) {
        console.log('Websocket message:', message);

        switch(message.type) {
            case 'notification_count':
                this.updateNotificationCount(message.payload.count);
                break;
            case 'new_notification':
                this.handleNewNotification();
                break;
            case 'online_users':
                this.broadcastEvent('online_users', message.payload);
                break;
            case 'presence_update':
                this.broadcastEvent('presence_update', message.payload);
                break;
            case 'all_users':
                this.broadcastEvent('all_users', message.payload);
                break;
            case 'pong':
                //keep-alive response
                break;
            default:
                console.log('Unknown message type:', message.type);
        }
    }

    broadcastEvent(eventType, payload) {
        const event = new CustomEvent('websocket-' + eventType, {
            detail: payload
        });
        window.dispatchEvent(event);
    }

    handleNewNotification() {
        this.updateNotificationBadgeGlobally();

        if (!window.location.pathname.includes('/notificationfeed')) {
            this.showToastNotification();
        }

        if (window.location.pathname.includes('/notificationfeed')) {
            this.refreshNotificationsList();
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
        } else {
            // if badge doesn't exist yet, like on first page load
            setTimeout(() => this.updateNotificationBadgeGlobally(), 100);
        }
    }

    showToastNotification() {
        const existingToast = document.querySelector('.new-notification-toast');
        if (existingToast) {
            existingToast.remove();
        }
        
        const toast = document.createElement('div');
        toast.className = 'new-notification-toast';
        toast.innerHTML = `
            <span class="toast-icon">🔔</span>
            <span class="toast-text">New notification!</span>
            <a href="/notificationfeed" class="toast-link">View</a>
            <button class="toast-close">&times;</button>
        `;
        
        document.body.appendChild(toast);
        
        const closeBtn = toast.querySelector('.toast-close');
        closeBtn.addEventListener('click', () => {
            toast.remove();
        });
        
        setTimeout(() => {
            if (toast.parentNode) {
                toast.style.opacity = '0';
                setTimeout(() => {
                    if (toast.parentNode) toast.remove();
                }, 300);
            }
        }, 5000);
    }

    updateNotificationCount(count) {
        const notificationBadge = document.getElementById('notification-badge');
        if (notificationBadge) {
            notificationBadge.textContent = count > 0 ? count : '';
            notificationBadge.style.display = count > 0 ? 'flex' : 'none';

            const button = document.getElementById('notifications-button');
            if (button) {
                if (count > 0) {
                    button.classList.add('notification-active');
                } else {
                    button.classList.remove('notification-active');
                }
            }
        }
    }

    refreshNotificationsList() {
        window.nextNotifPage = 1;

        fetchNotifs(15, 0)
            .then(notifications => {
                const container = document.getElementById('notification-container');

                if (container) {
                    container.innerHTML = '';
                    if (notifications && notifications.length > 0) {
                        notifications.forEach(notif => {
                            const notifElement = createNotificationElement(notif);
                            container.appendChild(notifElement);
                        });
                    } else {
                        container.innerHTML = '<p>No notifications yet.</p>';
                    }
                }
                window.stopLoadingNotifications = false;
            })
            .catch(error => {
                console.error('Failed to refresh notifications:', error);
            });
    }

    attemptReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            console.log(`Attempting reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);

            setTimeout(() => {
                this.connect();
            }, this.reconnectDelay * this.reconnectAttempts);
        } else {
            console.log('Max reconnect attempts reached');
        }
    }

    disconnect() {
        if (this.socket) {
            this.socket.close();
            this.isConnected = false;
        }
    }

    send(message) {
        if (this.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify(message));
        }
    }
}

let notificationSocket = null;

function initializeNotificationWebSocket() {
    if (!notificationSocket) {
        notificationSocket = new NotificationWebSocket();
        notificationSocket.connect();
    }
    return notificationSocket;
}

function getNotificationSocket() {
    return notificationSocket;
}

window.addEventListener('beforeunload', () => {
    if (notificationSocket) {
        notificationSocket.disconnect();
    }
});

window.NotificationWebSocket = NotificationWebSocket;
window.initializeNotificationWebSocket = initializeNotificationWebSocket;