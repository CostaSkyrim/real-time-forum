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
toolbox run -c forum-dev sudo dnf install -y golang sqlite openssl make git podman docker curl

echo ""
echo "=== Ready! ==="
echo "To work on your project:"
echo "toolbox enter forum-dev"
echo ""