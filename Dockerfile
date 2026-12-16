FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
COPY package.json server.mjs game.mjs cards.mjs ./
COPY public ./public
# The named volume mounted at /data takes this ownership on first use.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
# Checks every second while starting, so Traefik routes to a fresh deploy fast.
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --start-interval=1s CMD wget -qO- http://localhost:3000/healthz || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]
