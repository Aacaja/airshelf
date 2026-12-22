FROM alpine:3.20

RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories \
 && apk add --no-cache nodejs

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
