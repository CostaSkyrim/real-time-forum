console.log('OnlineUsersWidget.js script loaded');

class OnlineUsersWidget {
    constructor() {
        this.sidebar = null;
        this.usersList = null;
        this.onlineUsers = [];
        this.allUsers = [];
        this.initialized = false;
        this.pollingInterval = null;
        this.websocketInitialized = false;
    }

    // Initialize the widget and inject it into the DOM
    init() {
        if (this.initialized) {
            console.log('Widget already initialized');
            return;
        }

        try {
            // Create the widget HTML
            const widgetHTML = `
    <div id="online-users-sidebar" class="online-users-sidebar">
        <div class="online-users-header">
            <h3>
                Users
            </h3>
        </div>
    <div class="online-users-container">
        <div class="online-users-scrollable" id="online-users-scrollable">
            <ul class="online-users-list" id="online-users-list">
                <div class="online-users-empty">
                    <div class="empty-icon">
                        <i class="fas fa-user-slash"></i>
                    </div>
                    <p>Loading users...</p>
                </div>
            </ul>
        </div>
    </div>
</div>
`;

            // Inject the widget into the page
            const container = document.createElement('div');
            container.innerHTML = widgetHTML;
            document.body.appendChild(container.firstElementChild);

            console.log('Widget HTML injected into DOM');

            // Cache DOM elements
            this.sidebar = document.getElementById('online-users-sidebar');
            this.usersList = document.getElementById('online-users-list');

            if (!this.sidebar || !this.usersList) {
                throw new Error('Failed to find widget elements in DOM');
            }

            console.log('Sidebar element found:', this.sidebar);
            console.log('UsersList element found:', this.usersList);
            console.log('OnlineCount element found:', this.onlineCount);

            // Add CSS if not already added
            this.injectCSS();

            this.initialized = true;
            console.log('Online Users Widget initialized successfully');

            // Start listening to WebSocket events instead of polling
            this.setupWebSocketListeners();

        } catch (error) {
            console.error('Failed to initialize Online Users Widget:', error);
        }
    }

