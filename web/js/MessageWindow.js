console.log('MessageWindow.js script loaded');

class MessageWindow {
    constructor(userId, userName) {
        this.userId = userId;
        this.userName = userName;
        this.windowId = `msg-window-${userId}`;
        this.container = null;
        this.messageInput = null;
        this.messagesList = null;
        this.messages = [];
        this.isLoading = false;
        this.ws = null;
        this.wsConnected = false;
    }

    // Create and inject the message window into the DOM
    create() {
        if (document.getElementById(this.windowId)) {
            console.log(`Message window for ${this.userName} already exists`);
            return;
        }

        const windowHTML = `
            <div id="${this.windowId}" class="message-window">
                <div class="message-window-header">
                    <span class="message-window-title">${this.userName}</span>
                    <button class="message-window-close" data-user-id="${this.userId}">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="message-window-body">
                    <div class="message-list" data-user-id="${this.userId}"></div>
                </div>
                <div class="message-window-footer">
                    <input 
                        type="text" 
                        class="message-input" 
                        placeholder="Type a message..." 
                        data-user-id="${this.userId}"
                    />
                    <button class="message-send-btn" data-user-id="${this.userId}">
                        <i class="fas fa-paper-plane"></i>
                    </button>
                </div>
            </div>
        `;

        const container = document.createElement('div');
        container.innerHTML = windowHTML;
        document.body.appendChild(container.firstElementChild);

        this.container = document.getElementById(this.windowId);
        this.messagesList = this.container.querySelector('.message-list');
        this.messageInput = this.container.querySelector('.message-input');

        // Add CSS if not already added
        this.injectCSS();

        // Attach event listeners
        this.attachEventListeners();

        // Load previous messages
        this.loadConversation();

        // Connect to WebSocket
        this.connectWebSocket();

        console.log(`Message window created for user: ${this.userName}`);
    }

