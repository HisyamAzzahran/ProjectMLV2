FROM node:24-slim AS build
WORKDIR /app
ARG SAEWS_API_ORIGIN=http://api:8000
ENV NEXT_TELEMETRY_DISABLED=1 SAEWS_API_ORIGIN=$SAEWS_API_ORIGIN
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/package.json /app/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
