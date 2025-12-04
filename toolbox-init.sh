#!/bin/bash

echo "=========================================="
echo "  Forum Development Toolbox"
echo "=========================================="

echo "Creating/entering toolbox 'forum-dev'..."

# Create or enter toolbox
toolbox create forum-dev -y -c 2>/dev/null || echo "Toolbox exists, entering..."

# Run setup inside toolbox
toolbox run -c forum-dev /bin/bash -c "
    echo '=== Installing dependencies ==='
    sudo dnf install -y golang sqlite openssl make git podman docker curl
    
    echo ''
    echo '=== Ready! ==='
    echo 'Your project directory: /home/\$USER/projects/forum'
    echo ''
    echo 'To work on your project:'
    echo '1. toolbox enter forum-dev'
    echo '2. Copy your project files to ~/projects/forum/'
    echo '3. Run your scripts normally'
    echo ''
"

echo ""
echo "Toolbox ready! To start working:"
echo "1. toolbox enter forum-dev"
echo "2. Navigate to your project"
echo "3. Run your existing scripts"
echo ""