# Build from the project root: docker build -f server/Dockerfile -t arrowx-server .
FROM node:24-alpine
WORKDIR /app
COPY src/engine src/engine
COPY src/meta/dates.ts src/meta/dates.ts
COPY server/app.ts server/server.ts server/
RUN echo '{"type":"module"}' > package.json
ENV DB_PATH=/data/arrowx.db PORT=8787
VOLUME /data
EXPOSE 8787
CMD ["node", "server/server.ts"]
