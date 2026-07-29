const ADDON_VERSION = "1.0.6"
const ACTIVE_UPLOAD_STATUSES = new Set(["ACTIVE", "MUTED"])

function normalizeString(value) {
  return typeof value === "string" ? value.trim() : ""
}

export function normalizeExtension(value) {
  const normalized = normalizeString(value).toLowerCase()
  const source = normalized.includes("?") ? normalized.slice(0, normalized.indexOf("?")) : normalized
  const lastSegment = source.split("/").at(-1) ?? source
  const dotIndex = lastSegment.lastIndexOf(".")
  return (dotIndex >= 0 ? lastSegment.slice(dotIndex + 1) : lastSegment).replace(/^[.]/, "")
}

export function isMp4Upload(upload) {
  if (!upload || typeof upload !== "object") return false
  const extension = normalizeExtension(upload.fileExt || upload.originalName || upload.fileName)
  const mimeType = normalizeString(upload.mimeType).toLowerCase()
  return extension === "mp4" && (!mimeType || mimeType === "video/mp4" || mimeType === "application/mp4")
}

export function isSafeVideoUrl(value) {
  try {
    const parsed = new URL(normalizeString(value))
    return parsed.protocol === "https:" || parsed.protocol === "http:"
  } catch {
    return false
  }
}

export function buildVideoMarker(url) {
  if (!isSafeVideoUrl(url)) throw new Error("视频地址无效")
  return `MEDIA::video::${url}`
}

export function resolveUploadCapability(actor, settings) {
  const allowedExtensions = Array.isArray(settings?.attachmentAllowedExtensions)
    ? settings.attachmentAllowedExtensions.map(normalizeExtension).filter(Boolean)
    : []
  const active = Boolean(actor && ACTIVE_UPLOAD_STATUSES.has(normalizeString(actor.status).toUpperCase()))
  const isAdmin = actor?.role === "ADMIN"
  const currentLevel = Math.max(0, Number(actor?.level) || 0)
  const vipExpiresAt = actor?.vipExpiresAt ? new Date(actor.vipExpiresAt) : null
  const vipIsActive = Boolean(
    vipExpiresAt
      && !Number.isNaN(vipExpiresAt.getTime())
      && vipExpiresAt.getTime() > Date.now(),
  )
  const currentVipLevel = vipIsActive ? Math.max(1, Number(actor?.vipLevel) || 1) : 0
  const minimumLevel = Math.max(0, Number(settings?.attachmentMinUploadLevel) || 0)
  const minimumVipLevel = Math.max(0, Number(settings?.attachmentMinUploadVipLevel) || 0)
  const uploadEnabled = settings?.attachmentUploadEnabled !== false || isAdmin
  const mp4Enabled = allowedExtensions.includes("mp4")
  const allowed = active
    && uploadEnabled
    && mp4Enabled
    && (isAdmin || (currentLevel >= minimumLevel && currentVipLevel >= minimumVipLevel))

  return {
    allowed,
    active,
    uploadEnabled,
    mp4Enabled,
    minimumLevel,
    minimumVipLevel,
    currentLevel,
    currentVipLevel,
    maxFileSizeMb: Math.max(1, Number(settings?.attachmentMaxFileSizeMb) || 1),
  }
}

function json(status, body) {
  return {
    status,
    headers: { "cache-control": "private, no-store" },
    json: body,
  }
}

function success(data) {
  return json(200, { ok: true, ...data })
}

function failure(status, message, code = "REQUEST_FAILED") {
  return json(status, { ok: false, code, message })
}

export function isSameOriginRequest(request) {
  const origin = normalizeString(request?.headers?.get?.("origin"))
  if (!origin) return true

  let parsedOrigin
  let requestUrl
  try {
    parsedOrigin = new URL(origin)
    requestUrl = new URL(request.url)
  } catch {
    return false
  }
  if (!new Set(["http:", "https:"]).has(parsedOrigin.protocol)) return false

  const allowedHosts = new Set([requestUrl.host])
  for (const name of ["x-forwarded-host", "host"]) {
    const value = normalizeString(request.headers.get(name)).split(",")[0]?.trim()
    if (value) allowedHosts.add(value)
  }
  return allowedHosts.has(parsedOrigin.host)
}

