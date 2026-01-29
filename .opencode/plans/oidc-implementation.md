# OpenID Connect Authentication Implementation Plan

## Overview

Implement OpenID Connect (OIDC) authentication for dumlog with specific support for Pocket ID, using `openid-client` as the client library.

## Project Context

- **Framework**: Hono (lightweight web framework)
- **Runtime**: Bun v1.2.22
- **Current State**: No authentication - all routes are open
- **Project Type**: Simple logging service with WebSocket real-time updates

## Dependencies to Install

```bash
bun add openid-client hono-sessions
```

| Package | Version | Purpose |
|---------|---------|---------|
| `openid-client` | `^6.8.1` | OIDC client library with discovery support |
| `hono-sessions` | `^0.8.0` | Session management middleware for Hono |

## Environment Variables

### `.env.example`

```env
# Server Configuration
PORT=3000

# OpenID Connect (OIDC) Configuration
# Set to "true" to enable OIDC authentication
OIDC_ENABLED=false

# OIDC Provider Configuration (required when OIDC_ENABLED=true)
# For Pocket ID, use your Pocket ID instance URL (e.g., https://auth.example.com)
OIDC_ISSUER=https://your-pocketid-instance.com

# Client credentials from your OIDC provider
# In Pocket ID: Settings -> OIDC Clients -> Create new client
OIDC_CLIENT_ID=your-client-id
OIDC_CLIENT_SECRET=your-client-secret

# Redirect URI - must match the callback URL configured in your OIDC provider
OIDC_REDIRECT_URI=http://localhost:3000/auth/callback

# Session secret - MUST be changed to a secure random string in production
# Generate with: openssl rand -base64 32
SESSION_SECRET=generate-a-secure-random-string-here
```

## Authentication Flow

### Authorization Code Flow with PKCE (S256)

```
┌──────────┐     ┌──────────┐     ┌──────────────┐
│  User    │     │  dumlog  │     │  Pocket ID   │
│ Browser  │     │  Server  │     │ (OIDC Provider)│
└────┬─────┘     └────┬─────┘     └──────┬───────┘
     │                │                   │
     │ 1. Access /    │                   │
     ├───────────────►│                   │
     │                │                   │
     │ 2. Redirect to │                   │
     │    /auth/login │                   │
     │◄───────────────┤                   │
     │                │                   │
     │ 3. GET /auth/login                 │
     ├───────────────►│                   │
     │                │ Generate PKCE     │
     │                │ code_verifier +   │
     │                │ code_challenge    │
     │                │ Store in session  │
     │                │                   │
     │ 4. Redirect to authorization_endpoint
     │◄───────────────┤                   │
     │                │                   │
     │ 5. Authenticate with passkey       │
     ├────────────────────────────────────►
     │                │                   │
     │ 6. Redirect to /auth/callback?code=...
     │◄────────────────────────────────────┤
     │                │                   │
     │ 7. GET /auth/callback?code=...     │
     ├───────────────►│                   │
     │                │ 8. Exchange code  │
     │                │    for tokens     │
     │                ├──────────────────►│
     │                │                   │
     │                │ 9. Return tokens  │
     │                │◄──────────────────┤
     │                │                   │
     │                │ 10. Fetch userinfo│
     │                ├──────────────────►│
     │                │                   │
     │                │ 11. Return user   │
     │                │◄──────────────────┤
     │                │                   │
     │                │ Store user in     │
     │                │ session           │
     │                │                   │
     │ 12. Redirect to /                  │
     │◄───────────────┤                   │
     │                │                   │
     │ 13. Authenticated access           │
     ├───────────────►│                   │
     │                │                   │
```

## Route Protection

### Protected Routes (require authentication when OIDC enabled)

| Route | Method | Description |
|-------|--------|-------------|
| `/` | GET | Home page (web interface) |
| `/api/logs` | GET | Retrieve all logs |
| `/api/clear` | POST | Clear all logs |
| `/ws` | GET | WebSocket endpoint for real-time updates |

### Open Routes (no authentication required)

| Route | Method | Description |
|-------|--------|-------------|
| `/api/log` | POST | **Accept logs from external services** |
| `/favicon.png` | GET | Static asset |
| `/auth/login` | GET | Initiate OIDC login flow |
| `/auth/callback` | GET | Handle OIDC callback |
| `/auth/logout` | GET | Clear session and logout |
| `/auth/user` | GET | Get current user info (JSON) |

> **Note**: `POST /api/log` remains open intentionally to allow external services/applications to send logs without requiring authentication.

## Files to Create/Modify

### 1. `package.json` (Modify)

Add dependencies:
```json
{
  "dependencies": {
    "hono": "^4.9.10",
    "hono-sessions": "^0.8.0",
    "openid-client": "^6.8.1"
  }
}
```

