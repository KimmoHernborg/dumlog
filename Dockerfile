FROM oven/bun:1.2.22
WORKDIR /app
COPY . .
RUN bun install --production

# Run the app
USER bun
EXPOSE 3000/tcp
ENTRYPOINT [ "bun", "run", "src/index.ts" ]
