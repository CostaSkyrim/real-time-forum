// fixHeader.js - Universal sticky header script for all pages
// This script ensures the header stays fixed at the top and handles layout adjustments

(function() {
    'use strict';
    
    function initializeHeader() {
        console.log('fixHeader.js: Initializing sticky header...');
        
        const header = document.querySelector('header');
        if (!header) {
            console.warn('fixHeader.js: Header element not found');
            return;
        }
        
        // Verify header has proper fixed positioning
        const headerStyles = window.getComputedStyle(header);
        const isFixed = headerStyles.position === 'fixed';
        
        console.log('fixHeader.js: Header found');
        console.log('  - Position:', headerStyles.position);
        console.log('  - Top:', headerStyles.top);
        console.log('  - Z-Index:', headerStyles.zIndex);
        console.log('  - Height:', headerStyles.height);
        
        if (!isFixed) {
            console.warn('fixHeader.js: Header position is not fixed, applying fallback CSS');
            header.style.position = 'fixed';
            header.style.top = '0';
            header.style.left = '0';
            header.style.right = '0';
            header.style.width = '100%';
            header.style.zIndex = '1001';
        }
        
        // Ensure body doesn't have conflicting padding that breaks layout
        if (document.body.style.paddingTop && document.body.style.paddingTop !== '0px') {
            console.log('fixHeader.js: Removing conflicting body padding-top');
            document.body.style.paddingTop = '0';
        }
        
        // Verify content container has proper margins
        const contentContainer = document.getElementById('content-container');
        if (contentContainer) {
            const contentStyles = window.getComputedStyle(contentContainer);
            console.log('fixHeader.js: Content container found');
            console.log('  - Padding-top:', contentStyles.paddingTop);
            console.log('  - Margin-right:', contentStyles.marginRight);
        }
        
        console.log('fixHeader.js: Header positioning complete');
    }
    
    // Wait for DOM to be fully loaded
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            setTimeout(initializeHeader, 50);
        });
    } else {
        // DOM is already loaded
        setTimeout(initializeHeader, 50);
    }
    
    // Also verify after a short delay to catch any dynamic DOM changes
    setTimeout(function() {
        const header = document.querySelector('header');
        if (header) {
            const rect = header.getBoundingClientRect();
            console.log('fixHeader.js: Final header position check - Top:', rect.top);
        }
    }, 500);
    
    // Expose a function to manually trigger header initialization if needed
    window.reinitializeHeader = function() {
        console.log('fixHeader.js: Manual reinitialization requested');
        initializeHeader();
    };
})();

