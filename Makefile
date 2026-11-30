.PHONY: setup xcode project web-dev web-build backend-dev server-dev server-deploy build run clean

MACOS_DIR := apps/macos
DERIVED_DATA := $(MACOS_DIR)/build/DerivedData
APP := $(DERIVED_DATA)/Build/Products/Debug/Polly.app

## First-time setup: Python deps, web deps, Xcode project
setup:
	cd backend && uv sync
	cd web && pnpm install
	cd server && pnpm install
	cd infra && pnpm install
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

## Multiplayer server locally on :8787, in memory (serves the built office from web/dist too)
server-dev:
	cd server && pnpm dev

## Build the web office and deploy the server to AWS (needs AWS credentials and `cdk bootstrap` once).
## STAGE=test deploys a throwaway stage beside the real one; BUDGET_EMAIL turns on the Budgets alerts;
## RESERVED=0 for an account whose Lambda limit is too low to reserve concurrency (a new one's is 10).
STAGE ?= live
server-deploy: web-build
	cd infra && pnpm cdk deploy -c stage=$(STAGE) $(if $(BUDGET_EMAIL),-c budgetEmail=$(BUDGET_EMAIL)) $(if $(RESERVED),-c reserved=$(RESERVED)) --require-approval never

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
