PROJECT_NAME := homeplane-matter
VERSION ?= v0.1.0

PNPM ?= pnpm
DOCKER ?= docker

PLATFORM ?= linux/arm64
PLATFORMS ?= linux/amd64,linux/arm64
# Canonical registry is ghcr.io; xpkg.upbound.io carries a crane-copied
# mirror (CI). Override REGISTRY to build against another one.
REGISTRY ?= ghcr.io/homeplaneio
IMAGE ?= $(REGISTRY)/$(PROJECT_NAME):$(VERSION)

.PHONY: all install build typecheck test image image.push clean

all: build

install:
	$(PNPM) install --frozen-lockfile

build:
	$(PNPM) build

typecheck:
	$(PNPM) typecheck

test:
	$(PNPM) test

# Local single-arch image, loaded into the docker daemon.
image:
	$(DOCKER) buildx build --platform=$(PLATFORM) --load -t $(IMAGE) .

# Multi-arch build + push (CI). The Dockerfile builds the TypeScript itself.
image.push:
	$(DOCKER) buildx build --platform=$(PLATFORMS) --push -t $(IMAGE) .

clean:
	rm -rf dist
