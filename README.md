# dumlog

A simple real-time logging service with optional OpenID Connect (OIDC) authentication.

Send POST requests with JSON payloads to `/api/log` endpoint and view them in real-time via the web interface.

## Features

- Real-time log viewing via WebSocket
- JSON payload support
- Optional OIDC authentication (supports Pocket ID and other providers)
- Docker support

## Quick Start

### Install dependencies

```sh
bun install
```

### Run the server

```sh
bun run dev
```

Open http://localhost:3000 to view logs in real-time.

### Send a log

```sh
curl -X POST http://localhost:3000/api/log \
  -H "Content-Type: application/json" \
  -d '{"message": "Hello, World!", "level": "info"}'
```

## Authentication (Optional)

dumlog supports OpenID Connect (OIDC) authentication, with specific support for [Pocket ID](https://github.com/pocket-id/pocket-id) - a simple passkey-based OIDC provider.

### Enable OIDC Authentication

1. Copy the example environment file:
   ```sh
   cp .env.example .env
   ```

2. Configure your OIDC provider in `.env`:
   ```env
   OIDC_ENABLED=true
   OIDC_ISSUER=https://your-pocket-id-instance.com
   OIDC_CLIENT_ID=your-client-id
   OIDC_CLIENT_SECRET=your-client-secret
   OIDC_REDIRECT_URI=http://localhost:3000/auth/callback
   SESSION_SECRET=$(openssl rand -base64 32)
   ```

3. Run the server:
   ```sh
   bun run dev
   ```

### Setting up Pocket ID

1. Deploy [Pocket ID](https://github.com/pocket-id/pocket-id) or use an existing instance
2. Go to **Settings** → **OIDC Clients** → **Add Client**
3. Configure the client:
   - **Name**: `dumlog`
   - **Callback URLs**: `http://localhost:3000/auth/callback`
4. Copy the **Client ID** and **Client Secret** to your `.env` file

### Route Protection

When OIDC is enabled:

| Route | Auth Required | Description |
|-------|---------------|-------------|
| `GET /` | Yes | Web interface |
| `GET /api/logs` | Yes | Retrieve logs |
| `POST /api/log` | **No** | Accept logs (always open) |
| `POST /api/clear` | Yes | Clear logs |
| `GET /ws` | Yes | WebSocket endpoint |
| `GET /auth/*` | No | Authentication routes |

> **Note**: `POST /api/log` remains open to allow external services to send logs without authentication.

### Auth Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /auth/login` | Initiate OIDC login |
| `GET /auth/callback` | OAuth callback handler |
| `GET /auth/logout` | Clear session and logout |
| `GET /auth/user` | Get current user info (JSON) |

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `OIDC_ENABLED` | Enable OIDC authentication | `false` |
| `OIDC_ISSUER` | OIDC provider URL | - |
| `OIDC_CLIENT_ID` | OAuth client ID | - |
| `OIDC_CLIENT_SECRET` | OAuth client secret | - |
| `OIDC_REDIRECT_URI` | OAuth callback URL | `http://localhost:3000/auth/callback` |
| `SESSION_SECRET` | Session encryption key | - |

## Docker

### Using Docker Compose

1. Copy the example file:
   ```sh
   cp docker-compose.example.yml docker-compose.yml
   ```

2. Edit `docker-compose.yml` with your configuration

3. Run:
   ```sh
   docker-compose up -d
   ```

### Using Docker directly

```sh
docker build -t dumlog .
docker run -p 3000:3000 dumlog
```

With OIDC enabled:

```sh
docker run -p 3000:3000 \
  -e OIDC_ENABLED=true \
  -e OIDC_ISSUER=https://your-pocket-id.com \
  -e OIDC_CLIENT_ID=your-client-id \
  -e OIDC_CLIENT_SECRET=your-client-secret \
  -e SESSION_SECRET=your-secure-secret \
  dumlog
```

## API

### POST /api/log

Send a log entry. Accepts any JSON payload.

```sh
curl -X POST http://localhost:3000/api/log \
  -H "Content-Type: application/json" \
  -d '{"message": "User logged in", "userId": 123, "level": "info"}'
```

Response:
```json
{"result": true}
```

### GET /api/logs

Retrieve all stored logs (requires authentication if OIDC enabled).

```sh
curl http://localhost:3000/api/logs
```

### POST /api/clear

Clear all logs (requires authentication if OIDC enabled).

```sh
curl -X POST http://localhost:3000/api/clear
```

## License

MIT
