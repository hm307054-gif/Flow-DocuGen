FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim AS worker
WORKDIR /app
# Both services run Node directly. Only the build stage needs npm and its dependencies.
RUN rm -f /usr/local/bin/npm /usr/local/bin/npx \
    && rm -rf /usr/local/lib/node_modules/npm \
    && mkdir -p /run/flow /app/data \
    && chown node:node /run/flow /app/data
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY renderer ./renderer
USER node
CMD ["node","renderer/socket.js"]

FROM worker AS api
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared.js ./
ENV HOST=0.0.0.0 PORT=4120 DATA_DIR=/app/data RENDER_SOCKET=/run/flow/render.sock
EXPOSE 4120
CMD ["node","server/main.js"]
