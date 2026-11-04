# Parallax headless: feeds, JSON API and MCP server, no app or website by default.
#   docker build -t parallax .
#   docker run -p 8080:8080 parallax
#   docker run -p 8080:8080 -v $PWD/parallax.config.json:/config.json parallax serve --host 0.0.0.0 --config /config.json
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY bin ./bin
COPY lib ./lib
COPY mcp ./mcp
COPY server ./server
COPY src ./src
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health >/dev/null || exit 1
ENTRYPOINT ["node", "bin/parallax.js"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8080", "--data", "/data"]
