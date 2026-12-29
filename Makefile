.PHONY: help frontend frontend-once frontend-check cleanup check test web package fmt fmt-check hooks presets presets-update wake api api-check

help:
	@echo "make frontend        Run the Native Shell client with hot reload"
	@echo "make frontend-once   Build the client once without a watcher"
	@echo "make frontend-check  Check formatting, types, texts and run tests"
	@echo "make cleanup         Prune stale client build caches (from the Heya workspace)"
	@echo "make check           Check types and Rust extension"
	@echo "make test            Run headless client tests (ARGS=... to pick files)"
	@echo "make fmt             Format Rust and TypeScript files"
	@echo "make wake            Touch source files so a running nsh dev takes saved edits"

frontend: presets
	@if [ -z "$${HEYA_CLEANUP_MANAGED:-}" ] && [ -f ../dev/watch.rs ]; then \
		$(MAKE) -s --no-print-directory -C .. target/heya-watch; \
		exec ../target/heya-watch --workspace "$(CURDIR)/.." --auto-cleanup frontend -- $(ARGS); \
	else \
		exec ./scripts/nsh dev $(ARGS); \
	fi

frontend-once: presets
	@if [ -z "$${HEYA_CLEANUP_MANAGED:-}" ] && [ -f ../dev/watch.rs ]; then \
		$(MAKE) -s --no-print-directory -C .. target/heya-watch; \
		exec ../target/heya-watch --workspace "$(CURDIR)/.." --auto-cleanup --once frontend -- $(ARGS); \
	else \
		exec ./scripts/nsh build $(ARGS); \
	fi

# A standalone checkout can set HEYA to a release binary.
HEYA ?= cargo run --quiet --locked --manifest-path ../backend/Cargo.toml -p heya --
OPENAPI_TS := deno run --no-config --no-lock --allow-read --allow-env --allow-sys npm:openapi-typescript@7.13.0 --default-non-nullable false
api api-check:
	@set -eu; tmp=$$(mktemp -d); trap 'rm -f "$$tmp/schema" "$$tmp/types"; rmdir "$$tmp"' EXIT; \
		$(HEYA) openapi > "$$tmp/schema"; \
		$(OPENAPI_TS) < "$$tmp/schema" > "$$tmp/types"; \
		if [ "$@" = api ]; then cp "$$tmp/types" api/openapi.d.ts; \
		else diff -u api/openapi.d.ts "$$tmp/types"; fi

# An unstaged deletion still appears in the index.
existing-files = xargs -0 -r sh -c 'for path do if [ -f "$$path" ]; then printf "%s\0" "$$path"; fi; done' sh

fmt-check:
	@git ls-files -z --cached --others --exclude-standard -- '*.rs' | $(existing-files) | xargs -0 -r rustfmt --edition 2024 --check
	@git ls-files -z --cached --others --exclude-standard -- '*.ts' '*.tsx' ':(exclude)api/openapi.d.ts' ':(exclude)ext/heya-presets/presets.ts' ':(exclude)api/vendor/**' | \
		$(existing-files) | xargs -0 -r deno fmt --check --no-config --no-editorconfig --line-width=100

frontend-check: fmt-check
	@./scripts/nsh check
	@./scripts/texts check
	@./scripts/nsh test $(ARGS)

cleanup:
	@if [ -f ../dev/cleanup.rs ]; then \
		$(MAKE) --no-print-directory -C .. cleanup DRY_RUN="$(DRY_RUN)" ARGS="$(or $(ARGS),frontend)"; \
	else \
		echo "Workspace cleanup is only available inside the Heya workspace." >&2; \
	fi

check:
	@./scripts/nsh check
test:
	@./scripts/nsh test $(ARGS)
web:
	@./scripts/nsh run --target web $(ARGS)
package: presets
	@bash scripts/package-macos

presets:
	@python3 ext/heya-presets/update.py fetch
presets-update:
	@python3 ext/heya-presets/update.py update $(ARGS)

wake:
	@./scripts/wake

hooks:
	@./scripts/setup-hooks

fmt:
	@git ls-files -z --cached --others --exclude-standard -- '*.rs' | xargs -0 -r rustfmt --edition 2024
	@git ls-files -z --cached --others --exclude-standard -- '*.ts' '*.tsx' ':(exclude)api/openapi.d.ts' ':(exclude)ext/heya-presets/presets.ts' ':(exclude)api/vendor/**' | \
		xargs -0 -r deno fmt --no-config --no-editorconfig --line-width=100
