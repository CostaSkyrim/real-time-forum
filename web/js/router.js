class SPARouter {
    constructor() {
        this.contentContainer = document.getElementById('app-content');
        this.init();
    }

    init() {
        // Handle initial load
        window.addEventListener('load', () => this.loadPage(window.location.pathname));

        // Handle browser navigation
        window.addEventListener('popstate', () => this.loadPage(window.location.pathname, false));

        // Intercept link clicks
        document.addEventListener('click', (e) => {
            const link = e.target.closest('a[href]');
            if (link && link.href.startsWith(window.location.origin)) {
                e.preventDefault();
                const href = link.getAttribute('href');
                this.loadPage(href);
            }
        });

        // Handle form submissions that redirect
        document.addEventListener('submit', (e) => {
            const form = e.target;
            if (form.method === 'post') {
                e.preventDefault();

                // Submit via AJAX
                const formData = new FormData(form);
                fetch(form.action, {
                    method: 'POST',
                    body: formData
                })
                    .then(response => response.text())
                    .then(html => {
                        // Extract the content from the response
                        this.extractAndLoadContent(html, form.action);
                    });
            }
        });
    }

    async loadPage(url, pushState = true) {
        try {
            // Update URL in address bar
            if (pushState && window.location.pathname !== url) {
                history.pushState({}, '', url);
            }

            // Show loading indicator
            this.contentContainer.innerHTML = '<div class="loading">Loading...</div>';

            let fetchUrl = url;
            if (url === '/notificationfeed' || url.startsWith('/notificationfeed?')) {
                const separator = url.includes('?') ? '&' : '?';
                fetchUrl = `${url}${separator}partial=true`;
            }

            // Fetch the page
            const response = await fetch(fetchUrl, {
                headers: {
                    'X-Requested-With': 'XMLHttpRequest'
                }
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const html = await response.text();
            this.extractAndLoadContent(html, url);

        } catch (error) {
            console.error('Failed to load page:', error);
            this.contentContainer.innerHTML = `
                <div class="error">
                    <h1>Error loading page</h1>
                    <p>${error.message}</p>
                    <a href="/">Go home</a>
                </div>
            `;
        }
    }

    extractAndLoadContent(fullHtml, url) {
        // Parse the HTML
        const parser = new DOMParser();
        const doc = parser.parseFromString(fullHtml, 'text/html');

        const hasFullPageStructure = doc.querySelector('html') !== null;

        let content;

        // Extract only the main content
        if (hasFullPageStructure) {
            content = doc.querySelector('#content-container') ||
                doc.querySelector('.layout') ||
                doc.querySelector('main') ||
                doc.body;
        } else {
            content = doc.body;
        }

        // Update the content
        this.contentContainer.innerHTML = content.innerHTML;

        // Update any hidden auth elements
        this.updateAuthElements(doc);
        this.updateWindowUserGlobals();

        if (window.MessageWebSocketInitializer) {
            setTimeout(() => {
                window.MessageWebSocketInitializer.reinit();
            }, 50);
        }

        // Update the page title
        document.title = doc.title;

        // Reinitialize scripts
        this.reinitializePage();

        // Scroll to top
        window.scrollTo(0, 0);
    }

    updateAuthElements(doc) {
        // Update hidden auth status elements
        const authStatus = doc.getElementById('auth-status');
        const activeUserRole = doc.getElementById('active-user-role');
        const activeUserName = doc.getElementById('active-user-name');
        const activeUserId = doc.getElementById('active-user-id');

        if (authStatus) {
            const existingAuthStatus = document.getElementById('auth-status');
            if (existingAuthStatus) {
                existingAuthStatus.setAttribute('data-logged-in',
                    authStatus.getAttribute('data-logged-in'));

                // Also update data-user-id if it exists
                const userId = authStatus.getAttribute('data-user-id');
                if (userId) {
                    existingAuthStatus.setAttribute('data-user-id', userId);
                }
            } else {
                // Create it if it doesn't exist
                const newAuthStatus = document.createElement('div');
                newAuthStatus.id = 'auth-status';
                newAuthStatus.style.display = 'none';
                newAuthStatus.setAttribute('data-logged-in',
                    authStatus.getAttribute('data-logged-in'));
                newAuthStatus.setAttribute('data-user-id',
                    authStatus.getAttribute('data-user-id') || '0');
                document.body.appendChild(newAuthStatus);
            }
        }

        if (activeUserRole) {
            const existing = document.getElementById('active-user-role');
            if (existing) {
                existing.setAttribute('data-value',
                    activeUserRole.getAttribute('data-value'));
            }
        }

        if (activeUserName) {
            const existing = document.getElementById('active-user-name');
            if (existing) {
                existing.setAttribute('data-value',
                    activeUserName.getAttribute('data-value'));
            }
        }

        // Update active-user-id element
        if (activeUserId) {
            const existing = document.getElementById('active-user-id');
            if (existing) {
                existing.setAttribute('data-value',
                    activeUserId.getAttribute('data-value'));
            } else {
                // Create it if it doesn't exist
                const newElem = document.createElement('div');
                newElem.id = 'active-user-id';
                newElem.style.display = 'none';
                newElem.setAttribute('data-value', activeUserId.getAttribute('data-value'));
                document.body.appendChild(newElem);
            }
        }

        this.updateWindowUserGlobals(doc);
    }

    updateWindowUserGlobals(doc) {
        const authStatus = doc.getElementById('auth-status');
        const activeUserId = doc.getElementById('active-user-id');
        const activeUserName = doc.getElementById('active-user-name');
        const activeUserRole = doc.getElementById('active-user-role');

        if (authStatus) {
            const isLoggedIn = authStatus.getAttribute('data-logged-in') === 'true';
            window.isLoggedIn = isLoggedIn;

            const userId = authStatus.getAttribute('data-user-id') ||
                (activeUserId ? activeUserId.getAttribute('data-value') : '0');
            window.currentUserId = parseInt(userId) || 0;
        }

        if (activeUserName) {
            window.currentUserName = activeUserName.getAttribute('data-value') || '';
        }

        if (activeUserRole) {
            window.currentUserRole = parseInt(activeUserRole.getAttribute('data-value')) || 0;
        }

        console.log('Updated window user globals:', {
            currentUserId: window.currentUserId,
            currentUserName: window.currentUserName,
            currentUserRole: window.currentUserRole,
            isLoggedIn: window.isLoggedIn
        });
    }

    reinitializePage() {
        // Dispatch event for scripts to reinitialize
        document.dispatchEvent(new CustomEvent('spa-content-loaded'));

        // Update window globals based on current DOM
        this.updateWindowUserGlobals(document);

        // Re-run your existing initialization functions
        if (window.hookAllButtons) {
            hookAllButtons();
        }

        if (window.setupCommentEventDelegation) {
            setupCommentEventDelegation();
        }

        if (window.initializeButtonGroups) {
            initializeButtonGroups();
        }

        if (window.initializeCategorySelection) {
            initializeCategorySelection();
        }

        if (window.initializeSidebarToggle) {
            initializeSidebarToggle();
        }

        // Re-attach event listeners to any new elements
        this.rebindEvents();
    }

    rebindEvents() {
        // Rebind any global event listeners that might have been lost
        // This ensures new elements added to DOM get event listeners
    }

    // Helper to navigate programmatically
    navigate(path) {
        this.loadPage(path);
    }
}

// Create global router instance
window.router = new SPARouter();

// Initialize Online Users Widget after router is ready
if (window.onlineUsersWidget) {
    console.log('Initializing Online Users Widget');
    window.onlineUsersWidget.init();
}