    // Inject styling for message window
    injectCSS() {
        if (!document.querySelector('link[href="/static/styleMessageWindow.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/static/styleMessageWindow.css';
            document.head.appendChild(link);
            console.log('Message window CSS injected');
        }
    }

    // Attach event listeners to message window
    attachEventListeners() {
        // Close button
        const closeBtn = this.container.querySelector('.message-window-close');
        closeBtn.addEventListener('click', () => this.close());

        // Send button
        const sendBtn = this.container.querySelector('.message-send-btn');
        sendBtn.addEventListener('click', () => this.sendMessage());

        // Enter key in input
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.sendMessage();
            }
        });
    }

    // Load conversation history
    async loadConversation() {
        this.isLoading = true;
        try {
            const response = await fetch(`/api/messages/conversation/${this.userId}?limit=50&offset=0`);
            if (!response.ok) {
                console.error('Failed to load conversation');
                this.isLoading = false;
                return;
            }

            const data = await response.json();
            console.log('Loaded messages:', data);
            this.messages = (data.messages || []).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
            this.renderMessages();
            this.scrollToBottom();
        } catch (error) {
            console.error('Error loading conversation:', error);
        } finally {
            this.isLoading = false;
        }

    }

    // Render messages in the message list
    renderMessages() {
        this.messagesList.innerHTML = '';

        if (this.messages.length === 0) {
            this.messagesList.innerHTML = '<div class="empty-messages">No messages yet. Start the conversation!</div>';
            return;
        }

        this.messages.forEach(msg => {
            const messageElement = document.createElement('div');
            messageElement.className = `message ${msg.isSent ? 'sent' : 'received'}`;
            messageElement.innerHTML = `
                <div class="message-content">${this.escapeHtml(msg.content)}</div>
                <div class="message-time">${this.formatTime(msg.timestamp)}</div>
            `;
            this.messagesList.appendChild(messageElement);
        });
    }


    // Send a message via WebSocket
    async sendMessage() {
        const messageText = this.messageInput.value.trim();

        if (!messageText) {
            return;
        }

        // Get current user ID from page context or globals
        let currentUserId = this.getCurrentUserId();

        // If still not found, try to get it from window directly
        if (!currentUserId && window.currentUserId) {
            currentUserId = parseInt(window.currentUserId);
            console.log('Fallback: Got currentUserId from window:', currentUserId);
        }

        if (!currentUserId || isNaN(currentUserId) || currentUserId <= 0) {
            console.error('Current user ID not found. Available data:', {
                windowCurrentUserId: window.currentUserId,
                authStatus: document.getElementById('auth-status')?.dataset,
                activeUserId: document.getElementById('active-user-id')?.dataset.value,
                isLoggedIn: window.isLoggedIn
            });

            alert('Please log in to send messages');
            return;
        }

        try {
            // If WebSocket is connected, send via WebSocket
            if (this.wsConnected && this.ws) {
                const msgData = {
                    type: 'message',
                    payload: {
                        sender_id: currentUserId,
                        receiver_id: this.userId,
                        content: messageText,
                    }
                };
                this.ws.send(JSON.stringify(msgData));
            } else {
                // Fallback to HTTP POST if WebSocket not available
                const response = await fetch(`/api/messages/send`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        receiver_id: this.userId,
                        content: messageText,
                    }),
                });

                if (!response.ok) {
                    console.error('Failed to send message');
                    return;
                }

                const data = await response.json();
                this.messages.push({
                    content: messageText,
                    timestamp: new Date().toISOString(),
                    isSent: true,
                    id: data.id,
                });
            }

            // Always clear input
            this.messageInput.value = '';
            this.renderMessages();
            this.scrollToBottom();

            console.log('Message sent successfully');
        } catch (error) {
            console.error('Error sending message:', error);
        }
    }

    connectWebSocket() {
        const currentUserId = this.getCurrentUserId();
        if (!currentUserId) {
            console.error('Cannot connect WebSocket: no user ID');
            return;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/messages?user_id=${currentUserId}`;

        console.log('Connecting WebSocket for user:', currentUserId, 'URL:', wsUrl);

        try {
            this.ws = new WebSocket(wsUrl);
            this.ws.currentUserId = currentUserId;

            this.ws.onopen = () => {
                console.log('WebSocket connected for user:', currentUserId);
                this.wsConnected = true;

                // Send authentication message
                this.ws.send(JSON.stringify({
                    type: 'auth',
                    payload: {
                        user_id: currentUserId
                    }
                }));
            };

            this.ws.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    console.log('WebSocket message received:', msg);

                    if (msg.type === 'message') {
                        // Incoming message from other user
                        const payload = msg.payload;

                        // Only add if it's for this conversation
                        if (payload.sender_id === this.userId || payload.receiver_id === this.userId) {
                            this.messages.push({
                                content: payload.content,
                                timestamp: payload.timestamp,
                                isSent: payload.sender_id !== this.userId,
                                id: payload.id,
                            });
                            this.renderMessages();
                            this.scrollToBottom();
                        }
                    } else if (msg.type === 'message_sent') {
                        // Confirmation that our message was sent
                        console.log('Message sent confirmation:', msg.payload);
                    }
                } catch (error) {
                    console.error('Error parsing WebSocket message:', error);
                }
            };

            this.ws.onerror = (error) => {
                console.error('WebSocket error:', error);
                this.wsConnected = false;
            };

            this.ws.onclose = () => {
                console.log('WebSocket disconnected');
                this.wsConnected = false;
            };
        } catch (error) {
            console.error('Failed to connect WebSocket:', error);
        }
    }

    // Get current user ID from page
    getCurrentUserId() {
        console.log('Getting current user ID...');

        // Check multiple sources in order of reliability
        const sources = [
            () => window.currentUserId > 0 ? window.currentUserId : null,
            () => {
                const authStatus = document.getElementById('auth-status');
                if (authStatus && authStatus.dataset.userId) {
                    const id = parseInt(authStatus.dataset.userId);
                    return id > 0 ? id : null;
                }
                return null;
            },
            () => {
                const authStatus = document.getElementById('auth-status');
                if (authStatus && authStatus.getAttribute('data-user-id')) {
                    const id = parseInt(authStatus.getAttribute('data-user-id'));
                    return id > 0 ? id : null;
                }
                return null;
            },
            () => {
                const activeUserId = document.getElementById('active-user-id');
                if (activeUserId && activeUserId.dataset.value) {
                    const id = parseInt(activeUserId.dataset.value);
                    return id > 0 ? id : null;
                }
                return null;
            },
            () => {
                const sessionId = sessionStorage.getItem('user_id') ||
                    localStorage.getItem('user_id');
                if (sessionId) {
                    const id = parseInt(sessionId);
                    return id > 0 ? id : null;
                }
                return null;
            }
        ];

        for (const source of sources) {
            try {
                const id = source();
                if (id && id > 0) {
                    console.log('Found user ID:', id, 'from source:', source.toString());
                    return id;
                }
            } catch (error) {
                console.warn('Error checking user ID source:', error);
            }
        }

        console.error('Could not determine current user ID');
        console.debug('Available data:', {
            windowCurrentUserId: window.currentUserId,
            authStatus: document.getElementById('auth-status')?.dataset,
            authStatusAttr: document.getElementById('auth-status')?.getAttribute('data-user-id'),
            activeUserId: document.getElementById('active-user-id')?.dataset.value,
            sessionStorage: sessionStorage.getItem('user_id'),
            localStorage: localStorage.getItem('user_id')
        });

        return null;
    }

    // Close the message window and WebSocket
    close() {
        if (this.ws) {
            this.ws.close();
        }
        if (this.container) {
            this.container.remove();
            console.log(`Message window for ${this.userName} closed`);
        }
    }

    // Scroll to bottom of message list
    scrollToBottom() {
        setTimeout(() => {
            this.messagesList.scrollTop = this.messagesList.scrollHeight;
        }, 0);
    }

    // Helper: Format timestamp
    formatTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);

        if (diffMins < 1) return 'now';
        if (diffMins < 60) return `${diffMins}m ago`;

        const diffHours = Math.floor(diffMins / 60);
        if (diffHours < 24) return `${diffHours}h ago`;

        return date.toLocaleDateString();
    }

    // Helper: Escape HTML
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Global object to store open message windows
const openMessageWindows = {};

// Function to open or focus a message window
function openMessageWindow(userId, userName) {
    const windowId = `msg-window-${userId}`;

    if (openMessageWindows[userId]) {
        console.log(`Focusing existing message window for ${userName}`);
        // Window already open, just focus it
        const existingWindow = document.getElementById(windowId);
        if (existingWindow) {
            existingWindow.style.zIndex = getNextZIndex();
        }
        return;
    }

    console.log(`Opening new message window for ${userName}`);
    const msgWindow = new MessageWindow(userId, userName);
    msgWindow.create();
    openMessageWindows[userId] = msgWindow;

    // Set close callback
    const closeBtn = document.querySelector(`#${windowId} .message-window-close`);
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            delete openMessageWindows[userId];
        });
    }
}

// Helper: Calculate next z-index for window layering
function getNextZIndex() {
    const windows = document.querySelectorAll('.message-window');
    let maxZ = 10000;
    windows.forEach(w => {
        const z = parseInt(window.getComputedStyle(w).zIndex);
        if (!isNaN(z)) maxZ = Math.max(maxZ, z);
    });
    return maxZ + 1;
}

// Listen for open-user-message events from OnlineUsersWidget
document.addEventListener('open-user-message', (event) => {
    const { userId, userName } = event.detail;
    console.log('Opening message window for:', userName, userId);
    openMessageWindow(userId, userName);
});

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        console.log('MessageWindow listener initialized');
    });
} else {
    console.log('MessageWindow listener initialized (DOM already loaded)');
}
