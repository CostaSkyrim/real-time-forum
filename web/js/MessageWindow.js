console.log('MessageWindow.js script loaded');

const openMessageWindows = {};

class MessageWindow {
    constructor(userId, userName, wsClient) {
        this.userId = parseInt(userId, 10);
        this.userName = userName;
        this.wsClient = wsClient;
        this.windowId = `msg-window-${userId}`;
        this.container = null;
        this.messages = [];
        this.typingTimeout = null;
        this.isTyping = false;
        this.otherUserTyping = false;

        // Pagination properties
        this.offset = 0;
        this.limit = 10;
        this.hasMore = true;
        this.isLoading = false;
        this.scrollDebounceTimer = null;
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
                    <span class="message-window-title">${this.escapeHtml(this.userName)}</span>
                    <button class="message-window-close" data-user-id="${this.userId}">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="message-window-body">
                    <div class="message-list"></div>
                </div>
                    <div class="typing-indicator" style="display: none;">
                        <span></span><span></span><span></span> typing...
                    </div>
                <div class="message-window-footer">
                    <input 
                        type="text" 
                        class="message-input" 
                        placeholder="Type a message..." 
                        data-user-id="${this.userId}"
                    >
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
        this.typingIndicator = this.container.querySelector('.typing-indicator');
        this.sendButton = this.container.querySelector('.message-send-btn');

        this.injectCSS();
        // Attach event listeners
        this.attachEventListeners();
        // Load previous messages
        this.loadConversation();
    }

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
        this.container.querySelector('.message-window-close').addEventListener('click', () => {
            this.wsClient.closeMessageWindow(this.userId);
            delete openMessageWindows[this.userId];
        });

        // Send message
        this.sendButton.addEventListener('click', () => this.sendMessage());

