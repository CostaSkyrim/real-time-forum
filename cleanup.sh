#!/bin/bash

# Minimal targeted cleanup
CONTAINER_NAME="forum-container"
IMAGE_NAME="forum-app"

echo "Cleaning up forum resources only..."

# Stop and remove ONLY forum-container
if command -v podman &> /dev/null && podman ps -a --format "{{.Names}}" | grep -q "^${CONTAINER_NAME}$"; then
    echo "Removing podman container: $CONTAINER_NAME"
    podman stop "$CONTAINER_NAME" 2>/dev/null || true
    podman rm "$CONTAINER_NAME" 2>/dev/null || true
fi

if command -v docker &> /dev/null && docker ps -a --format "{{.Names}}" | grep -q "^${CONTAINER_NAME}$"; then
    echo "Removing docker container: $CONTAINER_NAME"
    docker stop "$CONTAINER_NAME" 2>/dev/null || true
    docker rm "$CONTAINER_NAME" 2>/dev/null || true
fi

# Remove ONLY forum-app image
if command -v podman &> /dev/null && podman images --format "{{.Repository}}:{{.Tag}}" | grep -q "^${IMAGE_NAME}:latest$"; then
    echo "Removing podman image: $IMAGE_NAME:latest"
    podman rmi "$IMAGE_NAME:latest" 2>/dev/null || true
fi

if command -v docker &> /dev/null && docker images --format "{{.Repository}}:{{.Tag}}" | grep -q "^${IMAGE_NAME}:latest$"; then
    echo "Removing docker image: $IMAGE_NAME:latest"
    docker rmi "$IMAGE_NAME:latest" 2>/dev/null || true
fi

echo "Cleanup complete"