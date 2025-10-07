FROM oven/bun:1.2.22
WORKDIR /app
COPY . .
RUN bun install
RUN bun run start
