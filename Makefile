.PHONY: frontend check test web artwork package
frontend: artwork
	@./scripts/nsh dev $(ARGS)
check: artwork
	@./scripts/nsh check
test: artwork
	@./scripts/nsh test $(ARGS)
web: artwork
	@./scripts/nsh run --target web $(ARGS)
artwork:
	@python3 scripts/fixture-art.py
package:
	@bash scripts/package-macos
