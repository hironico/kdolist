

export SHOPIA_SEARXNG_URL=http://localhost:8888
podman run -d -p 8888:8080 -v ./searxng:/etc/searxng searxng/searxng
