# dumlog

A simple logging service.
Send POST requests with JSON payloads to `/api/log` endpoint.

### Example using curl:

```sh
curl -X POST -H "Content-Type: application/json" -d '{"message": "Hello, World!"}' http://localhost:3000/api/log
```

### To install dependencies

```sh
bun install
```

### To run

```sh
bun run dev
```

open http://localhost:3000
