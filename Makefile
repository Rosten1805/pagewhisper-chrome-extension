# =============================================================================
# PageWhisper — Makefile
#
# Convenient commands for development and deployment
# =============================================================================

.PHONY: help install build test dev clean docker-build docker-dev docker-prod

# Default target
help:
	@echo "PageWhisper - Available commands:"
	@echo ""
	@echo "  Development:"
	@echo "    make install       - Install dependencies"
	@echo "    make dev           - Start development server"
	@echo "    make build         - Build for production"
	@echo "    make test          - Run tests"
	@echo "    make test-watch    - Run tests in watch mode"
	@echo "    make lint          - Run linter"
	@echo "    make typecheck     - Run TypeScript type check"
	@echo "    make clean         - Clean build artifacts"
	@echo ""
	@echo "  Docker:"
	@echo "    make docker-build  - Build Docker images"
	@echo "    make docker-dev    - Start development container"
	@echo "    make docker-prod   - Build production image"
	@echo "    make docker-clean  - Remove Docker containers and images"
	@echo ""
	@echo "  Extension:"
	@echo "    make package       - Create extension package for CWS"

# Development
install:
	npm install

dev:
	npm run dev

build:
	npm run build

test:
	npm test

test-watch:
	npm run test:watch

lint:
	npm run lint

typecheck:
	npm run typecheck

clean:
	rm -rf dist
	rm -rf coverage
	rm -rf node_modules/.cache

# Docker
docker-build:
	docker-compose build

docker-dev:
	docker-compose up extension

docker-prod:
	docker-compose --profile production up -d

docker-clean:
	docker-compose down -v --rmi local

# Extension packaging
package: build
	cd dist && zip -r ../pagewhisper-extension.zip .

# Full CI pipeline
ci: lint typecheck test build
	@echo "✅ CI pipeline completed successfully!"
