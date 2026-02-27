class WebSocketClient {
    constructor() {
        this.socket = null;
        this.isConnected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000;
        this.pingInterval = null;
        this.messageHandlers = new Map();
        this.userId = null;
        this.pendingMessages = [];

        // track open message windows
        this.openMessageWindows = new Map();

        this.unreadCounts = new Map();

        this.callbacks = {
            onNotification: null,
            onPresenceUpdate: null,
            onUserListUpdate: null,
            onConnectionChange: null
        };
    }

    connect(userId) {
        if (!userId || userId <= 0) {
            console.error('Cannot connect Websocket: invalid user ID');
            return;
        }

        this.userId = userId;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        console.log('🔌 Connecting unified Websocket for user:', userId);
        const wsUrl = `${protocol}//${window.location.host}/ws?user_id=${userId}`;
        console.log('WebSocket URL:', wsUrl);

        try {
            console.log('Creating new WebSocket instance...');
            this.socket = new window.WebSocket(wsUrl);
            console.log('WebSocket instance created, readyState:', this.socket.readyState); // 0 = CONNECTING
            this.setupSocketHandlers();
        } catch (error) {
            console.error('Failed to create websocket:', error);
            this.attemptReconnect();
        }
    }

    setupSocketHandlers() {
        console.log('Setting up socket handlers, current readyState:', this.socket.readyState);

        this.socket.onopen = () => {
            console.log('✅✅✅ WebSocket OPEN event fired! readyState:', this.socket.readyState); // Should be 1
            console.log('Websocket connected successfully');
            this.isConnected = true;
            this.reconnectAttempts = 0;

            console.log('Sending auth message...');
            this.send({
                type: 'auth',
                payload: { user_id: this.userId }
            });

            console.log('Flushing pending messages...');
            this.flushPendingMessages();
            this.startPingInterval();
            this.triggerCallback('onConnectionChange', { status: 'connected' });
        };

        this.socket.onmessage = (event) => {
            console.log('📨 RAW message received:', event.data.substring(0, 100) + '...'); // Log first 100 chars
            try {
                const message = JSON.parse(event.data);
                console.log('📨 Parsed message - Type:', message.type, 'Payload:', message.payload);
                this.handleMessage(message);
            } catch (error) {
                console.error('Failed to parse Websocket message:', error, 'Raw data:', event.data);
            }
        };

        this.socket.onclose = (event) => {
            console.log('❌ WebSocket CLOSE event fired! Code:', event.code, 'Reason:', event.reason, 'Was clean:', event.wasClean);
            console.log('Websocket disconnected');
            this.isConnected = false;
            this.stopPingInterval();
            this.attemptReconnect();
            this.triggerCallback('onConnectionChange', { status: 'disconnected' });
        };

        this.socket.onerror = (error) => {
            console.error('❌ WebSocket ERROR event:', error);
            console.log('Socket state at error:', this.socket.readyState);
        };
    }

    handleMessage(message) {
        if (this.messageHandlers.has(message.type)) {
            this.messageHandlers.get(message.type).forEach(handler => handler(message.payload));
        }

        switch (message.type) {
            // === PRESENCE AND USER LIST ===
            case 'presence_update':
                this.handlePresenceUpdate(message.payload);
                this.triggerCallback('onPresenceUpdate', message.payload);
                break;
            case 'online_users':
            case 'all_users':
            case 'user_list_update':
                this.triggerCallback('onUserListUpdate', message.payload);
                break;

            // === NOTIFICATIONS ===
            case 'notification_count':
                this.handleNotificationCount(message.payload);
                this.triggerCallback('onNotification', { type: 'count', payload: message.payload });
                break;
            case 'new_notification':
                this.handleNewNotification(message.payload);
                this.triggerCallback('onNotification', { type: 'new', payload: message.payload });
                break;

            // === PRIVATE MESSAGES ===
            case 'private_message':
                this.handlePrivateMessage(message);
                break;
            case 'message_sent':
                this.handleMessageSent(message.payload);
                break;
            case 'conversation_list':
                this.broadcastToMessageWindows('conversation_list', message.payload);
                break;
            case 'unread_messages':
                this.handleUnreadMessages(message.payload);
                break;
            case 'typing_indicator':
                this.handleTypingIndicator(message.payload);
                break;
            case 'unread_count_update':
                this.handleUnreadCountUpdate(message.payload);
                break;
            case 'user_priority_boost':
                this.handlePriorityBoost(message.payload);
                break;

            // === KEEP ALIVE ===
            case 'pong':
                break;
            case 'welcome':
                console.log('👋 Server welcome', message.payload);
                break;
            default:
                console.log('Unknown message type:', message.type);
        }
    }

    // === PRIVATE MESSAGE HANDLING ===

    openMessageWindow(userId, userName) {
        if (this.openMessageWindows.has(userId)) {
            const existingWindow = this.openMessageWindows.get(userId);
            existingWindow.focus();
            return existingWindow;
        }

        const messageWindow = new MessageWindow(userId, userName, this);

        messageWindow.create();
        this.openMessageWindows.set(userId, messageWindow);

        this.unreadCounts.set(userId, 0);
        this.updateGlobalUnreadBadge();

        return messageWindow;
    }

    closeMessageWindow(userId) {
        if (this.openMessageWindows.has(userId)) {
            const window = this.openMessageWindows.get(userId);
            window.destroy();
            this.openMessageWindows.delete(userId);
        }
    }

    sendPrivateMessage(receiverId, content) {
        this.send({
            type: 'private_message',
            payload: {
                receiver_id: receiverId,
                content: content
            }
        });
    }

    markMessageAsRead(senderId, messageIds) {
        this.send({
            type: 'mark_as_read',
            payload: {
                sender_id: senderId,
                message_ids: messageIds
            }
        });
    }

    sendTypingIndicator(receiverId, isTyping) {
        this.send({
            type: 'typing_indicator',
            payload: {
                receiver_id: receiverId,
                is_typing: isTyping
            }
        });
    }

    requestConversationList(limit = 50, offset = 0) {
        this.send({
            type: 'get_conversation_list',
            payload: { limit, offset }
        });
    }

    handlePrivateMessage(message) {
        const { sender_id, receiver_id, content, id, timestamp } = message.payload;

        const otherUserId = sender_id === this.userId ? receiver_id : sender_id;

        if (this.openMessageWindows.has(otherUserId)) {
            const window = this.openMessageWindows.get(otherUserId);
            window.receiveMessage({
                id,
                content,
                sender_id,
                timestamp,
                isSent: sender_id === this.userId
            });
        } else {
            const currentCount = this.unreadCounts.get(otherUserId) || 0;
            this.unreadCounts.set(otherUserId, currentCount + 1);
            this.updateGlobalUnreadBadge();

            if (document.hidden && Notification.permission === 'granted') {
                const sender = message.payload.sender_name || 'Someone';
                new Notification(`New message from ${sender}`, {
                    body: content.substring(0, 50) + (content.length > 50 ? '...' : ''),
                    icon: '/favicon.ico'
                });
            }

            this.broadcastEvent('new-message-preview', {
                from_user_id: otherUserId,
                from_user_name: message.payload.sender_name,
                content: content.substring(0, 30) + (content.length > 30 ? '...' : ''),
                unread_count: this.unreadCounts.get(otherUserId)
            });
        }
    }

    handleMessageSent(payload) {
        const { message_id, receiver_id, status } = payload;

        if (this.openMessageWindows.has(receiver_id)) {
            const window = this.openMessageWindows.get(receiver_id);
            window.confirmMessageSent(message_id);
        }
    }

    handleTypingIndicator(payload) {
        const { sender_id, is_typing } = payload;

        if (this.openMessageWindows.has(sender_id)) {
            const window = this.openMessageWindows.get(sender_id);
            window.showTypingIndicator(is_typing);
        }
    }

    handleUnreadMessages(payload) {
        if (payload.messages) {
            const unreadBySender = {};
            payload.messages.forEach(msg => {
                if (!unreadBySender[msg.sender_id]) {
                    unreadBySender[msg.sender_id] = [];
                }
                unreadBySender[msg.sender_id].push(msg);
            });

            Object.keys(unreadBySender).forEach(senderId => {
                const count = unreadBySender[senderId].length;
                this.unreadCounts.set(parseInt(senderId), count);
            });

            this.updateGlobalUnreadBadge();
            this.broadcastEvent('unread-messages', unreadBySender);
        }
    }

    handleUnreadCountUpdate(payload) {
        const { user_id, unread_count } = payload;
        // Update the user object in the local array
        const userIndex = this.users.findIndex(u => u.id === user_id);
        if (userIndex !== -1) {
            this.users[userIndex].unread_count = unread_count;
        }

        // Update the badge in the DOM directly
        const userItem = this.container?.querySelector(`[data-user-id="${user_id}"]`);
        if (userItem) {
            const userNameDiv = userItem.querySelector('.user-name');
            if (userNameDiv) {
                // Remove existing badge if any
                const oldBadge = userNameDiv.querySelector('.unread-badge');
                if (oldBadge) oldBadge.remove();

                // Add new badge if count > 0
                if (unread_count > 0) {
                    const badge = document.createElement('span');
                    badge.className = 'unread-badge';
                    badge.textContent = unread_count;
                    userNameDiv.appendChild(badge);
                }
            }
        }
    }

    handlePriorityBoost(payload) {
        this.broadcastEvent('priority-boost', payload);
    }

    updateGlobalUnreadBadge() {
        let totalUnread = 0;
        this.unreadCounts.forEach(count => totalUnread += count);

        const badge = document.getElementById('total-unread-badge');
        if (badge) {
            badge.textContent = totalUnread > 0 ? totalUnread : '';
            badge.style.display = totalUnread > 0 ? 'flex' : 'none';
        }
    }

    broadcastToMessageWindows(eventType, payload) {
        this.openMessageWindows.forEach(window => {
            if (window[eventType]) {
                window[eventType](payload);
            }
        });
    }

    // === NOTIFICATION HANDLING ===

    handleNotificationCount(payload) {
        const { count } = payload;
        const badge = document.getElementById('notification-badge');
        const button = document.getElementById('notifications-button');

        if (badge) {
            const notifPage = window.location.pathname.includes('notificationfeed');

            if (count > 0) {
                const previousCount = parseInt(badge.textContent) || 0;

                badge.textContent = count;
                badge.style.display = 'flex';
                badge.style.justifyContent = 'center';
                badge.style.alignItems = 'center';
                badge.classList.remove('no-animation');

                if (count > previousCount && !notifPage && !window._notificationsInitialLoad) {
                    badge.classList.add('new-pulse');
                    setTimeout(() => badge.classList.remove('new-pulse'), 1000);
                }

                if (button) {
                    button.classList.add('notification-active');
                }
            } else {
                if (notifPage) {
                    badge.textContent = '';
                    badge.style.display = 'none';
                    badge.classList.remove('new-pulse', 'no-animation');
                }

                if (button) {
                    button.classList.remove('notification-active');
                }
            }
        }
    }

    handleNewNotification(payload) {
        const badge = document.getElementById('notification-badge');
        const button = document.getElementById('notifications-button');
        const notifPage = window.location.pathname.includes('/notificationfeed');

        this.broadcastEvent('new-notification', payload);

        if (!notifPage) {
            if (badge) {
                const currentCount = parseInt(badge.textContent) || 0;
                badge.textContent = currentCount + 1;
                badge.style.display = 'flex';
                badge.style.alignItems = 'center';
                badge.style.justifyContent = 'center';
                badge.classList.remove('no-animation');
                badge.classList.add('new-pulse');
                setTimeout(() => badge.classList.remove('new-pulse'), 1000);

                if (button) {
                    button.classList.add('notification-active');
                }

                void badge.offsetWidth;
            }
            this.showNotificationToast();
        }
    }

    setNotificationPageState(isOnPage) {
        this.send({
            type: 'set_notification_page',
            payload: { is_on_page: isOnPage }
        });
    }

    showNotificationToast() {
        const existingToast = document.querySelector('.notification-toast');
        if (existingToast) existingToast.remove();

        const toast = document.createElement('div');
        toast.className = 'notification-toast';
        toast.innerHTML = `
            <span class="toast_icon">🔔</span>
            <span class="toast-text">New notification!</span>
            <a href="/notificationfeed" class="toast-link">View</a>
            <button class="toast-close">&times;<button>
        `;

        document.body.appendChild(toast);

        toast.querySelector('.toast-close').addEventListener('click', () => toast.remove());

        setTimeout(() => {
            if (toast.parentNode) {
                toast.style.opacity = '0';
                setTimeout(() => toast.remove(), 300);
            }
        }, 5000);
    }

    // === PRESENCE HANDLING ===

    handlePresenceUpdate(payload) {
        const { user_id, online, user_name, profile_pic } = payload;

        const userElements = document.querySelectorAll(`[data-user-id="${user_id}"]`);
        userElements.forEach(el => {
            if (online) {
                el.classList.add('online');
                el.classList.remove('offline');
            } else {
                el.classList.add('offline');
                el.classList.remove('online');
            }
        });
    }

    requestAllUsers() {
        this.send({ type: 'get_all_users' });
    }

    requestOnlineUsers() {
        this.send({ type: 'get_online_users' });
    }

    // === WEBSOCKET METHODS ===

    send(message) {
        if (this.isConnected && this.socket?.readyState === window.WebSocket.OPEN) {
            this.socket.send(JSON.stringify(message));
        } else {
            this.pendingMessages.push(message);
            console.log('Queued message:', message.type);
        }
    }

    flushPendingMessages() {
        while (this.pendingMessages.length > 0) {
            const message = this.pendingMessages.shift();
            this.send(message);
        }
    }

    startPingInterval() {
        this.stopPingInterval();
        this.pingInterval = setInterval(() => {
            if (this.isConnected && this.socket?.readyState === WebSocket.OPEN) {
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

    attemptReconnect() {
        if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            const delay = this.reconnectDelay * Math.pow(1.5, this.reconnectAttempts - 1);
            console.log(`Attempt reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts}) in ${delay}ms...`);

            setTimeout(() => {
                if (this.userId) {
                    this.connect(this.userId);
                }
            }, delay);
        } else {
            console.log('Max reconnect attempts reached');
        }
    }

    // register a handler for specific message types
    on(messageType, handler) {
        if (!this.messageHandlers.has(messageType)) {
            this.messageHandlers.set(messageType, []);
        }
        this.messageHandlers.get(messageType).push(handler);
    }

    off(messageType, handler) {
        if (this.messageHandlers.has(messageType)) {
            const handlers = this.messageHandlers.get(messageType).filter(h => h !== handler);
            this.messageHandlers.set(messageType, handlers);
        }
    }

    setCallback(name, callback) {
        if (name in this.callbacks) {
            this.callbacks[name] = callback;
        }
    }

    triggerCallback(name, data) {
        if (this.callbacks[name]) {
            this.callbacks[name](data);
        }
    }

    broadcastEvent(eventType, payload) {
        const event = new CustomEvent('ws-' + eventType, { detail: payload });
        window.dispatchEvent(event);
    }

    disconnect() {
        this.stopPingInterval();
        if (this.socket) {
            this.socket.close();
            this.socket = null;
        }
        this.isConnected = false;

        this.openMessageWindows.forEach((window, userId) => {
            window.destroy();
        });
        this.openMessageWindows.clear();
    }
}
