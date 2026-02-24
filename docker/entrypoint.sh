#!/bin/sh
# =============================================================================
# PageWhisper — Docker Entrypoint
#
# Development container entrypoint script
# =============================================================================

set -e

echo "🚀 PageWhisper Development Environment"
echo "======================================"

# Check if node_modules exists, if not install dependencies
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm install
fi

# Run the command passed to the container
echo "▶️  Running: $@"
exec "$@"
