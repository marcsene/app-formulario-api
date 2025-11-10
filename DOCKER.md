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

## Publish images to Docker Hub and run on another PC

Follow these steps to build multi‑service images and push them to your Docker Hub account, then run them elsewhere using `docker-compose.pull.yml`.

1. Choose your Docker Hub repos (replace `<user>` with your account)

- Server image: `<user>/coevia-app-server:latest`
- Client image: `<user>/coevia-app-client:latest`

2. Login and enable buildx (PowerShell)

```powershell
docker login; docker buildx create --use 2>$null; docker buildx ls
```

3. Build and push images (multi-arch optional)

```powershell
# Server
docker buildx build --platform linux/amd64 -t <user>/coevia-app-server:latest -f server/Dockerfile ./server --push

# Client
docker buildx build --platform linux/amd64 -t <user>/coevia-app-client:latest -f client/Dockerfile ./client --push
```

Notes

- The server image excludes `uploads` and `.env` by `.dockerignore`. We also exclude `server/secrets` to avoid bundling credentials.
- If you also want arm64 (Apple Silicon, some cloud VMs), add `--platform linux/amd64,linux/arm64`.

4. Run on another PC (pull and start)

On the target machine:

```powershell
# Clone or copy this repository (for compose files)
# Set the images to pull via environment (optional)
setx SERVER_IMAGE <user>/coevia-app-server:latest
setx CLIENT_IMAGE <user>/coevia-app-client:latest

# Create .env with server config (same folder as compose)
@'
PORT=4000
JWT_SECRET=change-me
MONGO_URI=mongodb://root:example@mongo:27017/coevia?authSource=admin
'@ | Out-File -Encoding utf8 .env

# (Optional) If you use Gemini, add to .env as well
@'
GEMINI_API_KEY=your-google-ai-studio-key
' | Out-File -Encoding utf8 -Append .env
'@ | Out-File -Encoding utf8 .env

# Start using the pull compose
docker compose -f docker-compose.pull.yml up -d
```

This starts:

- `mongo` with persisted volume `mongo-data`
- `server` on host port 4000
- `client` on host port 5173 (served via nginx)

5. Updating

```powershell
docker compose -f docker-compose.pull.yml pull; docker compose -f docker-compose.pull.yml up -d
```

### Run without .env (quick, safe for testing)

If you don't want a `.env` file on the target PC, use the alternative compose `docker-compose.pull.noenv.yml` and pass environment variables from the shell.

```powershell
# Set images (optional; defaults are rodrveloso/coevia-app-*)
$env:SERVER_IMAGE = "<user>/coevia-app-server:latest"
$env:CLIENT_IMAGE = "<user>/coevia-app-client:latest"

# Provide secrets/config from the shell instead of .env
$env:MONGO_URI = "mongodb+srv://<user>:<pass>@<cluster>/?retryWrites=true&w=majority&tls=true"
$env:JWT_SECRET = "change-me-strong"
$env:GEMINI_API_KEY = "your-google-ai-studio-key"

docker compose -f docker-compose.pull.noenv.yml up -d
```

MongoDB Atlas tips

- Whitelist the host's public IP (or temporarily 0.0.0.0/0 for testing only) in Atlas Network Access.
- Use a dedicated DB user with least privileges; avoid the Atlas admin user.
- URL-encode special characters in the password. Example: `p@ss:word` → `p%40ss%3Aword`.
- Prefer SRV connection strings (`mongodb+srv://…`) and TLS.
- Ensure the host can reach Atlas (outbound TCP 27017) and DNS resolution is allowed.

Security checklist

- Use a strong `JWT_SECRET` and rotate if leaked.
- Never bake credentials into images; keep them in `.env` (not committed) or a secrets manager.
- `server/uploads` is a bind mount in both compose files; review if this is needed in production, or switch to object storage (S3/GCS).
