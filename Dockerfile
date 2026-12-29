# Runs the server over stdio, e.g. for MCP directories that build and inspect
# servers in a container (Glama). Users normally run `npx -y chesshelper-mcp`.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY engine ./engine
COPY data ./data
USER node
ENTRYPOINT ["node", "dist/index.js"]
