class WebSocketManager {
    constructor() {
        if (WebSocketManager.instance) {
            return WebSocketManager.instance;
        }

        this.ws = null;
        this.wsConnected = false;
        this.currentUserId = null;
        this.messageHandlers = new Map();
        this.connectionAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 1000;
        this.isPageLoading = true;
        this.pendingConnection = null;

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                this.isPageLoading = false;
                this.processPendingConnection();
            });
        } else {
            this.isPageLoading = false;
        }

        window.addEventListener('load', () => {
            this.isPageLoading = false;
            this.processPendingConnection();
        })

        WebSocketManager.instance = this;
    }

    static getInstance() {
        if (!WebSocketManager.instance) {
            WebSocketManager.instance = new WebSocketManager();
        }
        return WebSocketManager.instance;
    }

    init(userId) {
        this.pendingUserId = userId;

        if (this.isPageLoading) {
            console.log('Page still loading, deferring websocket connection for user:', userId);
            this.pendingConnection = userId;
            return;
        }

        if (this.currentUserId == userId || this.isConnected()) {
            console.log('Websocket already connected for user:', userId);
            return;
        }

        this.currentUserId = userId;
        this.connect();
    }

    processPendingConnection() {
        if (this.pendingConnection) {
            console.log('Processing deferred websocket connection for user:', this.pendingConnction);
            const userId = this.pendingConnection;
            this.pendingConnection = null;
            this.currentUserId = userId;

            setTimeout(() => {
                this.connect();
            }, 100);
        }
    }

    connect() {
        if (this.ws && (this.ws.readyState === WebSocket.CONNECTING ||
            this.ws.readyState === WebSocket.OPEN)) {
            console.log('Websocket already connected/connecting');
            return;
        }

        if (!this.currentUserId) {
            console.error('Cannot connect: no user ID');
            return;
        }

        if (document.readyState === 'loading') {
            console.log('Page still loading, deferring connection');
            this.pendingConnection = this.currentUserId;
            return;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/messages?user_id=${this.currentUserId}`;

        console.log('Connecting websocket for user:', this.currentUserId);
        try {
            this.ws = new WebSocket(wsUrl);
            this.ws.currentUserId = this.currentUserId;

            this.ws.onopen = () => {
                console.log('Websocket connected for user:', this.currentUserId);
                this.wsConnected = true;
                this.connectionAttempts = 0;

                this.ws.send(JSON.stringify({
                    type: 'auth',
                    payload: { user_id: this.currentUserId }
                }));
            };

            this.ws.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    console.log('Websocket message received:', msg.type);

                    if (msg.type === 'message') {
                        const payload = msg.payload;
                        const conversationUserId = payload.sender_id === this.currentUserId
                            ? payload.receiver_id
                            : payload.sender_id;

                        this.notifyHandlers(conversationUserId, msg);
                    } else if (msg.type === 'message_sent') {
                        this.notifyHandlers('*', msg);
                    }
                } catch (error) {
                    console.error('Error parsing websocket message:', error);
                }
            };

            this.ws.onerror = (error) => {
                console.error('Websocket error:', error);
            };

            this.ws.onclose = (event) => {
                console.log(`Websocket disconnected (code: ${event.code}, reason: ${event.reason})`);
                this.wsConnected = false;
                this.ws = null;

                if (event.code !== 1000 && event.code !== 1001) {
                    this.reconnect();
                }
            };
        } catch (error) {
            console.error('Failed to create websocket:', error);
            this.reconnect();
        }
    }

    reconnect() {
        if (this.connectionAttempts >= this.maxReconnectAttempts) {
            console.log('Max reconnection attempts reached');
            return;
        }

        if (document.visibilityState === 'hidden') {
            console.log('Page hidden, skipping reconnect');
            return;
        }

        this.connectionAttempts++;
        const delay = this.reconnectDelay * this.connectionAttempts;

        console.log(`Reconnecting in ${delay}ms (attempt ${this.connectionAttempts})`);
        setTimeout(() => this.connect(), delay);
    }

    // register a message handler for a specific user
    registerHandler(userId, callback) {
        if (!this.messageHandlers.has(userId)) {
            this.messageHandlers.set(userId, new Set());
        }
        this.messageHandlers.get(userId).add(callback);

        console.log(`Handler registered for user ${userId}. Total handlers:`, this.messageHandlers.size);
    }

    unregisterHandler(userId, callback) {
        if (this.messageHandlers.has(userId)) {
            this.messageHandlers.get(userId).delete(callback);
            if (this.messageHandlers.get(userId).size === 0) {
                this.messageHandlers.delete(userId);
            }
        }
    }

    notifyHandlers(userId, message) {
        if (this.messageHandlers.has(userId)) {
            this.messageHandlers.get(userId).forEach(callback => {
                try {
                    callback(message);
                } catch (error) {
                    console.error('Error in message handler:', error);
                }
            });
        }

        if (this.messageHandlers.has('*')) {
            this.messageHandlers.get('*').forEach(callback => {
                try {
                    callback(message);
                } catch (error) {
                    console.error('Error in wildcard handler:', error);
                }
            });
        }
    }

    send(message) {
        if (!this.wsConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
            console.error('Websocket not connected');
            return false;
        }

        try {
            this.ws.send(JSON.stringify(message));
            return true
        } catch (error) {
            console.error('Error sending message:', error);
            return false;
        }
    }

    disconnect() {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
            this.wsConnected = false;
        }
    }

    isConnected() {
        return this.wsConnected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }
}

window.WebSocketManager = WebSocketManager