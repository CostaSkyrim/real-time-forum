console.log('OnlineUsersWidget.js script loaded');

class OnlineUsersWidget {
    constructor(wsClient) {
        this.wsClient = wsClient;
        this.users = [];
        this.container = null;
        this.filter = 'all'; // 'all' 'offline' 'online'
        this.searchTerm = '';
        this.setupListeners();
    }

    setupListeners() {
        this.wsClient.on('user_list_update', (payload) => {
            if (payload.users) {
                this.users = payload.users;
                this.render();
            }
        });

        this.wsClient.on('presence_update', (payload) => {
            this.handlePresenceUpdate(payload);
        });

        this.wsClient.on('priority-boost', (payload) => {
            this.handlePriorityBoost(payload);
        });

        this.wsClient.requestAllUsers();
    }

    // Handle individual presence change from WebSocket
    handlePresenceUpdate(payload) {
        const index = this.users.findIndex(u => u.id === payload.user_id);
        if (index !== -1) {
            this.users[index].online = payload.online;
            this.users[index].last_seen = payload.last_seen;
        } else if (payload.online) {
            this.users.push({
                id: payload.user_id,
                user_name: payload.user_name,
                profile_pic: payload.profile_pic,
                online: true,
                last_seen: payload.last_seen
            });
        }
        this.render();
    }

    handlePriorityBoost(payload) {
        const index = this.users.findIndex(u => u.id === payload.user_id);
        if (index !== -1) {
            const user = this.users.splice(index, 1)[0];
            this.users.unshift(user);
            this.render();

            setTimeout(() => {
                const element = this.container.querySelector(`[data-user-id="${payload.user_id}"]`);
                if (element) {
                    element.classList.add('priority-boost');
                    setTimeout(() => element.classList.remove('priority-boost'), 2000);
                }
            }, 0);
        }
    }

    setFilter(filter) {
        this.filter = filter;
        this.render();
    }

    setSearchTerm(filter) {
        this.searchTerm = term.toLowerCase();
        this.render();
    }

    getFilteredUsers() {
        let filtered = this.users;

        if (this.searchTerm) {
            filtered = filtered.filter(u =>
                u.user_name.toLowerCase().includes(this.searchTerm)
            );
        }

        if (this.filter === 'online') {
            filtered = filtered.filter(u => u.online);
        } else if (this.filter === 'offline') {
            filtered = filtered.filter(u => !u.online);
        }

        return filtered.sort((a, b) => {
            if (a.online !== b.online) return a.online ? -1 : 1;
            return a.user_name.localeCompare(b.user_name);
        });
    }

    // Render the users list
    render() {
        if (!this.container) return;

        const filteredUsers = this.getFilteredUsers();
        const onlineCount = this.users.filter(u => u.online).length;

        let html = `
            <div class="presence-widget">
                <div class="presence-header">
                    <h3>Users <span class="user-count">(${this.users.length})</span></h3>
                    <div class="presence-filters">
                        <button class="filter-btn ${this.filter === 'all' ? 'active' : ''}" data-filter="all">All</button>
                        <button class="filter-btn ${this.filter === 'online' ? 'active' : ''}" data-filter="online">Online (${onlineCount})</button>
                        <button class="filter-btn ${this.filter === 'offline' ? 'active' : ''}" data-filter="offline">Offline</button>
                    </div>
                    <input type="text" class="presence-search" placeholder="Search users..." value="${this.escapeHtml(this.searchTerm)}">
                </div>
                <div class="presence-list">
        `;

        if (filteredUsers.length === 0) {
            html += '<div class="no-users">No users found</div>';
        } else {
            filteredUsers.forEach(user => {
                html += this.createUserItem(user);
            });
        }

        html += `
                </div>
            </div>
        `;
        
        this.container.innerHTML = html;

        // Attach event listeners
        this.container.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.setFilter(e.target.dataset.filter);
            });
        });

        const searchInput = this.container.querySelector('.presence-search');
        searchInput.addEventListener('input', (e) => {
            this.setSearchTerm(e.target.value);
        });

        this.container.querySelectorAll('.user-item').forEach(item => {
            item.addEventListener('click', (e) => {
                if (!e.target.closest('.user-status')) {
                    const userId = parseInt(item.dataset.userId);
                    if (userId !== this.wsClient.userId) {
                        this.openMessageWindow(userId);
                    }
                }
            });
        });
    }

    createUserItem(user) {
        const isCurrentUser = user.id === this.wsClient.userId;
        const statusClass = user.online ? 'online' : 'offline';
        const statusText = user.online ? 'Online' : 'Offline';
        const lastSeen = !user.online && user.last_seen ?
            `Last seen ${this.formatLastSeen(user.last_seen)}` : '';
        
        return `
            <div class="user-item ${statusClass} ${isCurrentUser ? 'current-user' : ''}" 
                 data-user-id="${user.id}">
                <img src="/image/${user.profile_pic}" alt="${this.escapeHtml(user.user_name)}" 
                     class="user-avatar"
                     onerror="this.src='/image/default_pfp.jpg'">
                <div class="user-info">
                    <div class="user-name">
                        ${this.escapeHtml(user.user_name)}
                        ${isCurrentUser ? '<span class="user-badge">(you)</span>' : ''}
                    </div>
                    <div class="user-status">
                        <span class="status-dot ${statusClass}"></span>
                        <span class="status-text">${statusText}</span>
                        ${lastSeen ? `<span class="last-seen">${lastSeen}</span>` : ''}
                    </div>
                </div>
            </div>
        `;
    }

    openMessageWindow(userId) {
        const user = this.users.find(u => u.id === userId);
        if (user) {
            this.wsClient.openMessageWindow(userId, user.user_name);
        }
    }

    formatLastSeen(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;
        
        if (diff < 60000) return 'just now';
        if (diff < 3600000) return Math.floor(diff / 60000) + ' minutes ago';
        if (diff < 86400000) return Math.floor(diff / 3600000) + ' hours ago';
        return date.toLocaleDateString();
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    mount(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container) {
            console.error('Container not found:', containerId);
            return;
        }
        this.render();
    }
}