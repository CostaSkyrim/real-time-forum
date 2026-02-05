console.log('OnlineUsersWidget.js script loaded');

class OnlineUsersWidget {
    constructor() {
        this.sidebar = null;
        this.usersList = null;
        this.onlineCount = null;
        this.onlineUsers = [];
        this.allUsers = [];
        this.initialized = false;
        this.pollingInterval = null;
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
                <span class="online-count-badge" id="online-count">0</span>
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
            this.onlineCount = document.getElementById('online-count');

            if (!this.sidebar || !this.usersList || !this.onlineCount) {
                throw new Error('Failed to find widget elements in DOM');
            }

            console.log('Sidebar element found:', this.sidebar);
            console.log('UsersList element found:', this.usersList);
            console.log('OnlineCount element found:', this.onlineCount);

            // Add CSS if not already added
            this.injectCSS();

            this.initialized = true;
            console.log('Online Users Widget initialized successfully');

            // Start fetching users
            this.startPolling();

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

    // Fetch all users from the server
    async fetchOnlineUsers() {
        try {
            console.log('Fetching users from /api/users/online');
            const response = await fetch('/api/users/online');
            if (!response.ok) throw new Error('Failed to fetch users');

            const data = await response.json();
            console.log('Received users data:', data);
            this.allUsers = data.users || [];
            this.onlineUsers = this.allUsers; // For now, show all as online i'll change this later
            this.render();
        } catch (error) {
            console.error('Error fetching users:', error);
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

        return `
            <li class="online-user-item ${offlineClass}" data-user-id="${user.id}">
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

        // Online users section
        const onlineUsers = this.allUsers;
        if (onlineUsers.length > 0) {
            html += '<div class="users-section online-section">';
            html += '<div class="users-section-header">Online (' + onlineUsers.length + ')</div>';
            onlineUsers.forEach(user => {
                html += this.createUserElement(user, true);
            });
            html += '</div>';
        }

        this.usersList.innerHTML = html;

        // Add click listeners
        document.querySelectorAll('.online-user-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const userId = parseInt(item.getAttribute('data-user-id'));
                this.onUserClick(userId);
            });
        });

        // Update online count
        if (this.onlineCount) {
            this.onlineCount.textContent = onlineUsers.length;
        }
    }

    // Start polling for online users
    startPolling() {
        console.log('Starting polling for users');
        // Fetch immediately
        this.fetchOnlineUsers();

        // Then poll every 5 seconds
        // NOTE: This should change to websocket
        this.pollingInterval = setInterval(() => {
            if (this.initialized) {
                console.log('Polling... fetching users');
                this.fetchOnlineUsers();
            }
        }, 5000);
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
        if (this.pollingInterval) {
            clearInterval(this.pollingInterval);
        }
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
