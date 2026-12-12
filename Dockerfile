FROM oven/bun:1

WORKDIR /app

COPY . .

RUN mkdir -p /data

ENV TN_DB_PATH=/data/data.db

EXPOSE 3000

CMD ["bun", "app/server.js"]