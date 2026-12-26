.PHONY: frontend check test web package fmt hooks presets presets-update
frontend: presets
	@./scripts/nsh dev $(ARGS)

# A standalone checkout can set HEYA to a release binary.
HEYA ?= cargo run --quiet --locked --manifest-path ../backend/Cargo.toml -p heya --
OPENAPI_TS := deno run --no-config --no-lock --allow-read --allow-env --allow-sys npm:openapi-typescript@7.13.0 --default-non-nullable false
.PHONY: api api-check
api api-check:
	@set -eu; tmp=$$(mktemp -d); trap 'rm -f "$$tmp/schema" "$$tmp/types"; rmdir "$$tmp"' EXIT; \
		$(HEYA) openapi > "$$tmp/schema"; \
		$(OPENAPI_TS) < "$$tmp/schema" > "$$tmp/types"; \
		if [ "$@" = api ]; then cp "$$tmp/types" api/openapi.d.ts; \
		else diff -u api/openapi.d.ts "$$tmp/types"; fi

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

hooks:
	@./scripts/setup-hooks

fmt:
	@git ls-files -z --cached --others --exclude-standard -- '*.rs' | xargs -0 -r rustfmt --edition 2024
	@git ls-files -z --cached --others --exclude-standard -- '*.ts' '*.tsx' ':(exclude)api/openapi.d.ts' ':(exclude)ext/heya-presets/presets.ts' ':(exclude)api/vendor/**' | \
		xargs -0 -r deno fmt --no-config --no-editorconfig --line-width=100
