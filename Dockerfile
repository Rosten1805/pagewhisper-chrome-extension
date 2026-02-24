# =============================================================================
# PageWhisper — Development Dockerfile
#
# Multi-stage build for Chrome Extension development
# =============================================================================

# Stage 1: Build
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Run tests and build
RUN npm test && npm run build

# Stage 2: Production image (for serving built extension)
FROM nginx:alpine AS production

# Copy built extension
COPY --from=builder /app/dist /usr/share/nginx/html/extension

# Copy nginx config
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]

# Stage 3: Development image
FROM node:20-alpine AS development

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies (including devDependencies)
RUN npm install

# Copy source code
COPY . .

# Expose port for dev server (if needed)
EXPOSE 5173

# Default command for development
CMD ["npm", "run", "dev"]
