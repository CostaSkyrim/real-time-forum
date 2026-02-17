console.log('MessageWindow.js script loaded');

class MessageWindow {
    constructor(userId, userName) {
        this.userId = parseInt(userId, 10);
        this.userName = userName;
        this.windowId = `msg-window-${this.userId}`;
        this.container = null;
        this.messageInput = null;
        this.messagesList = null;
        this.messages = [];
        this.isLoading = false;
        this.isLoadingMore = false;
        this.ws = null;
        this.wsConnected = false;

        // Pagination properties
        this.messagesOffset = 0;
        this.messagesPerPage = 10;
        this.hasMoreMessages = true;
        this.scrollDebounceTimer = null;
        this.scrollDebounceDelay = 300; // ms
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
        this.messagesBody = this.container.querySelector('.message-window-body');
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

        // Scroll event for loading more messages - attach to the scrollable container
        this.messagesBody.addEventListener('scroll', () => this.handleScroll());
    }

    // Handle scroll event with debouncing
    handleScroll() {
        // Clear the previous timer
        if (this.scrollDebounceTimer) {
            clearTimeout(this.scrollDebounceTimer);
        }

        // Set a new timer for debouncing
        this.scrollDebounceTimer = setTimeout(() => {
            // Check if user scrolled to top
            if (this.messagesBody.scrollTop === 0 && this.hasMoreMessages && !this.isLoadingMore) {
                console.log('Scrolled to top! Loading more messages...');
                this.loadMoreMessages();
            }
        }, this.scrollDebounceDelay);
    }

    // Pagination
    async loadMoreMessages() {
        if (this.isLoadingMore || !this.hasMoreMessages) return;

        this.isLoadingMore = true;
        console.log(`Loading more messages: offset=${this.messagesOffset}, limit=${this.messagesPerPage}`);

        try {
            const response = await fetch(
                `/api/messages/conversation/${this.userId}?limit=${this.messagesPerPage}&offset=${this.messagesOffset}`
            );

            if (!response.ok) {
                console.error('Failed to load more messages');
                this.isLoadingMore = false;
                return;
            }

            const data = await response.json();
            const currentUserId = this.getCurrentUserId();

            // Process the new messages
            const newMessages = (data.messages || []).map(msg => ({
                ...msg,
                isSent: msg.sender_id === currentUserId
            }));

            if (newMessages.length === 0) {
                // No more messages to load
                this.hasMoreMessages = false;
                this.isLoadingMore = false;
                return;
            }

            // Check if we got fewer messages than requested
            if (newMessages.length < this.messagesPerPage) {
                this.hasMoreMessages = false;
            }

            // Store the scroll position before adding messages
            const scrollHeightBefore = this.messagesBody.scrollHeight;

            // Prepend new messages to the beginning
            this.messages = newMessages.sort((a, b) =>
                new Date(a.timestamp) - new Date(b.timestamp)
            ).concat(this.messages);

            // Increment offset for next load
            this.messagesOffset += this.messagesPerPage;

            // Re-render messages
            this.renderMessages();

            // Restore scroll position to account for new messages added at top
            const scrollHeightAfter = this.messagesBody.scrollHeight;
            const scrollDifference = scrollHeightAfter - scrollHeightBefore;
            this.messagesBody.scrollTop = scrollDifference;

            console.log(`Loaded ${newMessages.length} more messages. Total messages: ${this.messages.length}`);
        } catch (error) {
            console.error('Error loading more messages:', error);
        } finally {
            this.isLoadingMore = false;
        }
    }

    // Load conversation history
    async loadConversation() {
        this.isLoading = true;
        this.messagesOffset = 0;
        this.hasMoreMessages = true;

        // Show loading indicator
        if (this.messagesList) {
            this.messagesList.innerHTML = '<div class="loading-messages">Loading messages...</div>';
        }

        try {
            const url = `/api/messages/conversation/${this.userId}?limit=${this.messagesPerPage}&offset=0`;
            console.log('Fetching conversation from:', url);

            // Load initial batch of 10 messages
            const response = await fetch(url);

            console.log('Response status:', response.status, response.ok);

            if (!response.ok) {
                console.error('Failed to load conversation. Status:', response.status);
                this.messagesList.innerHTML = `<div class="error-messages">Failed to load messages. Status: ${response.status}</div>`;
                this.isLoading = false;
                return;
            }

            const data = await response.json();
            console.log('Loaded initial messages. Full Response:', JSON.stringify(data, null, 2));
            console.log('Messages array:', data.messages);
            console.log('API response keys:', Object.keys(data));

            // Get current user ID
            const currentUserId = this.getCurrentUserId();
            console.log('Current user ID:', currentUserId);

            if (!currentUserId) {
                console.warn('Could not determine current user ID');
            }

            // Process messages and set isSent property based on sender_id
            const initialMessages = (data.messages || []).map(msg => {
                console.log('Processing message:', msg);
                return {
                    ...msg,
                    isSent: msg.sender_id === currentUserId  // Message is 'sent' if current user is the sender
                };
            }).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

            console.log('Initial messages count:', initialMessages.length);
            this.messages = initialMessages;

            // Check if there are more messages
            if (initialMessages.length < this.messagesPerPage) {
                this.hasMoreMessages = false;
            }

            // Set offset for next load
            this.messagesOffset = this.messagesPerPage;

            console.log('Rendering messages. Total:', this.messages.length);
            this.renderMessages();
            this.scrollToBottom();
        } catch (error) {
            console.error('Error loading conversation:', error);
            console.error('Error stack:', error.stack);
            if (this.messagesList) {
                this.messagesList.innerHTML = '<div class="error-messages">Error loading messages: ' + error.message + '</div>';
            }
        } finally {
            this.isLoading = false;
        }
    }

