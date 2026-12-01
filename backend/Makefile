.PHONY: generate check build run init-db
PI_RUNTIME := internal/agent/adapter/pi/runtime
RENDER_RUNTIME := internal/creation/adapter/remotion/runtime
RUNTIME_DEPS := $(addsuffix /node_modules/.package-lock.json,$(PI_RUNTIME) $(RENDER_RUNTIME))

generate:
	go generate ./cmd/ai2workspace

$(RUNTIME_DEPS): %/node_modules/.package-lock.json: %/package-lock.json %/package.json
	cd $* && npm ci --ignore-scripts --no-audit

check: generate $(RUNTIME_DEPS)
	cd $(PI_RUNTIME) && npm run check
	test -z "$$(gofmt -l cmd internal tests)"
	go vet ./...
	go test -race ./...

build: generate
	go build ./...

run: generate $(RUNTIME_DEPS)
	go run ./cmd/ai2workspace

init-db:
	test -n "$$DATABASE_URL"
	psql "$$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=schema.sql
