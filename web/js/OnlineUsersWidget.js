console.log('OnlineUsersWidget.js script loaded');

class OnlineUsersWidget {
    constructor(wsClient) {
        console.log("Online users widget called with wsClient:", wsClient);
        this.wsClient = wsClient;
        this.users = [];
        this.container = null;
        this.filter = 'all'; // 'all' 'offline' 'online'
        this.searchTerm = '';
        this.initialized = false;

        // Collapsed state
        this.sectionsCollapsed = {
            online: false,
            offline: false
        };

        // Render throttle
        this.searchDebounceTimer = null;
        this.pendingRender = false;
        this.renderScheduled = false;

        this.createWidgetUI();
        this.setupListeners();
    }

    createWidgetUI() {
        if (document.getElementById('online-users-sidebar')) {
            this.container = document.getElementById('online-users-sidebar');
            this.usersList = document.getElementById('online-users-list');
            return;
        }

        // Create the widget HTML
        const widgetHTML = `
            <div id="online-users-sidebar" class="online-users-sidebar">
            <div class="online-users-header">
                <h3>Users</h3>
                <input type="text" class="presence-search" placeholder="Search users...">
            </div>
            <div class="online-users-container">
                <div class="online-users-scrollable">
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

        const rightBlock = document.getElementById('right-block-container');
        if (rightBlock) {
            const container = document.createElement('div');
            container.innerHTML = widgetHTML;
            rightBlock.appendChild(container.firstElementChild);
            console.log('Widget HTML injected into right block');
        } else {
            console.log('Right block not found, appending to body');
            const container = document.createElement('div');
            container.innerHTML = widgetHTML;
            document.body.appendChild(container.firstElementChild);
        }

        this.container = document.getElementById('online-users-sidebar');
        this.usersList = document.getElementById('online-users-list');

        this.injectCSS();
        this.initialized = true;
    }

    injectCSS() {
        if (!document.querySelector('link[href="/static/styleOnlineUsers.css"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/static/styleOnlineUsers.css';
            document.head.appendChild(link);
            console.log('CSS injected');
        }
    }

    setupListeners() {
        console.log("Setting up listeners with wsClient:", this.wsClient);

        window.addEventListener('ws-visibility-changed', () => {
            this.scheduleRender();
        });

        this.wsClient.on('user_list_update', (payload) => {
            console.log("🔵 RECEIVED user_list_update:", payload);
            if (payload.users) {
                console.log(`Received ${payload.users.length} users:`, payload.users);
                this.users = payload.users;
                this.scheduleRender();
            } else {
                console.log("user_list_update payload has no users:", payload);
            }
        });

        this.wsClient.on('presence_update', (payload) => {
            console.log("🟢 RECEIVED presence_update:", payload);
            this.handlePresenceUpdate(payload);
        });

        this.wsClient.on('priority-boost', (payload) => {
            console.log("🟡 RECEIVED priority-boost:", payload);
            this.handlePriorityBoost(payload);
        });

        this.wsClient.on('unread_count_update', (payload) => {
            console.log("RECEIVED unread_count:", payload);
            this.handleUnreadCountUpdate(payload);
        });

        // Set up connection change listener
        this.wsClient.setCallback('onConnectionChange', (data) => {
            console.log("🔌 Connection status changed:", data.status);
        });
    }

    handleUnreadCountUpdate(payload) {
        console.log('🔵 OnlineUsersWidget.handleUnreadCountUpdate', payload);
        const { user_id, unread_count } = payload;
        // Update local data
        const userIndex = this.users.findIndex(u => u.id === user_id);
        if (userIndex !== -1) {
            this.users[userIndex].unread_count = unread_count;
        }
        // Update DOM directly
        const userItem = this.container?.querySelector(`[data-user-id="${user_id}"]`);
        if (userItem) {
            const userNameDiv = userItem.querySelector('.user-name');
            if (userNameDiv) {
                const oldBadge = userNameDiv.querySelector('.unread-badge');
                if (oldBadge) oldBadge.remove();
                if (unread_count > 0) {
                    const badge = document.createElement('span');
                    badge.className = 'unread-badge';
                    badge.textContent = unread_count;
                    userNameDiv.appendChild(badge);
                }
            }
        }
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
        this.users = this.sortUsers(this.users);
        this.scheduleRender();
    }

    handlePriorityBoost(payload) {
        const index = this.users.findIndex(u => u.id === payload.user_id);
        if (index !== -1) {
            setTimeout(() => {
                const element = this.container.querySelector(`[data-user-id="${payload.user_id}"]`);
                if (element) {
                    element.classList.add('priority-boost');
                    setTimeout(() => element.classList.remove('priority-boost'), 2000);
                }
            }, 0);
        }
    }

    setSearchTerm(term) {
        this.searchTerm = term.toLowerCase();

        if (this.searchDebounceTimer) {
            clearTimeout(this.searchDebounceTimer);
        }

        this.searchDebounceTimer = setTimeout(() => {
            this.scheduleRender();
        }, 300);
    }

    scheduleRender() {
        if (!this.renderScheduled) {
            this.renderScheduled = true;
            requestAnimationFrame(() => {
                this.render();
                this.renderScheduled = false;
            });
        }
    }

    getFilteredUsers() {
        let filtered = this.users;

        if (this.searchTerm) {
            filtered = filtered.filter(u =>
                u.user_name.toLowerCase().includes(this.searchTerm)
            );
        }

        return filtered;
    }

    sortUsers(users) {
        return [...users].sort((a, b) => {
            const timeA = a.last_message_time ? new Date(a.last_message_time) : null;
            const timeB = b.last_message_time ? new Date(b.last_message_time) : null;

            const hasA = !!timeA;
            const hasB = !!timeB;

            // Users with messages first
            if (hasA !== hasB) return hasA ? -1 : 1;

            // Newest message first
            if (hasA && hasB) return timeB - timeA;

            // Online users first
            if (a.online !== b.online) return a.online ? -1 : 1;

            // Alphabetical fallback
            return a.user_name.localeCompare(b.user_name);
        });
    }

    // Render the users list
    render() {
        if (!this.container) return;

        const filteredUsers = [...this.getFilteredUsers()];
        const totalUsers = this.users.length;

        const header = this.container?.querySelector('.online-users-header h3');

        if (header) {
            header.innerHTML = `Users (${totalUsers})`;
        }

        if (filteredUsers.length === 0) {
            this.usersList.innerHTML = `
                <div class="online-users-empty">
                    <div class="empty-icon">
                        <i class="fas fa-user-slash"></i>
                    </div>
                    <p>No users found</p>
                </div>
            `;
            return;
        }

        let html = '';

        // DEBUG
        console.table(this.users.map(u => ({
            name: u.user_name,
            last_message_time: u.last_message_time,
            hasField: Object.prototype.hasOwnProperty.call(u, 'last_message_time')
        })));

        const sortedUsers = this.sortUsers(filteredUsers);
        const onlineUsers = sortedUsers.filter(u => u.online);
        const offlineUsers = sortedUsers.filter(u => !u.online);

        // Online section
        if (onlineUsers.length > 0) {
            const isCollapsed = this.sectionsCollapsed.online;
            html += '<div class="users-section online-section">';
            html += `
            <div class="users-section-header ${isCollapsed ? 'collapsed' : ''}" data-section="online">
                <span class="section-toggle">${isCollapsed ? '▶' : '▼'}</span>
                <span class="section-title">Online (${onlineUsers.length})</span>
            </div>
        `;
            if (!isCollapsed) {
                html += '<div class="section-content">';
                onlineUsers.forEach(user => {
                    html += this.createUserItem(user);
                });
                html += '</div>';
            }
            html += '</div>';
        }

        // Offline section
        if (offlineUsers.length > 0) {
            const isCollapsed = this.sectionsCollapsed.offline;
            html += '<div class="users-section offline-section">';
            html += `
            <div class="users-section-header ${isCollapsed ? 'collapsed' : ''}" data-section="offline">
                <span class="section-toggle">${isCollapsed ? '▶' : '▼'}</span>
                <span class="section-title">Offline (${offlineUsers.length})</span>
            </div>
        `;
            if (!isCollapsed) {
                html += '<div class="section-content">';
                offlineUsers.forEach(user => {
                    html += this.createUserItem(user);
                });
                html += '</div>';
            }
            html += '</div>';
        }

        // DEBUG
        console.log('Rendering users with unread counts:', this.users.map(u => ({
            name: u.user_name,
            unread: u.unread_count
        })));

        this.usersList.innerHTML = html;
        this.attachClickListeners();
        this.attachSectionListeners();
    }

    attachClickListeners() {
        this.container?.querySelectorAll('.online-user-item').forEach(item => {
            const newItem = item.cloneNode(true);
            item.parentNode.replaceChild(newItem, item);

            newItem.addEventListener('click', (e) => {
                e.stopPropagation(); // Prevent triggering section header
                const userId = parseInt(newItem.dataset.userId);
                // Don't allow clicking on self
                if (userId === this.wsClient?.userId) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                this.openMessageWindow(userId);
            });
        });

        // Search input
        const searchInput = this.container?.querySelector('.presence-search');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.setSearchTerm(e.target.value);
            });
        }
    }

    toggleSection(section) {
        if (section === 'online' || section === 'offline') {
            this.sectionsCollapsed[section] = !this.sectionsCollapsed[section];
            this.render();
        }
    }

    attachSectionListeners() {
        this.container?.querySelectorAll('.users-section-header').forEach(header => {
            // Remove any existing listeners to avoid duplicates
            const newHeader = header.cloneNode(true);
            header.parentNode.replaceChild(newHeader, header);

            newHeader.addEventListener('click', (e) => {
                const section = newHeader.dataset.section;
                if (section) {
                    this.toggleSection(section);
                }
            });
        });
    }

    createUserItem(user) {
        const isCurrentUser = user.id === this.wsClient.userId;
        const statusClass = user.online ? 'online' : 'offline';
        const lastSeen = !user.online && user.last_seen ?
            `Last seen ${this.formatLastSeen(user.last_seen)}` : '';
        const isWindowOpen = this.wsClient.openMessageWindows.has(parseInt(user.id, 10));
        console.log(`user ${user.user_name} id=${user.id} (${typeof user.id}), windowOpen=${isWindowOpen}, mapKeys=`, [...this.wsClient.openMessageWindows.keys()]);
        const isIdle = isWindowOpen && document.hidden;
        let unreadCount = isWindowOpen && !isIdle ? 0 : (user.unread_count || 0);

        const badgeHtml = unreadCount > 0
            ? `<span class="unread-badge ${isIdle ? 'idle' : ''}">${unreadCount}</span>`
            : '';

        return `
        <li class="online-user-item ${statusClass} ${isCurrentUser ? 'current-user' : ''}" 
             data-user-id="${user.id}">
            <img src="/image/${user.profile_pic}" alt="${this.escapeHtml(user.user_name)}" 
                 class="user-avatar-small"
                 onerror="this.src='/image/default_pfp.jpg'">
            <div class="user-info">
                <div class="user-name">
                    ${this.escapeHtml(user.user_name)}
                    ${isCurrentUser ? '<span class="user-badge">(you)</span>' : ''}
                    ${unreadCount > 0 ? `<span class="unread-badge">${unreadCount}</span>` : ''}
                </div>
                <div class="user-status-container">
                    <div class="user-status">
                        <span class="status-dot ${statusClass}"></span>
                    </div>
                    ${lastSeen ? `<div class="last-seen">${lastSeen}</div>` : ''}
                </div>
            </div>
        </li>
    `;
    }

    openMessageWindow(userId) {
        const user = this.users.find(u => u.id === userId);
        if (user) {
            // Zero unread in data model
            user.unread_count = 0;

            const userIdStr = String(userId);
            const userItemEl = document.querySelector(
                `.online-user-item[data-user-id="${CSS.escape(userIdStr)}"]`
            );

            if (userItemEl) {
                const unreadBadgeEl = userItemEl.querySelector(".unread-badge");
                if (unreadBadgeEl) {
                    unreadBadgeEl.textContent = "0";
                    // since createUserItem only renders the badge when > 0, remove it
                    unreadBadgeEl.remove();
                }
            }

            this.scheduleRender();

            const event = new CustomEvent('open-user-message', {
                detail: {
                    userId: userId,
                    userName: user.user_name,
                    userProfile: user.profile_pic
                }
            });
            document.dispatchEvent(event);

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

    destroy() {
        if (this.container) {
            this.container.remove();
        }
    }
}