    // Render messages in the message list
    renderMessages() {
        console.log('renderMessages called. Message count:', this.messages.length);
        this.messagesList.innerHTML = '';

        if (this.messages.length === 0) {
            this.messagesList.innerHTML = '<div class="empty-messages">No messages yet. Start the conversation!</div>';
            return;
        }

        this.messages.forEach((msg, index) => {
            console.log(`Rendering message ${index}:`, msg);
            const messageElement = document.createElement('div');
            messageElement.className = `message ${msg.isSent ? 'sent' : 'received'}`;

            const timestamp = msg.timestamp ? this.formatTime(msg.timestamp) : 'unknown';
            messageElement.innerHTML = `
                <div class="message-content">${this.escapeHtml(msg.content)}</div>
                <div class="message-time">${timestamp}</div>
            `;
            this.messagesList.appendChild(messageElement);
        });

        console.log('Finished rendering', this.messages.length, 'messages');
    }

    // Connect WebSocket for this window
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
                        const payload = msg.payload;
                        const currentUserId = this.getCurrentUserId();

                        // Only add if it's for this conversation
                        if (payload.sender_id === currentUserId || payload.receiver_id === currentUserId) {
                            this.messages.push({
                                content: payload.content,
                                timestamp: payload.timestamp,
                                isSent: payload.sender_id === currentUserId,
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
                this.ws = null;
            };
        } catch (error) {
            console.error('Failed to connect WebSocket:', error);
        }
    }

    // Send a message via WebSocket (primary) or HTTP (fallback)
    sendMessage() {
        const messageText = this.messageInput.value.trim();
        if (!messageText) return;

        const currentUserId = this.getCurrentUserId();
        if (!currentUserId || isNaN(currentUserId) || currentUserId <= 0) {
            console.error('Current user ID not found');
            alert('Please log in to send messages');
            return;
        }

        // Optimistic UI update
        const tempMessage = {
            content: messageText,
            timestamp: new Date().toISOString(),
            isSent: true,
            sender_id: currentUserId,
            receiver_id: this.userId,
            temp: true
        };
        this.messages.push(tempMessage);
        this.renderMessages();
        this.scrollToBottom();
        this.messageInput.value = '';

        // Try WebSocket first
        if (this.wsConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
            const msgData = {
                type: 'private_message',
                payload: {
                    receiver_id: this.userId,
                    content: messageText
                }
            };
            this.ws.send(JSON.stringify(msgData));
            console.log('Message sent via WebSocket');
        } else {
            // Fallback to HTTP
            this.sendMessageHTTP(messageText);
        }
    }

    // Fallback: send message via HTTP
    async sendMessageHTTP(messageText) {
        try {
            const response = await fetch(`/api/messages/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    receiver_id: this.userId,
                    content: messageText
                })
            });

            if (!response.ok) {
                console.error('Failed to send message');
                this.messages = this.messages.filter(m => !m.temp);
                this.renderMessages();
                return;
            }

            const data = await response.json();
            const tempMessage = this.messages.find(m => m.temp);
            if (tempMessage) {
                tempMessage.id = data.id;
                delete tempMessage.temp;
            }
        } catch (error) {
            console.error('Error sending message:', error);
            this.messages = this.messages.filter(m => !m.temp);
            this.renderMessages();
        }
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
        delete openMessageWindows[this.userId];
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

    // Scroll to bottom of message list
    scrollToBottom() {
        setTimeout(() => {
            this.messagesBody.scrollTop = this.messagesBody.scrollHeight;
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
    const intUserId = parseInt(userId, 10);
    const windowId = `msg-window-${intUserId}`;

    if (openMessageWindows[intUserId]) {
        console.log(`Focusing existing message window for ${userName}`);
        // Window already open, just focus it
        const existingWindow = document.getElementById(windowId);
        if (existingWindow) {
            existingWindow.style.zIndex = getNextZIndex();
        }
        return;
    }

    console.log(`Opening new message window for ${userName}`);
    const msgWindow = new MessageWindow(intUserId, userName);
    msgWindow.create();
    openMessageWindows[intUserId] = msgWindow;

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
