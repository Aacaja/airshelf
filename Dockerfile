FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
COPY public ./public

ENV AIRSHELF_PORT=3721
ENV AIRSHELF_DIR=/data

VOLUME ["/data"]
EXPOSE 3721

CMD ["node", "bin/airshelf.mjs", "--dir", "/data", "--port", "3721", "--no-mdns"]
