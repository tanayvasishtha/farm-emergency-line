# Build the web app, then run the zero-dependency Node server.
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY package.json server.js voice.js listen.js ./
COPY data ./data
COPY eval ./eval
COPY web/src/lib/matcher.js ./web/src/lib/matcher.js
COPY --from=web /web/dist ./web/dist
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
