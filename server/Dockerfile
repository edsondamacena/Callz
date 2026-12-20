FROM docker.io/library/golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /opencall-server .

FROM docker.io/library/alpine:3
RUN adduser -D -H -u 10001 opencall && mkdir /data && chown opencall /data
COPY --from=build /opencall-server /usr/local/bin/opencall-server
USER opencall
VOLUME /data
ENV DB_PATH=/data/opencall.db
ENTRYPOINT ["/usr/local/bin/opencall-server"]
