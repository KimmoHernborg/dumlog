# dumlog

A simple logging service.
Send POST requests with JSON payloads to `/api/log` endpoint.

## Features

- Real-time log viewing with WebSocket support
- Optional OpenID Connect (OIDC) authentication (supports Pocket ID)
- Docker-ready with environment variable configuration

## Authentication

dumlog supports optional OpenID Connect authentication. When enabled, users must authenticate before viewing or creating logs.

### Configuration

Copy `.env.example` to `.env` and configure the following environment variables:

```sh
# Enable OIDC authentication
OIDC_ENABLED=true

# OIDC Provider settings (e.g., Pocket ID)
OIDC_ISSUER=https://your-pocketid-instance.com
OIDC_CLIENT_ID=your-client-id
OIDC_CLIENT_SECRET=your-client-secret
OIDC_REDIRECT_URI=http://localhost:3000/auth/callback

# Session secret (use a random string in production)
SESSION_SECRET=your-random-secret-string
```

### Using with Pocket ID

1. Set up your Pocket ID instance
2. Create a new OAuth2 client in Pocket ID
3. Configure the redirect URI to match your deployment (e.g., `http://localhost:3000/auth/callback`)
4. Copy the client ID and secret to your environment variables
5. Set `OIDC_ISSUER` to your Pocket ID instance URL
6. Set `OIDC_ENABLED=true`

### Running without Authentication

To run without authentication, simply set `OIDC_ENABLED=false` or leave it unset.

## Usage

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

## Docker

You can easily run dumlog with Docker or Docker Compose:

### Docker Run

```sh
docker build -t dumlog .
docker run -p 3000:3000 \
  -e OIDC_ENABLED=true \
  -e OIDC_ISSUER=https://your-pocketid-instance.com \
  -e OIDC_CLIENT_ID=your-client-id \
  -e OIDC_CLIENT_SECRET=your-client-secret \
  -e OIDC_REDIRECT_URI=http://localhost:3000/auth/callback \
  -e SESSION_SECRET=your-random-secret \
  dumlog
```

### Docker Compose

Create a `docker-compose.yml`:

```yaml
version: '3.8'
services:
  dumlog:
    build: .
    ports:
      - "3000:3000"
    environment:
      - OIDC_ENABLED=true
      - OIDC_ISSUER=https://your-pocketid-instance.com
      - OIDC_CLIENT_ID=your-client-id
      - OIDC_CLIENT_SECRET=your-client-secret
      - OIDC_REDIRECT_URI=http://localhost:3000/auth/callback
      - SESSION_SECRET=your-random-secret
```

Then run:

```sh
docker-compose up
```

