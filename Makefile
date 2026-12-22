.PHONY: run check test lint test-extension build-extension build-docker help

help:
	@echo "OccAIsion Development Targets:"
	@echo "  make run              - Bootstrap .env if missing and start local OccAIsion server"
	@echo "  make check            - Run all checks (lint + automated tests)"
	@echo "  make test             - Run automated pytest suite via scripts/test.sh"
	@echo "  make lint             - Run ruff linter and JS syntax checks via scripts/lint.sh"
	@echo "  make test-extension   - Run extension tests and build dist/occaision.zip"
	@echo "  make build-extension  - Build Firefox WebExtension (dist/occaision.zip)"
	@echo "  make build-docker     - Build Docker image (occaision:latest)"

run:
	@bash scripts/start.sh

check: lint test

test:
	@bash scripts/test.sh $(ARGS)

lint:
	@bash scripts/lint.sh

test-extension:
	@bash scripts/test.sh tests/test_phase4_extension.py
	@bash scripts/build_extension.sh

build-extension:
	@bash scripts/build_extension.sh

build-docker:
	@bash scripts/build_docker.sh