        // Enter key in input
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });

        // Typing indicator
        this.messageInput.addEventListener('input', () => {
            if (!this.isTyping) {
                this.isTyping = true;
                this.wsClient.sendTypingIndicator(this.userId, true);
            }

            clearTimeout(this.typingTimeout);
            this.typingTimeout = setTimeout(() => {
                this.isTyping = false;
                this.wsClient.sendTypingIndicator(this.userId, false);
            }, 1000);
        });

        this.messagesBody.addEventListener('scroll', () => this.handleScroll());
    }

    // Handle scrolling with debouncing
    handleScroll() {
        if (this.scrollDebounceTimer) {
            clearTimeout(this.scrollDebounceTimer);
        }

        this.scrollDebounceTimer = setTimeout(() => {
            if (this.messagesBody.scrollTop === 0 && this.hasMore && !this.isLoading) {
                this.loadMoreMessages();
            }
        }, 300);
    }

    async loadConversation() {
        this.isLoading = true;
        try {
            const response = await fetch(`/api/messages/conversation/${this.userId}?limit=${this.limit}&offset=0`);
            const data = await response.json();

            this.messages = (data.messages || []).map(msg => ({
                ...msg,
                isSent: msg.sender_id === this.wsClient.userId
            })).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

            this.offset = this.limit;
            this.hasMore = data.messages?.length === this.limit;
            this.render();
            this.scrollToBottom();
            this.markAsRead();
        } catch (error) {
            console.error('Failed to load conversation:', error);
            this.messagesList.innerHTML = '<div class="error-message">Failed to load messages</div>';
        } finally {
            this.isLoading = false;
        }
    }

    markAsRead() {
        if (!this.wsClient) return;
        this.wsClient.markMessageAsRead(this.userId);
    }

    // Pagination
    async loadMoreMessages() {
        if (this.isLoading || !this.hasMore) return;

        this.isLoading = true;
        console.log(`Loading more messages: offset=${this.offset}, limit=${this.limit}`);

        try {
            const response = await fetch(
                `/api/messages/conversation/${this.userId}?limit=${this.limit}&offset=${this.offset}`
            );
            const data = await response.json();

            // Process the new messages
            const oldMessages = (data.messages || []).map(msg => ({
                ...msg,
                isSent: msg.sender_id === this.wsClient.userId
            }));

            if (oldMessages.length > 0) {
                const scrollHeight = this.messagesList.scrollHeight;
                this.messages = [...oldMessages.reverse(), ...this.messages];
                this.render();

                const newScrollHeight = this.messagesList.scrollHeight;
                const body = this.container.querySelector('.message-window-body');

                body.scrollTop = newScrollHeight - scrollHeight;

                this.offset += this.limit;
                this.hasMore = data.messages?.length === this.limit;
            } else {
                this.hasMore = false;
            }
        } catch (error) {
            console.error('Error loading more messages:', error);
        } finally {
            this.isLoading = false;
        }
    }

    // Send a message via WebSocket (primary) or HTTP (fallback)
    sendMessage() {
        const content = this.messageInput.value.trim();
        if (!content) return;

        const currentUserId = this.wsClient?.userId || this.getCurrentUserId();

        if (!currentUserId) {
            console.error('Cannot send message, no user ID');
            alert('Please log in to send mesages');
            return;
        }

        const tempId = 'temp-' + Date.now();
        const tempMessage = {
            id: tempId,
            content,
            sender_id: this.wsClient.userId,
            timestamp: new Date().toISOString(),
            isSent: true,
            temp: true
        };

        this.messages.push(tempMessage);
        this.render();
        this.scrollToBottom();
        this.messageInput.value = '';

        this.wsClient.sendPrivateMessage(this.userId, content);
    }

    receiveMessage(message) {
        if (!this.messages.some(m => m.id === message.id)) {
            this.messages.push(message);
            this.render();
            this.scrollToBottom();
            this.markAsRead();
        }
    }

    confirmMessageSent(messageId) {
        const tempIndex = this.messages.findIndex(m => m.temp);
        if (tempIndex !== -1) {
            delete this.messages[tempIndex].temp;
            this.messages[tempIndex].id = messageId;
            this.render();
        }
    }

    showTypingIndicator(isTyping) {
        this.otherUserTyping = isTyping;
        if (this.typingIndicator) {
            this.typingIndicator.style.display = isTyping ? 'flex' : 'none';
        }
    }

    updateUnreadCount(count) {
        const title = this.container.querySelector('.message-window-title');
        if (title) {
            if (count > 0) {
                title.innerHTML = `${this.escapeHtml(this.userName)} <span class="unread-badge">${count}</span>`;
            } else {
                title.textContent = this.userName;
            }
        }
    }

    render() {
        if (!this.messagesList) return;

        if (this.messages.length === 0) {
            this.messagesList.innerHTML = '<div class="empty-messages">No messages yet. Start the conversation!</div>';
            return;
        }

        this.messagesList.innerHTML = this.messages.map(msg => {
            const time = this.formatTime(msg.timestamp);
            const status = msg.temp ? '<span class="message-status">sending...</span>' : '';

            return `
                <div class="message ${msg.isSent ? 'sent' : 'received'}" data-message-id="${msg.id}">
                    <div class="message-content">${this.escapeHtml(msg.content)}</div>
                    <div class="message-footer">
                        <span class="message-time">${time}</span>
                        ${status}
                    </div>
                </div>
            `;
        }).join('');
    }

    scrollToBottom() {
        setTimeout(() => {
            if (this.messagesBody) {
                this.messagesBody.scrollTop = this.messagesBody.scrollHeight;
            }
        }, 0);
    }

    focus() {
        if (this.container) {
            this.container.style.zIndex = this.getNextZIndex();
            this.messageInput.focus();
        }
    }

    destroy() {
        if (this.container) {
            this.container.remove();
        }
    }

    getNextZIndex() {
        const windows = document.querySelectorAll('.message-window');
        let maxZ = 10000;
        windows.forEach(w => {
            const z = parseInt(window.getComputedStyle(w).zIndex);
            if (!isNaN(z)) maxZ = Math.max(maxZ, z);
        });
        return maxZ + 1;
    }

    // Fallback method to get current user ID if wsClient doesn't have it
    getCurrentUserId() {
        // Check window.currentUserId first
        if (window.currentUserId && window.currentUserId > 0) {
            return window.currentUserId;
        }

        // Check auth-status element
        const authStatus = document.getElementById('auth-status');
        if (authStatus && authStatus.dataset.userId) {
            const id = parseInt(authStatus.dataset.userId);
            if (id > 0) return id;
        }

        // Check current-user element
        const currentUser = document.getElementById('current-user');
        if (currentUser && currentUser.dataset.userId) {
            const id = parseInt(currentUser.dataset.userId);
            if (id > 0) return id;
        }

        return null;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    formatTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date

        if (diff < 60000) return 'now';
        if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
        if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
        return date.toLocaleDateString();
    }
}

function openMessageWindow(userId, userName, wsClient) {
    const intUserId = parseInt(userId, 10);

    if (openMessageWindows[intUserId]) {
        const existingWindow = openMessageWindows[intUserId];
        existingWindow.focus();
        return existingWindow;
    }

    const msgWindow = new MessageWindow(intUserId, userName, wsClient);
    msgWindow.create();
    openMessageWindows[intUserId] = msgWindow;

    return msgWindow;
}

document.addEventListener('open-user-message', (event) => {
    const { userId, userName } = event.detail;
    console.log('Opening message window for:', userName, userId);

    if (window.wsClient) {
        window.wsClient.openMessageWindow(userId, userName);
    } else {
        console.error('Websocket client not available');
    }
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        console.log('MessageWindow listener initialized');
    });
} else {
    console.log('MessageWindow listener initialized (DOM loaded)');
}

document.addEventListener('open-user-message', (event) => {
    const { userId, userName } = event.detail;
    console.log('Opening message window for:', userName, userId);
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        console.log('MessageWindow listener initialized');
    });
} else {
    console.log('MessageWindow listener initialized (DOM loaded)');
}