function assertSameOrigin(request) {
  if (!isSameOriginRequest(request)) {
    const error = new Error("请求来源无效")
    error.status = 403
    throw error
  }
}

async function requireUploadUser(context) {
  const actor = await context.getCurrentUser()
  if (!actor || !ACTIVE_UPLOAD_STATUSES.has(normalizeString(actor.status).toUpperCase())) {
    const error = new Error("请先登录后再上传视频")
    error.status = 401
    throw error
  }
  return actor
}

export async function findOwnedVideoUpload(context, actor, uploadId) {
  const normalizedId = normalizeString(uploadId)
  if (!normalizedId || normalizedId.length > 120) return null

  const upload = await context.database.prisma.upload.findFirst({
    where: {
      id: normalizedId,
      userId: actor.id,
      bucketType: "attachments",
    },
    select: {
      id: true,
      userId: true,
      bucketType: true,
      originalName: true,
      fileName: true,
      fileExt: true,
      mimeType: true,
      fileSize: true,
      urlPath: true,
    },
  })

  if (!upload || !isMp4Upload(upload) || !isSafeVideoUrl(upload.urlPath)) return null
  return upload
}

async function handleConfig(context) {
  try {
    const actor = await context.getCurrentUser()
    const settings = await context.getSiteSettings()
    return success({
      version: ADDON_VERSION,
      capability: resolveUploadCapability(actor, settings),
    })
  } catch (error) {
    return failure(Number(error?.status) || 400, error instanceof Error ? error.message : "读取视频上传设置失败")
  }
}

async function handleResolve(context) {
  try {
    if (context.method !== "POST") return failure(405, "不支持的请求方法", "METHOD_NOT_ALLOWED")
    assertSameOrigin(context.request)
    const actor = await requireUploadUser(context)
    const settings = await context.getSiteSettings()
    const capability = resolveUploadCapability(actor, settings)
    if (!capability.allowed) return failure(403, "当前账号暂不具备上传视频的权限", "UPLOAD_NOT_ALLOWED")

    const body = await context.request.json().catch(() => ({}))
    const upload = await findOwnedVideoUpload(context, actor, body?.uploadId)
    if (!upload) return failure(404, "视频上传记录不存在或不属于当前账号", "UPLOAD_NOT_FOUND")

    return success({
      upload: {
        id: upload.id,
        originalName: upload.originalName,
        fileSize: upload.fileSize,
        mimeType: upload.mimeType,
        videoUrl: upload.urlPath,
        marker: buildVideoMarker(upload.urlPath),
      },
    })
  } catch (error) {
    return failure(Number(error?.status) || 400, error instanceof Error ? error.message : "解析视频地址失败")
  }
}

export default {
  async setup(api) {
    api.registerPublicApi({
      key: "config",
      path: "config",
      methods: ["GET"],
      handle: handleConfig,
    })

    api.registerPublicApi({
      key: "resolve",
      path: "resolve",
      methods: ["POST"],
      handle: handleResolve,
    })

    api.registerProvider({
      kind: "editor",
      code: "oss-video-toolbar",
      label: "OSS 视频上传",
      order: 80,
      data: {
        runtime: {
          async getToolbarItems({ context }) {
            const settings = await context.getSiteSettings()
            const allowedExtensions = Array.isArray(settings?.attachmentAllowedExtensions)
              ? settings.attachmentAllowedExtensions.map(normalizeExtension).filter(Boolean)
              : []
            if (!allowedExtensions.includes("mp4")) return []
            return [{
              key: "upload-oss-video",
              clientModule: `video-toolbar.js?v=${ADDON_VERSION}`,
              contexts: ["post", "comment"],
              order: 88,
              label: "视频",
              title: "上传 MP4 视频",
            }]
          },
        },
      },
    })
  },
}
