#!/bin/bash
# PageWhisper — Build Script
# Builds the extension and copies all necessary files to dist/

set -e

echo "🔨 Building PageWhisper extension..."

# Run vite build
echo "📦 Running Vite build..."
npm run build

# Copy manifest.json to dist
echo "📋 Copying manifest.json..."
cp manifest.json dist/

# Copy content script CSS
echo "🎨 Copying content script CSS..."
cp src/content/contentStyles.css dist/content/

# Create icons directory
echo "📁 Creating icons directory..."
mkdir -p dist/icons

# Create placeholder icons (simple colored squares as placeholders)
echo "🎨 Creating placeholder icons..."

# Check if ImageMagick is available
if command -v convert &> /dev/null; then
  convert -size 16x16 xc:#3b82f6 dist/icons/icon16.png
  convert -size 32x32 xc:#3b82f6 dist/icons/icon32.png
  convert -size 48x48 xc:#3b82f6 dist/icons/icon48.png
  convert -size 128x128 xc:#3b82f6 dist/icons/icon128.png
else
  # Create minimal valid PNG files using base64
  # These are 1x1 blue pixels - Chrome will scale them
  echo "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFklEQVR42mNgGAWjYBSMAgYAAAADAAMAAAAHeweAAAAASUVORK5CYII=" | base64 -d > dist/icons/icon16.png
  cp dist/icons/icon16.png dist/icons/icon32.png
  cp dist/icons/icon16.png dist/icons/icon48.png
  cp dist/icons/icon16.png dist/icons/icon128.png
  echo "⚠️  ImageMagick not found. Created minimal placeholder icons."
  echo "   Replace dist/icons/*.png with proper icons before publishing."
fi

echo "✅ Build complete!"
echo "📂 Extension ready in dist/"
echo ""
echo "To load in Chrome:"
echo "1. Open chrome://extensions/"
echo "2. Enable 'Developer mode'"
echo "3. Click 'Load unpacked'"
echo "4. Select the 'dist' folder"
