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

        if (authStatus) {
            document.getElementById('auth-status').setAttribute('data-logged-in',
                authStatus.getAttribute('data-logged-in'));
        }

        if (activeUserRole) {
            document.getElementById('active-user-role').setAttribute('data-value',
                activeUserRole.getAttribute('data-value'));
        }

        if (activeUserName) {
            document.getElementById('active-user-name').setAttribute('data-value',
                activeUserName.getAttribute('data-value'));
        }
    }

    reinitializePage() {
        // Dispatch event for scripts to reinitialize
        document.dispatchEvent(new CustomEvent('spa-content-loaded'));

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