### 2. `src/index.ts` (Modify)

Complete implementation with:

- **Type Definitions**: Session data types, Hono environment types
- **Configuration**: Environment variable parsing with defaults
- **OIDC Initialization**: Discovery-based client setup
- **Session Middleware**: Cookie-based session storage with encryption
- **Auth Middleware**: Route protection when OIDC is enabled
- **Auth Routes**:
  - `GET /auth/login` - Generate PKCE, redirect to provider
  - `GET /auth/callback` - Exchange code, fetch userinfo, create session
  - `GET /auth/logout` - Clear session
  - `GET /auth/user` - Return authenticated user info
- **Protected Routes**: Apply auth middleware to sensitive endpoints
- **Open Routes**: Keep `/api/log` accessible without auth

### 3. `.env.example` (Create)

Template for environment configuration with Pocket ID-specific comments.

### 4. `docker-compose.example.yml` (Create)

```yaml
version: '3.8'

services:
  dumlog:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PORT=3000
      
      # OpenID Connect authentication
      - OIDC_ENABLED=true
      
      # Pocket ID Configuration
      # 1. Go to your Pocket ID instance -> Settings -> OIDC Clients
      # 2. Create a new client with:
      #    - Name: dumlog
      #    - Callback URL: http://localhost:3000/auth/callback
      # 3. Copy the Client ID and Client Secret below
      - OIDC_ISSUER=https://your-pocketid-instance.com
      - OIDC_CLIENT_ID=your-client-id
      - OIDC_CLIENT_SECRET=your-client-secret
      - OIDC_REDIRECT_URI=http://localhost:3000/auth/callback
      
      # Session secret (generate with: openssl rand -base64 32)
      - SESSION_SECRET=change-this-to-a-secure-random-string
    restart: unless-stopped
```

## Pocket ID Setup Instructions

### 1. Create OIDC Client in Pocket ID

1. Log in to your Pocket ID admin panel
2. Navigate to **Settings** → **OIDC Clients**
3. Click **Add Client**
4. Configure the client:
   - **Name**: `dumlog` (or your preferred name)
   - **Callback URLs**: `http://localhost:3000/auth/callback` (adjust for production)
5. Save and copy the **Client ID** and **Client Secret**

### 2. Configure dumlog

Set the following environment variables:
```env
OIDC_ENABLED=true
OIDC_ISSUER=https://your-pocket-id-instance.com
OIDC_CLIENT_ID=<copied-client-id>
OIDC_CLIENT_SECRET=<copied-client-secret>
OIDC_REDIRECT_URI=http://localhost:3000/auth/callback
SESSION_SECRET=<generate-secure-random-string>
```

### 3. OIDC Discovery

The `openid-client` library will automatically discover Pocket ID's endpoints via:
```
https://your-pocket-id-instance.com/.well-known/openid-configuration
```

## Security Considerations

1. **PKCE (S256)**: Always use PKCE for authorization code flow to prevent code interception attacks
2. **State Parameter**: Validate state to prevent CSRF attacks
3. **Session Secret**: Use a cryptographically secure random string (min 32 bytes)
4. **HTTPS**: Always use HTTPS in production for both dumlog and Pocket ID
5. **Cookie Security**: Sessions use `httpOnly: true` and `sameSite: "Lax"`

## Testing

### Manual Testing Steps

1. Start dumlog with OIDC disabled:
   ```bash
   OIDC_ENABLED=false bun run dev
   ```
   - Verify all routes work without authentication

2. Start dumlog with OIDC enabled:
   ```bash
   OIDC_ENABLED=true \
   OIDC_ISSUER=https://demo.pocket-id.org \
   OIDC_CLIENT_ID=test \
   OIDC_CLIENT_SECRET=test \
   SESSION_SECRET=test-secret-min-32-chars-long-here \
   bun run dev
   ```
   - Verify protected routes redirect to login
   - Verify `/api/log` POST works without auth
   - Verify login flow completes successfully
   - Verify logout clears session

### Verify External Logging Still Works

```bash
# Should work without authentication
curl -X POST http://localhost:3000/api/log \
  -H "Content-Type: application/json" \
  -d '{"message": "test log", "level": "info"}'
```

## Implementation Checklist

- [ ] Install dependencies (`openid-client`, `hono-sessions`)
- [ ] Update `src/index.ts` with OIDC implementation
- [ ] Create `.env.example` with configuration template
- [ ] Create `docker-compose.example.yml` with deployment example
- [ ] Verify TypeScript compiles without errors
- [ ] Test with OIDC disabled (backward compatibility)
- [ ] Test with OIDC enabled (auth flow works)
- [ ] Verify `POST /api/log` remains open
