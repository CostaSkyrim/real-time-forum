let isInitialLoad = true;

function refreshNotifications(notifications) {

    const notificationsSection = document.getElementById("notification-container");
    if (!notificationsSection) return;
    
    notificationsSection.innerHTML = ``

    if (!notifications || !Array.isArray(notifications) || notifications.length === 0) {
        notificationsSection.innerHTML = "<p class='no-notifications'>No notifications yet.</p>";
    } else {
        notifications.forEach(notif => {
            const notifElement = createNotificationElement(notif)
            notificationsSection.appendChild(notifElement);
        });

        addNotificationClickHandlers();
    }
}

function appendNotifs(Notifs) {
    let NotifsSection = document.getElementById("notification-container");
    if (!NotifsSection) return;

    Notifs.forEach(Notif => {
        n = createNotificationElement(Notif)
        NotifsSection.appendChild(n)
    });

    addNotificationClickHandlers();
}

function addNotificationClickHandlers() {
    document.querySelectorAll('.notification').forEach(notification => {
        notification.addEventListener('click', function(e) {
            // don't trigger if user clicked a link inside a notif
            if (e.target.tagName === 'A') return;

            const notificationId = this.dataset.notificationId;
            const targetId = this.dataset.targetId;
            const targetType = this.dataset.targetType;

            if (notificationId) {
                markNotificationAsSeen([parseInt(notificationId)]);

                if (targetId && targetType) {
                    // we could add navigation logic here
                    console.log(`Navigate to ${targetType} ${targetId}`)
                }
            }
        });
    });
}

function markNotificationAsSeen(notificationIds) {
    if (!notificationIds || notificationIds.length === 0) return;

    fetch('/notificationseen', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ notification_ids: notificationIds }),
        credentials: 'include'
    })
    .then(response => response.json())
    .then(data => {
        if (data.success) {
            notificationIds.forEach(id => {
                const notifElement = document.querySelector(`[data-notification-id="${id}"]`);
                if (notifElement) {
                    const newBadge = notifElement.querySelector('.new-notification');
                    if (newBadge) {
                        newBadge.remove();
                    }
                }
            });
        }
    })
    .catch(error => console.error('Failed to mark notifs as seen:', error));
}

window.stopLoadingNotifications = false;
let lastTriggerTimeNotifications = 0;
window.nextNotifPage = 1;

function handleScrollNotification() {
    const now = Date.now();

    if (window.stopLoadingNotifications) return;
    
    if ((window.innerHeight + window.scrollY) >= document.body.offsetHeight - 200) {
        if (now >= lastTriggerTimeNotifications + 1000) {
            lastTriggerTimeNotifications = now;
            fetchNotifs(15, window.nextNotifPage)
                .then(moreNotifications => {
                    if (moreNotifications.length === 0) {
                        window.stopLoadingNotifications = true;

                        const container = document.getElementById('notification-container');

                        if (container) {
                            const endMessage = document.createElement('p');
                            endMessage.className = 'no-more-notifications';
                            endMessage.textContent = 'No more notifications to load';

                            container.appendChild(endMessage);
                        }
                    } else {
                        window.nextNotifPage++;
                        appendNotifs(moreNotifications);
                    }
                })
                .catch(error => {

                    window.stopLoadingNotifications = true;
                    console.log("Error fetching more Notifications:", error);
                });
        }
    }
}

function setupNotificationBadge() {
    const badge = document.getElementById('notification-badge');
    const button = document.getElementById('notifications-button');

    if (badge && button) {
        button.addEventListener('click', function() {
            if (badge.textContent && badge.textContent !== '') {
                // mark all as seen
                const unseenNotifs = Array.from(document.querySelectorAll('.notification .new-notification'))
                    .map(el => {
                        const notifElement = el.closest('.notification');
                        return notifElement ? parseInt(notifElement.dataset.notificationId) : null;
                    })
                    .filter(id => id !== null && !isNaN(id));
                
                if (unseenNotifs.length > 0) {
                    markNotificationAsSeen(unseenNotifs);
                }
            }
        });
    }
}

window.addEventListener('ws-new-notification', (event) => {
    window.nextNotifPage = 1;
    window.stopLoadingNotifications = false;

    fetchNotifs(15, 0)
        .then(notifications => {
            refreshNotifications(notifications);

            const badge = document.getElementById('notification-badge');
            if (badge && badge.style.display === 'flex') {
                badge.classList.add('new-pulse');
                setTimeout(() => badge.classList.remove('new-pulse'), 1000);
            }
        })
        .catch(error => {
            console.error('Failed to refresh notifications:', error);
        });
});

window.addEventListener('ws-notification-count', (event) => {
    console.log('Notification count update from server:', event.detail);
    const { count } = event.detail;
    const badge = document.getElementById('notification-badge');
    const button = document.getElementById('notifications-button');
    
    if (badge) {
        if (count > 0) {
            const previousCount = parseInt(badge.textContent) || 0;

            badge.textContent = count;
            badge.style.display = 'flex';
            badge.classList.remove('no-animation');

            if (count > previousCount && !isInitialLoad) {
                badge.classList.add('new-pulse');
                setTimeout(() => badge.classList.remove('new-pulse'), 1000);
            }
            if (button) button.classList.add('notification-active');
        } else {
            badge.textContent = '';
            badge.style.display = 'none';
            if (button) button.classList.remove('notification-active');
        }
    }

    isInitialLoad = false;
});

function initializePage() {
    initializePageContent();
}

function initializePageContent() {
    const loadNotifications = () => {
        const notificationsDataElement = document.getElementById('notifications-data');
        if (notificationsDataElement) {
            try {
                const notificationsJson = notificationsDataElement.dataset.json;

                if (notificationsJson) {
                    const notifications = JSON.parse(notificationsJson);
                    if (notifications && notifications.length > 0) {
                        refreshNotifications(notifications);
                        return;
                    }
                }
            } catch (error) {
                console.error("Error parsing notifs json:", error);
            }
        }

        fetchNotifs(15, 0)
            .then(notifications => {
                refreshNotifications(notifications);
            })
            .catch(error => {
                console.error('Failed to fetch notifs:', error);
                const container = document.getElementById('notification-container');
                if (container) {
                    container.innerHTML = '<p class ="no-notifications">Failed to load notifications. Please refresh.</p>';
                }
            });
    };

    loadNotifications();
    setupNotificationBadge();
    window.addEventListener("scroll", handleScrollNotification);
}

document.addEventListener("spa-content-loaded", () => {
    window.stopLoadingNotifications = false;
    window.nextNotifPage = 1;

    if (typeof initializePage === 'function') {
        initializePage();
    }
});

if (document.readyState === 'loading') {
    document.addEventListener("DOMContentLoaded", initializePage);
} else {
    initializePage();
}

