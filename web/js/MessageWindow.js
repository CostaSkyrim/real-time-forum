console.log('MessageWindow.js script loaded');

class MessageWindow {
    constructor(userId, userName, wsClient) {
        this.userId = userId;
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
    }

    // Create and inject the message window into the DOM
    create() {
        if (document.getElementById(this.windowId)) return;

        const windowHTML = `
            <div id="${this.windowId}" class="message-window">
                <div class="message-window-header">
                    <span class="message-window-title">${this.escapeHtml(this.userName)}</span>
                    <button class="message-window-close">&times;</button>
                </div>
                <div class="message-window-body">
                    <div class="message-list"></div>
                    <div class="typing-indicator" style="display: none;">
                        <span></span><span></span><span></span> typing...
                    </div>
                </div>
                <div class="message-window-footer">
                    <input 
                        type="text" 
                        class="message-input" 
                        placeholder="Type a message..." 
                    >
                    <button class="message-send-btn">
                        Send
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
        this.typingIndicator = this.container.querySelector('.typing-indicator');
        this.sendButton = this.container.querySelector('.message-send-btn');

        // Attach event listeners
        this.attachEventListeners();
        // Load previous messages
        this.loadConversation();
    }

    // Attach event listeners to message window
    attachEventListeners() {
        // Close button
        this.container.querySelector('.message-window-close').addEventListener('click', () => {
            this.wsClient.closeMessageWindow(this.userId);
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

        // Scroll event for loading more messages - attach to the scrollable container
        const body = this.container.querySelector('.message-window-body');
        body.addEventListener('scroll', () => {
            if (body.scrollTop === 0 && this.hasMore && !this.isLoading) {
                this.loadMoreMessages();
            }
        });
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
        } catch (error) {
            console.error('Failed to load conversation:', error);
            this.messagesList.innerHTML = '<div class="error-message">Failed to load messages</div>';
        } finally {
            this.isLoading = false;
        }
    }

    // Pagination
    async loadMoreMessages() {
        if (this.isLoading || !this.hasMore) return;

        this.isLoading = true;
        console.log(`Loading more messages: offset=${this.messagesOffset}, limit=${this.messagesPerPage}`);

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
        }
    }

    confirmMessageSent(messageId) {
        const tempIndex = this.messages.findIndex(m => m.temp && m.id === 'temp-' + messageId);
        if (tempIndex !== -1) {
            delete this.messages[tempIndex].temp;
            this.messages[tempIndex].id = messageId;
        }
    }

    showTypingIndicator(isTyping) {
        this.otherUserTyping = isTyping;
        this.typingIndicator.style.display = isTyping ? 'flex' : 'none';
    }

    updateUnreadCount(count) {
        const title = this.container.querySelector('.message-window-title');
        if (count > 0) {
            title.innerHTML = `${this.escapeHtml(this.userName)} <span class="unread-badge">${count}</span>`;
        }
    }

    render() {
        if (!this.messagesList) return;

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
            const body = this.container.querySelector('.message-window-body');
            body.scrollTop = body.scrollHeight;
        }, 0);
    }

    focus() {
        this.container.style.zIndex = this.getNextZIndex();
        this.messageInput.focus();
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
