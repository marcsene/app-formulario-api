# Docker instructions

This project contains a `server` (Node/Express) and `client` (Vite + React) and a `docker-compose.yml` to run the full stack with MongoDB.

Quick summary

- server: exposed on host port 4000
- client: served by nginx inside container on host port 5173 (HTTP)
- mongo: internal DB with persistent volume `mongo-data`

Prerequisites

- Docker Desktop installed and running on Windows.
- At least 2GB free RAM for the containers.

Build and run (PowerShell)

1. From repository root, build and start the stack:

```powershell
docker-compose build --parallel; docker-compose up -d
```

2. Check logs:

```powershell
docker-compose logs -f server
```

3. Stop the stack:

```powershell
docker-compose down
```

Environment variables

- The compose file provides a default `MONGO_URI` that points to the `mongo` service and a default `JWT_SECRET` for development. For production, create a `.env` file at the repo root and add any overrides, for example:

```
MONGO_URI=mongodb://root:example@mongo:27017/coevia?authSource=admin
JWT_SECRET=change-this-to-a-strong-secret
```

Notes and tips

- Uploaded files are persisted on the host at `./server/uploads` because the server service mounts that folder as a volume. If you don't want that, remove the volume mapping in `docker-compose.yml`.
- The client is built during image build (`npm run build`) and served by nginx. If you want to develop the client interactively (HMR), run the client locally with `npm run dev` instead of running the container.
- For development with live reload of the server, use a bind mount and nodemon. Example `docker-compose.dev.yml` could mount `./server:/app` and run `npm run dev`.

Production considerations

- Move file storage to S3 (or other object store) and stop binding `server/uploads` to the host.
- Use a secrets manager for `JWT_SECRET` and DB credentials (do not store secrets in plain `.env`).
- Upgrade `multer` to a maintained version and address npm audit warnings.

Troubleshooting

- If the server cannot connect to MongoDB, check logs: `docker-compose logs mongo` and ensure the container finished initializing.
- If ports conflict on host, change the `ports` mapping in `docker-compose.yml`.
