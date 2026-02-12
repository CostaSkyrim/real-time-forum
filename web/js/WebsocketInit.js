console.log('Message WebSocket initializer loaded');

const MessageWebSocketInitializer = {
    initialized: false,
    currentUserId: null,
    initCalled: false,

    init() {
        // Prevent multiple init calls
        if (this.initCalled) {
            return;
        }
        this.initCalled = true;

        // Wait for DOM to be ready
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.doInit());
        } else {
            this.doInit();
        }
    },

    doInit() {
        const userId = this.getCurrentUserId();
        
        if (!userId || userId <= 0) {
            console.log('User not logged in, skipping Message WebSocket init');
            return false;
        }

        // Wait for WebSocketManager to be available
        if (typeof WebSocketManager === 'undefined') {
            console.warn('WebSocketManager not loaded, will retry');
            setTimeout(() => this.doInit(), 200);
            return false;
        }

        try {
            const wsManager = WebSocketManager.getInstance();
            wsManager.init(userId);
            
            this.initialized = true;
            this.currentUserId = userId;
            
            // Store globally for debugging
            window.messageWebSocketManager = wsManager;
            
            console.log('✅ Message WebSocket initialized for user:', userId);
            return true;
        } catch (error) {
            console.error('Failed to initialize Message WebSocket:', error);
            return false;
        }
    },

    getCurrentUserId() {
        // Check multiple sources
        if (window.currentUserId > 0) {
            return window.currentUserId;
        }
        
        const authStatus = document.getElementById('auth-status');
        if (authStatus && authStatus.dataset.userId) {
            return parseInt(authStatus.dataset.userId);
        }
        
        const activeUserId = document.getElementById('active-user-id');
        if (activeUserId && activeUserId.dataset.value) {
            return parseInt(activeUserId.dataset.value);
        }
        
        return 0;
    },

    reinit() {
        const newUserId = this.getCurrentUserId();
        
        if (newUserId > 0) {
            if (!this.initialized || this.currentUserId !== newUserId) {
                console.log('Reinitializing Message WebSocket for user:', newUserId);
                this.initCalled = false; // Allow reinit
                this.init();
            }
        }
    }
};

// Don't auto-initialize on DOMContentLoaded - let the manager handle it
// Just make it globally available
window.MessageWebSocketInitializer = MessageWebSocketInitializer;