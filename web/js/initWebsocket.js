let wsClient = null;
let presenceWidget = null;

function initializeWebSocket() {
    const currentUser = document.getElementById('current-user');
    const userId = currentUser?.dataset.userId ? parseInt(currentUser.dataset.userId) : null;

    console.log("Current user element:", currentUser);
    console.log("userId:", userId);
    
    if (!userId || userId <= 0) {
        console.log('User not logged in, skipping WebSocket');
        return;
    }

    wsClient = new WebSocketClient();

    wsClient.setCallback('onConnectionChange', (data) => {
        console.log('Connection status:', data.status);
        const indicator = document.getElementById('connection-indicator');
        if (indicator) {
            indicator.className = data.status === 'connected' ? 'connected' : 'disconnected';
        }
    });

    wsClient.setCallback('onNotification', (data) => {
        if (data.type === 'new') {
            // We could add a notification sound here
        }
    });

    wsClient.connect(userId);

    presenceWidget = new OnlineUsersWidget(wsClient);

    window.wsClient = wsClient;
    window.presenceWidget = presenceWidget;

    return wsClient;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(initializeWebSocket, 100);
    });
} else {
    setTimeout(initializeWebSocket, 100);
}

window.addEventListener('beforeunload', () => {
    if (wsClient) {
        wsClient.disconnect();
    }
});

if (Notification && Notification.permission === 'default') {
    Notification.requestPermission();
}