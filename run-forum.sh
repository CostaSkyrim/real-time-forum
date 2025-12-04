#!/bin/bash

set -e

# Default modes
# These could be changed through command line arguments in production
MODE="${1:-dev}"
IMAGE_NAME="forum-app"
CONTAINER_NAME="forum-container"
PORT="${2:-8080}"

# Detect container runtime
if command -v docker &> /dev/null && docker ps &> /dev/null; then
    RUNTIME="docker"
elif command -v podman &> /dev/null && podman ps &> /dev/null; then
    RUNTIME="podman"
else
    echo "Error: Neither docker nor podman found."
    exit 1
fi

echo "Using $RUNTIME as container runtime"

# Paths for bind mounts
DATA_DIR="$(pwd)/data"
CONFIG_FILE="$(pwd)/configs.json"
CERTS_DIR="$(pwd)/certs"

# Ensure directories exist
mkdir -p "$DATA_DIR" "$CERTS_DIR"

# Remove existing containers
echo "Removing old container..."
$RUNTIME stop "$CONTAINER_NAME" 2>/dev/null || true
$RUNTIME rm "$CONTAINER_NAME" 2>/dev/null || true

# Build fresh image
# make gen-certs

echo "Building Docker image '$IMAGE_NAME'..."
$RUNTIME build -t "$IMAGE_NAME" .

# Run new container
echo "Running new container '$CONTAINER_NAME' in $MODE mode..."
$RUNTIME run -d \
    -p "$PORT":8080 \
    -v "$DATA_DIR:/forum/data" \
    -v "$CONFIG_FILE:/forum/configs.json" \
    -v "$CERTS_DIR:/forum/certs" \
    -e "POPULATE_DB=true" \
    --name "$CONTAINER_NAME" \
    "$IMAGE_NAME"
    
    # This is where we could run production variables instead



echo "Forum app running on https://localhost:$PORT"
$RUNTIME logs -f "$CONTAINER_NAME"