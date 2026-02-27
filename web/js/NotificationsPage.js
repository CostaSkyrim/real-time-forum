window.stopLoadingNotifications = false;
let lastTriggerTimeNotifications = 0;
window.nextNotifPage = 1;
let onNotifPage = false;

window._notificationsInitialLoad = true;

function refreshNotifications(notifications) {

    const notificationsSection = document.getElementById("notification-container");
    if (!notificationsSection) return;
    
    notificationsSection.innerHTML = '';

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

    const validIds = notificationIds.filter(id => id & id > 0);
    if (validIds.length === 0) return;

    fetch('/notificationseen', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ notification_ids: validIds }),
        credentials: 'include'
    })
    .then(response => response.json())
    .then(data => {
        if (data.success) {
            validIds.forEach(id => {
                const notifElement = document.querySelector(`[data-notification-id="${id}"]`);
                if (notifElement) {
                    const newBadge = notifElement.querySelector('.new-notification');
                    if (newBadge) {
                        newBadge.remove();
                    }
                }
            });

            const maxId = Math.max(...notificationIds);
            const currentMax = parseInt(sessionStorage.getItem('lastSeenNotificationId')) || 0;
            if (maxId > currentMax) {
                sessionStorage.setItem('lastSeenNotificationId', maxId);
            }
            updateBadgeAfterSeen(notificationIds.length);
        }
    })
    .catch(error => console.error('Failed to mark notifs as seen:', error));
}

function updateBadgeAfterSeen(seenCount) {
    const badge = document.getElementById('notification-badge');
    if (!badge) return;

    const currentCount = parseInt(badge.textContent) || 0;
    const newCount = Math.max(0, currentCount - seenCount);

    if (newCount === 0) {
        badge.textContent = '';
        badge.style.display = 'none';
        badge.classList.remove('new-pulse', 'no-animation');

        const button = document.getElementById('notifications-button');
        if (button) {
            button.classList.remove('notification-active');
        }
    } else {
        badge.textContent = newCount;
    }
}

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
        button.addEventListener('click', function(e) {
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

function clearNotificationBadge() {
    const badge = document.getElementById('notification-badge');
    const button  = document.getElementById('notifications-button');

    if (badge) {
        badge.textContent = '';
        badge.style.display = 'none';
        badge.classList.remove('new-pulse', 'no-animation');
    }

    if (button) {
        button.classList.remove('notification-active');
    }
}

function restoreBadge() {
    if (window.location.pathname.includes('/notificationfeed')) {
        clearNotificationBadge();
        return;
    }

    fetchNotifs(1, 0)
        .then(notifications => {
            const unreadCount = notifications.filter(n => !n.Seen).length;
            const badge = document.getElementById('notification-badge');
            const button = document.getElementById('notifications-button');

            if (badge) {
                if (unreadCount > 0) {
                    badge.textContent = unreadCount;
                    badge.style.display = 'flex';
                    badge.style.alignItems = 'center';
                    badge.style.justifyContent = 'center';
                    badge.classList.remove('no-animation');

                    if (button) {
                        button.classList.add('notification-active');
                    }
                } else {
                    badge.textContent = '';
                    badge.style.display = 'none';
                    badge.classList.remove('new-pulse', 'no-animation');

                    if (button) {
                        button.classList.remove('notification-active');
                    }
                }
            }
        })
        .catch(error => console.error('Failed to restore badge state:', error));
}

window.addEventListener('ws-new-notification', (event) => {
    window.nextNotifPage = 1;
    window.stopLoadingNotifications = false;
    const notifPage = window.location.pathname.includes('/notificationfeed');

    if (notifPage) {
        fetchNotifs(15, 0)
        .then(notifications => {
            refreshNotifications(notifications);

            const unreadNotifs = notifications.filter(n => !n.Seen).map(n => n.ID).filter(id => id > 0);
            if (unreadNotifs.length > 0) {
                markNotificationAsSeen(unreadNotifs);

                const maxSeenId = Math.max(...unreadNotifs);
                sessionStorage.setItem('lastSeenNotificationId', maxSeenId);
            }
            clearNotificationBadge();
        })
        .catch(error => {
            console.error('Failed to refresh notifications:', error);
        });
    } else {
        fetchNotifs(15, 0)
        .then(notifications => {
            const unreadCount = notifications.filter(n => !n.Seen).length;
            const badge = document.getElementById('notification-badge');
                
            if (badge && unreadCount > 0) {
                badge.textContent = unreadCount;
                badge.style.display = 'flex';
                badge.classList.remove('no-animation');
                badge.classList.add('new-pulse');
                setTimeout(() => badge.classList.remove('new-pulse'), 1000);
                    
                const button = document.getElementById('notifications-button');
                if (button) button.classList.add('notification-active');
            }
        })
        .catch(error => {
            console.error('Failed to refresh notifications:', error);
        });
    }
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
                        window._notificationsInitialLoad = false;

                        if (window.location.pathname.includes('/notificationfeed')) {
                            const unreadNotifs = notifications.filter(n => !n.Seen).map(n => n.ID);
                            if (unreadNotifs.length > 0) {
                                markNotificationAsSeen(unreadNotifs);
                            }
                            clearNotificationBadge;
                        } else {
                            restoreBadge();
                        }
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
                window._notificationsInitialLoad = false;

                if (window.location.pathname.includes('/notificationfeed')) {
                    const unreadNotifs = notifications.filter(n => !n.Seen).map(n => n.ID);

                    if (unreadNotifs.length > 0) {
                        markNotificationAsSeen(unreadNotifs);
                    }
                    clearNotificationBadge();
                } else {
                    restoreBadge();
                }
            })
            .catch(error => {
                console.error('Failed to fetch notifs:', error);
                const container = document.getElementById('notification-container');
                if (container) {
                    container.innerHTML = '<p class ="no-notifications">Failed to load notifications. Please refresh.</p>';
                }
                window._notificationsInitialLoad = false;
            });
    };

    loadNotifications();
    setupNotificationBadge();
    window.addEventListener("scroll", handleScrollNotification);
}

