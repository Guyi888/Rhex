import assert from "node:assert/strict"
import test from "node:test"

import {
  buildVideoMarker,
  findOwnedVideoUpload,
  isMp4Upload,
  isSameOriginRequest,
  isSafeVideoUrl,
  normalizeExtension,
  resolveUploadCapability,
} from "../dist/server.mjs"

test("accepts the public origin forwarded by the reverse proxy", () => {
  const proxied = new Request("http://127.0.0.1:18084/api/addons/miya-oss-video/resolve", {
    headers: {
      host: "malaixiya.my",
      origin: "https://malaixiya.my",
      "x-forwarded-host": "malaixiya.my",
      "x-forwarded-proto": "https",
    },
  })
  assert.equal(isSameOriginRequest(proxied), true)

  const crossSite = new Request("http://127.0.0.1:18084/api/addons/miya-oss-video/resolve", {
    headers: { host: "malaixiya.my", origin: "https://example.com" },
  })
  assert.equal(isSameOriginRequest(crossSite), false)
})

test("registers only native editor and public API capabilities", async () => {
  const registrations = { publicApis: [], providers: [] }
  const addonModule = await import("../dist/server.mjs")
  await addonModule.default.setup({
    registerPublicApi(item) { registrations.publicApis.push(item) },
    registerProvider(item) { registrations.providers.push(item) },
  })

  assert.deepEqual(registrations.publicApis.map((item) => item.path), ["config", "resolve"])
  assert.deepEqual(registrations.publicApis.map((item) => item.methods), [["GET"], ["POST"]])
  assert.equal(registrations.providers.length, 1)
  assert.equal(registrations.providers[0].kind, "editor")
  assert.equal(registrations.providers[0].code, "oss-video-toolbar")

  const toolbarItems = await registrations.providers[0].data.runtime.getToolbarItems({
    context: {
      getCurrentUser: async () => null,
      getSiteSettings: async () => ({ attachmentAllowedExtensions: ["zip", "mp4"] }),
    },
  })
  assert.equal(toolbarItems.length, 1)
  assert.equal(toolbarItems[0].clientModule, "video-toolbar.js?v=1.0.6")
})

test("client delegates file writes to the rate-limited Rhex attachment route", async () => {
  const source = await import("node:fs/promises").then((fs) => fs.readFile(
    new URL("../assets/video-toolbar.js", import.meta.url),
    "utf8",
  ))
  assert.match(source, /\/api\/attachments\/upload/)
  assert.doesNotMatch(source, /\/api\/addons\/miya-oss-video\/upload/)
  assert.match(source, /h\(Upload, \{ size: 16 \}\)/)
  assert.doesNotMatch(source, /VideoUploadIcon/)
  assert.doesNotMatch(source, /<svg/)
})

test("normalizes upload extensions without trusting query strings", () => {
  assert.equal(normalizeExtension("demo.MP4"), "mp4")
  assert.equal(normalizeExtension("https://static.example/a/video.mp4?x=1"), "mp4")
  assert.equal(normalizeExtension("webm"), "webm")
})

test("accepts only MP4 upload records and HTTP media URLs", () => {
  assert.equal(isMp4Upload({ fileExt: "mp4", mimeType: "video/mp4" }), true)
  assert.equal(isMp4Upload({ fileExt: "mp4", mimeType: "text/html" }), false)
  assert.equal(isMp4Upload({ fileExt: "webm", mimeType: "video/webm" }), false)
  assert.equal(isSafeVideoUrl("https://static.example/video.mp4"), true)
  assert.equal(isSafeVideoUrl("javascript:alert(1)"), false)
  assert.equal(buildVideoMarker("https://static.example/video.mp4"), "MEDIA::video::https://static.example/video.mp4")
})

test("uses native Rhex attachment policy for upload capability", () => {
  const settings = {
    attachmentUploadEnabled: true,
    attachmentAllowedExtensions: ["zip", "mp4"],
    attachmentMaxFileSizeMb: 20,
    attachmentMinUploadLevel: 2,
    attachmentMinUploadVipLevel: 0,
  }
  const denied = resolveUploadCapability({ status: "ACTIVE", role: "USER", level: 1 }, settings)
  assert.equal(denied.allowed, false)
  assert.equal(denied.minimumLevel, 2)
  assert.equal(denied.maxFileSizeMb, 20)

  const allowed = resolveUploadCapability({ status: "ACTIVE", role: "USER", level: 2 }, settings)
  assert.equal(allowed.allowed, true)

  const admin = resolveUploadCapability({ status: "ACTIVE", role: "ADMIN", level: 0 }, { ...settings, attachmentUploadEnabled: false })
  assert.equal(admin.allowed, true)

  const vipSettings = { ...settings, attachmentMinUploadVipLevel: 1 }
  const expiredVip = resolveUploadCapability({
    status: "ACTIVE",
    role: "USER",
    level: 2,
    vipLevel: 3,
    vipExpiresAt: "2020-01-01T00:00:00.000Z",
  }, vipSettings)
  assert.equal(expiredVip.allowed, false)
  assert.equal(expiredVip.currentVipLevel, 0)

  const activeVip = resolveUploadCapability({
    status: "ACTIVE",
    role: "USER",
    level: 2,
    vipLevel: 1,
    vipExpiresAt: "2999-01-01T00:00:00.000Z",
  }, vipSettings)
  assert.equal(activeVip.allowed, true)
})

test("resolver query is constrained to current owner and attachment bucket", async () => {
  let capturedWhere
  const expected = {
    id: "upload-1",
    userId: 42,
    bucketType: "attachments",
    originalName: "clip.mp4",
    fileExt: "mp4",
    mimeType: "video/mp4",
    urlPath: "https://static.example/clip.mp4",
  }
  const context = {
    database: {
      prisma: {
        upload: {
          async findFirst(query) {
            capturedWhere = query.where
            return expected
          },
        },
      },
    },
  }

  assert.equal(await findOwnedVideoUpload(context, { id: 42 }, "upload-1"), expected)
  assert.deepEqual(capturedWhere, { id: "upload-1", userId: 42, bucketType: "attachments" })
})

test("resolver rejects non-video and foreign lookup results", async () => {
  const context = {
    database: {
      prisma: {
        upload: {
          async findFirst(query) {
            assert.equal(query.where.userId, 7)
            return {
              id: query.where.id,
              userId: 8,
              bucketType: "attachments",
              originalName: "payload.html",
              fileExt: "html",
              mimeType: "text/html",
              urlPath: "https://static.example/payload.html",
            }
          },
        },
      },
    },
  }
  assert.equal(await findOwnedVideoUpload(context, { id: 7 }, "foreign-upload"), null)
})
