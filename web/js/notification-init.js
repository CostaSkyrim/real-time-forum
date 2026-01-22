import { initializeNotificationWebSocket } from './WsNotification.js';

function isUserLoggedIn() {
    const authStatus = document.getElementById('auth-status');
    if (authStatus && authStatus.dataset.loggedIn === 'true') {
        return true;
    }

    const activeUserName = document.getElementById('active-user-name');
    return activeUserName && activeUserName.dataset.value !== '';
}

function initializeNotificationsIfLoggedIn() {
    if (isUserLoggedIn()) {
        console.log('User is logged in, initializing ws notifs');
        initializeNotificationWebSocket();
    } else {
        console.log('User is not logged in, skipping notifs');
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeNotificationsIfLoggedIn);
} else {
    initializeNotificationsIfLoggedIn();
}

document.addEventListener('spa-content-loaded', initializeNotificationsIfLoggedIn);

export { initializeNotificationsIfLoggedIn };