.PHONY: setup xcode project web-dev web-build backend-dev server-dev server-deploy build run clean

MACOS_DIR := apps/macos
DERIVED_DATA := $(MACOS_DIR)/build/DerivedData
APP := $(DERIVED_DATA)/Build/Products/Debug/Polly.app

## First-time setup: Python deps, web deps, Xcode project
setup:
	cd backend && uv sync
	cd web && pnpm install
	cd server && pnpm install
	$(MAKE) project

## Generate the Xcode project from apps/macos/project.yml
project:
	cd $(MACOS_DIR) && xcodegen generate

## Generate and open the Xcode project
xcode: project
	open $(MACOS_DIR)/Polly.xcodeproj

## Vite dev server for the web surfaces (office, overlay, canvas)
web-dev:
	cd web && pnpm dev

## Production build of the web surfaces (bundled into the app)
web-build:
	cd web && pnpm build

## Run the backend standalone on a fixed port (the app normally spawns it)
backend-dev:
	cd backend && POLLY_PORT=8765 POLLY_TOKEN=dev POLLY_PRACTICE_HARNESS=1 uv run polly-backend

## Multiplayer Worker locally on :8787 (serves the built office from web/dist too)
server-dev:
	cd server && pnpm wrangler dev --port 8787

## Build the web office and deploy the Worker (needs `pnpm wrangler login` once)
server-deploy: web-build
	cd server && pnpm wrangler deploy

## Command-line Debug build of the app
build: web-build project
	xcodebuild -project $(MACOS_DIR)/Polly.xcodeproj -scheme Polly -configuration Debug -destination 'platform=macOS' -derivedDataPath $(DERIVED_DATA) -quiet build

## Build everything and launch the app (quits a running copy first)
run: build
	@pkill -x Polly; while pgrep -x Polly >/dev/null; do sleep 0.2; done
	@# Re-register so Finder/Dock pick up icon changes instead of a cached copy.
	@/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f $(APP)
	open $(APP)

clean:
	rm -rf web/dist $(MACOS_DIR)/build
