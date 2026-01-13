// Update to work with SPA
document.addEventListener("DOMContentLoaded", function() {
    // This will run on initial load
    initializePage();
});

// Also run on SPA content loads
document.addEventListener("spa-content-loaded", function() {
    initializePage();
});

function initializePage() {
    // Find and relocate the header module if it exists
    const headerModule = document.getElementById("header-module");
    const headerContainer = document.getElementById("header-container");
    const modalsModule = document.getElementById("modals-module");
    const modalsContainer = document.getElementById("modals-container");

    if (headerModule && headerContainer) {
        // Clear and relocate header
        headerContainer.innerHTML = '';
        headerContainer.appendChild(headerModule);
    }

    if (modalsModule && modalsContainer) {
        // Clear and relocate modals
        modalsContainer.innerHTML = '';
        modalsContainer.appendChild(modalsModule);
    }

    // Initialize modals (your existing initModals function)
    initModals();

    // Dispatch event for other scripts
    const contentLoadedEvent = new CustomEvent("dynamicContentLoaded");
    document.dispatchEvent(contentLoadedEvent);
}

function initModals() {
    const registerModal = document.getElementById("register-modal");
    const loginModal = document.getElementById("login-modal");
    const backdrop = document.getElementById("modal-backdrop");
    const contentContainer = document.getElementById("content-container");

    const openRegisterBtns = document.querySelectorAll("#open-register");
    const openLoginBtns = document.querySelectorAll("#auth-btn");

    const closeRegisterBtn = document.querySelector(".close");
    const closeLoginBtn = document.querySelector(".close-login");

    const loginSubmitBtn = document.getElementById("sendButtonLogin");
    const registerSubmitBtn = document.querySelector(".submit-btn");

    function openModal(modal) {
        modal.style.display = "block";
        backdrop.style.display = "block";
        contentContainer.classList.add("blurred");
        document.body.classList.add("modal-open");
        // showStep(1); // < ERROR "showStep" IS UNDEFINED! (Alex: I saw it on the console when checking stuff on the site) Ensure first step is always shown when opening the register modal
    }

    function closeModal(modal) {
        modal.style.display = "none";
        backdrop.style.display = "none";
        contentContainer.classList.remove("blurred");
        document.body.classList.remove("modal-open");
    }

    openRegisterBtns.forEach(btn => {
        btn.addEventListener("click", () => openModal(registerModal));
    });

    openLoginBtns.forEach(btn => {
        btn.addEventListener("click", () => openModal(loginModal));
    });

    if (closeRegisterBtn) closeRegisterBtn.addEventListener("click", () => closeModal(registerModal));
    if (closeLoginBtn) closeLoginBtn.addEventListener("click", () => closeModal(loginModal));

    // Close modal if clicking outside (on backdrop)
    window.addEventListener("click", function(event) {
        if (event.target === backdrop) {
            closeModal(registerModal);
            closeModal(loginModal);
        }
    });

    // Handle form submissions
    if (registerSubmitBtn) {
        registerSubmitBtn.addEventListener("click", function() {
            const username = document.getElementById("username").value;
            const password = document.getElementById("password").value;

            if (username && password) {
                closeModal(registerModal);
            }
        });
    }

    if (loginSubmitBtn) {
        loginSubmitBtn.addEventListener("click", function() {
            const username = document.getElementById("loginUsername").value;
            const email = document.getElementById("loginEmail").value;
            const password = document.getElementById("loginPassword").value;

            if ((username || email) && password) {
                closeModal(loginModal);
            }
        });
    }
}
