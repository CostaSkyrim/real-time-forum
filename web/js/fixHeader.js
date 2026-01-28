// FixHeader.js - Ensures header stays fixed at top and content has proper spacing
document.addEventListener('DOMContentLoaded', function() {
    console.log('FixHeader.js: Checking header positioning...');

    // Wait for header to be loaded
    setTimeout(function() {
        const header = document.querySelector('header');
        
        if (header) {
            // Verify header has proper fixed positioning
            const headerStyles = window.getComputedStyle(header);
            const isFixed = headerStyles.position === 'fixed';
            const topValue = headerStyles.top;
            const zIndex = headerStyles.zIndex;
            
            console.log('FixHeader.js: Header found');
            console.log('  - Position:', headerStyles.position);
            console.log('  - Top:', topValue);
            console.log('  - Z-Index:', zIndex);
            
            if (!isFixed) {
                console.warn('FixHeader.js: Header position is not fixed, applying CSS rules');
                header.style.position = 'fixed';
                header.style.top = '0';
                header.style.left = '0';
                header.style.right = '0';
                header.style.width = '100%';
                header.style.zIndex = '1001';
            }
            
            // Ensure body doesn't have conflicting padding that breaks layout
            if (document.body.style.paddingTop && document.body.style.paddingTop !== '0px') {
                console.log('FixHeader.js: Removing conflicting body padding-top');
                document.body.style.paddingTop = '0';
            }
            
            console.log('FixHeader.js: Header positioning verified');
        } else {
            console.warn('FixHeader.js: Header element not found');
        }
    }, 100);
});

