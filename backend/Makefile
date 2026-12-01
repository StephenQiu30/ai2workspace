.PHONY: generate check build run init-db

generate:
	go generate ./cmd/ai2workspace

check: generate
	test -z "$$(gofmt -l cmd internal tests)"
	go vet ./...
	go test -race ./...

build: generate
	go build ./...

run: generate
	go run ./cmd/ai2workspace

init-db:
	test -n "$$DATABASE_URL"
	psql "$$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=schema.sql
