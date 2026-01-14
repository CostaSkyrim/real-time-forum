#!/bin/bash

echo "=========================================="
echo "  Forum Development Toolbox"
echo "=========================================="

echo "Setting up toolbox 'forum-dev'..."

# Check if toolbox exists, create if not
if ! toolbox list | grep -q "forum-dev"; then
    echo "Creating toolbox 'forum-dev'..."
    toolbox create forum-dev -y
else
    echo "Toolbox 'forum-dev' already exists."
fi

echo "=== Installing dependencies ==="
toolbox run -c forum-dev sudo dnf install -y \
    golang \
    sqlite \
    sqlite-devel \
    openssl \
    make \
    git \
    curl \
    wget\
    jq \
    nodejs \
    npm

echo ""
echo "=== Ready! ==="
echo "To work on your project:"
echo "1. Enter toolbox:"
echo "   toolbox enter forum-dev"
echo ""
echo "2. Navigate to your project and run:"
echo "   make keystart (https)"
echo "   make cleanstart (http)"
echo ""