document.addEventListener("spa-content-loaded", () => {
    const wasOnNotifPage = onNotifPage;
    onNotifPage = window.location.pathname.includes('/notificationfeed');
    
    window.stopLoadingNotifications = false;
    window.nextNotifPage = 1;

    if (window.wsClient) {
        window.wsClient.setNotificationPageState(onNotifPage);
    }

    if (onNotifPage) {
        clearNotificationBadge();

        fetch('/notificationseen/all', {
            method: 'POST',
            credentials: 'include'
        })
        .then(() => {
            sessionStorage.setItem('lastSeenNotificationId', 'all');
            const badge = document.getElementById('notification-badge');
            if (badge) {
                badge.textContent = '';
                badge.style.display = 'none';
            }
        })
        .catch(error => console.error('Failed to mark all as seen:', error));

        // Mark any new notifications in the current list as seen
        setTimeout(() => {
            const unreadNotifs = Array.from(document.querySelectorAll('.notification .new-notification'))
                .map(el => {
                    const notifElement = el.closest('.notification');
                    const id = notifElement ? parseInt(notifElement.dataset.notificationId) : null;
                    return id && id > 0 ? id: null;
                })
                .filter(id => id !== null && !isNaN(id));
            
            if (unreadNotifs.length > 0) {
                markNotificationAsSeen(unreadNotifs);
            }
        }, 500);
    } else if (wasOnNotifPage && window.wsClient) {
        restoreBadge();
    }

    if (typeof initializePage === 'function') {
        initializePage();
    }
});

if (document.readyState === 'loading') {
    document.addEventListener("DOMContentLoaded", initializePage);
} else {
    initializePage();
}