    // Inject the CSS file into the page
    injectCSS() {
        if (!document.querySelector('link[href="/static/styleOnlineUsers.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/static/styleOnlineUsers.css';
            document.head.appendChild(link);
            console.log('CSS injected');
        }
    }

    // Setup WebSocket event listeners for real-time user updates
    setupWebSocketListeners() {
        // Listen for initial online users list when socket connects
        window.addEventListener('websocket-online_users', (event) => {
            console.log('Received online_users event:', event.detail);
            this.handleOnlineUsersUpdate(event.detail);
        });

        // Listen for individual presence changes
        window.addEventListener('websocket-presence_update', (event) => {
            console.log('Received presence_update event:', event.detail);
            this.handlePresenceUpdate(event.detail);
        });

        // Listen for all users with presence info
        window.addEventListener('websocket-all_users', (event) => {
            console.log('Received all_users event:', event.detail);
            this.handleAllUsersUpdate(event.detail);
        });

        this.websocketInitialized = true;
        console.log('WebSocket listeners setup for Online Users Widget');

        // Fallback: if no data received within 2 seconds, try to fetch via API
        setTimeout(() => {
            if (this.allUsers.length === 0) {
                console.log('No WebSocket data received after 2s, attempting API fallback');
                this.fetchUsersViaAPI();
            }
        }, 2000);
    }

    // Fallback API fetch for users
    async fetchUsersViaAPI() {
        try {
            console.log('Fetching users via API fallback');
            const response = await fetch('/api/users/online');
            if (!response.ok) throw new Error('Failed to fetch users');

            const data = await response.json();
            if (data.users && data.users.length > 0) {
                console.log('Got users data from API:', data.users);
                this.allUsers = data.users;
                this.render();
            }
        } catch (error) {
            console.error('Error fetching users via API:', error);
        }
    }

    // Handle online users list update from WebSocket
    handleOnlineUsersUpdate(payload) {
        if (payload && payload.users) {
            this.allUsers = payload.users;
            this.render();
        }
    }

    // Handle individual presence change from WebSocket
    handlePresenceUpdate(payload) {
        if (!payload) return;

        const userID = payload.user_id;
        const isOnline = payload.online;

        // Find user in the list
        const userIndex = this.allUsers.findIndex(u => u.id === userID);

        if (userIndex !== -1) {
            // Update existing user's presence
            this.allUsers[userIndex].online = isOnline;
            this.allUsers[userIndex].last_seen = payload.last_seen;
        } else if (isOnline) {
            // Add new user if they're coming online
            this.allUsers.push({
                id: userID,
                user_name: payload.user_name,
                profile_pic: payload.profile_pic,
                online: isOnline,
                last_seen: payload.last_seen
            });
        }

        this.render();
    }

    // Handle all users with presence update
    handleAllUsersUpdate(payload) {
        if (payload && payload.users) {
            this.allUsers = payload.users;
            this.render();
        }
    }

    // Escape HTML to prevent XSS
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Create HTML element for a user item
    createUserElement(user, isOnline = true) {
        const statusText = isOnline ? 'Online' : 'Offline';
        const offlineClass = !isOnline ? 'offline' : '';
        const currentUserId = parseInt(window.currentUserId) || 0;
        const isSelf = user.id === currentUserId ? 'self' : '';

        return `
            <li class="online-user-item ${offlineClass} ${isSelf}" data-user-id="${user.id}">
                <img 
                    src="/image/${encodeURIComponent(user.profile_pic)}" 
                    alt="${this.escapeHtml(user.user_name)}"
                    class="user-avatar-small"
                    onerror="this.src='/image/default_pfp.jpg'"
                >
                <div class="user-info">
                    <p class="user-name">${this.escapeHtml(user.user_name)}</p>
                    <p class="user-status ${isOnline ? 'online' : 'offline'}">
                        <span class="status-dot ${isOnline ? 'online' : 'offline'}"></span>
                        ${statusText}
                    </p>
                </div>
            </li>
        `;
    }

    // Render the users list
    render() {
        if (!this.usersList) {
            console.log('usersList element not found');
            return;
        }

        console.log('Rendering users:', this.allUsers.length);

        // Empty state
        if (this.allUsers.length === 0) {
            this.usersList.innerHTML = `
            <div class="online-users-empty">
                <div class="empty-icon">
                    <i class="fas fa-user-slash"></i>
                </div>
                <p>No users available</p>
            </div>
        `;
            return;
        }

        let html = '';

        // Separate online and offline users
        const onlineUsers = this.allUsers.filter(u => u.online);
        const offlineUsers = this.allUsers.filter(u => !u.online);

        // Online users section
        if (onlineUsers.length > 0) {
            html += '<div class="users-section online-section">';
            html += '<div class="users-section-header">Online (' + onlineUsers.length + ')</div>';
            onlineUsers.forEach(user => {
                html += this.createUserElement(user, true);
            });
            html += '</div>';
        }

        // Offline users section
        if (offlineUsers.length > 0) {
            html += '<div class="users-section offline-section">';
            html += '<div class="users-section-header">Offline (' + offlineUsers.length + ')</div>';
            offlineUsers.forEach(user => {
                html += this.createUserElement(user, false);
            });
            html += '</div>';
        }

        this.usersList.innerHTML = html;

        // Add click listeners
        const currentUserId = parseInt(window.currentUserId) || 0;
        document.querySelectorAll('.online-user-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const userId = parseInt(item.getAttribute('data-user-id'));
                // Don't allow clicking on self
                if (userId === currentUserId) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                this.onUserClick(userId);
            });
        });
    }

    // Cleanup polling (no longer used, WebSocket handles updates)
    stopPolling() {
        if (this.pollingInterval) {
            clearInterval(this.pollingInterval);
            this.pollingInterval = null;
        }
    }

    // Handle user click
    onUserClick(userId) {
        console.log('User clicked:', userId);

        // Check if current user is logged in
        const authStatus = document.getElementById('auth-status');
        const isLoggedIn = authStatus ? authStatus.dataset.loggedIn === "true" : false;

        if (!isLoggedIn) {
            alert('Please log in to send messages');
            return;
        }

        // Prevent user from messaging themselves
        const currentUserId = parseInt(window.currentUserId) || 0;
        if (userId === currentUserId) {
            alert('You cannot message yourself');
            return;
        }

        // Find user info
        const user = this.allUsers.find(u => u.id === userId);
        if (!user) {
            console.error('User not found in list');
            return;
        }

        // Dispatch event for other components to handle
        const event = new CustomEvent('open-user-message', {
            detail: {
                userId: userId,
                userName: user.user_name,
                userProfile: user.profile_pic
            }
        });
        document.dispatchEvent(event);
    }

    // Destroy module
    destroy() {
        this.stopPolling();

        // Remove WebSocket event listeners
        window.removeEventListener('websocket-online_users', this.handleOnlineUsersUpdate);
        window.removeEventListener('websocket-presence_update', this.handlePresenceUpdate);
        window.removeEventListener('websocket-all_users', this.handleAllUsersUpdate);

        if (this.sidebar) {
            this.sidebar.remove();
        }
        this.initialized = false;
    }
}

// Create global instance
const onlineUsersWidget = new OnlineUsersWidget();

// Initialize when page is ready
function initializeOnlineUsersWidget() {
    console.log('Calling onlineUsersWidget.init()');
    onlineUsersWidget.init();
    console.log('onlineUsersWidget.init() completed');
}

// Try to initialize when DOMContentLoaded fires
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        console.log('DOMContentLoaded fired');
        setTimeout(initializeOnlineUsersWidget, 100);
    });
} else {
    console.log('DOM already loaded, initializing widget');
    setTimeout(initializeOnlineUsersWidget, 100);
}

window.OnlineUsersWidget = onlineUsersWidget;
