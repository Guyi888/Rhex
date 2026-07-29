const STYLE_ID = "miya-oss-video-styles"
const CONFIG_URL = "/api/addons/miya-oss-video/config"
const RESOLVE_URL = "/api/addons/miya-oss-video/resolve"
const UPLOAD_URL = "/api/attachments/upload"

const CSS = `
.mov-toolbar-button{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;padding:8px;border:0;border-radius:8px;background:transparent;color:hsl(var(--muted-foreground));cursor:pointer;touch-action:manipulation;transition:background-color .15s,color .15s}.mov-toolbar-button:hover{background:hsl(var(--accent));color:hsl(var(--accent-foreground))}.mov-toolbar-button:disabled{cursor:not-allowed;opacity:.5}.mov-toolbar-button svg{width:16px;height:16px}.mov-dialog{width:min(92vw,460px)}.mov-body{display:flex;flex-direction:column;gap:16px}.mov-file{display:grid;grid-template-columns:36px minmax(0,1fr);gap:11px;align-items:center;padding:11px;border:1px solid hsl(var(--border));border-radius:7px;background:hsl(var(--muted)/.25)}.mov-file-icon{display:flex;width:36px;height:36px;align-items:center;justify-content:center;border-radius:6px;background:hsl(var(--background));color:hsl(var(--muted-foreground))}.mov-file-icon svg{width:18px;height:18px}.mov-file-copy{min-width:0}.mov-file-name{display:block;overflow:hidden;font-size:12px;font-weight:650;text-overflow:ellipsis;white-space:nowrap}.mov-file-meta{display:block;margin-top:3px;color:hsl(var(--muted-foreground));font-size:10px}.mov-progress{height:6px;overflow:hidden;border-radius:3px;background:hsl(var(--muted))}.mov-progress-bar{height:100%;border-radius:3px;background:hsl(var(--primary));transition:width .18s ease}.mov-progress-copy{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:7px;color:hsl(var(--muted-foreground));font-size:10px}.mov-error{display:flex;align-items:flex-start;gap:8px;border-left:3px solid hsl(var(--destructive));padding:9px 10px;background:hsl(var(--destructive)/.06);color:hsl(var(--destructive));font-size:11px;line-height:1.5}.mov-error svg{width:15px;height:15px;flex:none;margin-top:1px}.mov-help{color:hsl(var(--muted-foreground));font-size:10px;line-height:1.6}.mov-actions{display:flex;justify-content:flex-end;gap:8px}.mov-spin{animation:mov-spin .8s linear infinite}@keyframes mov-spin{to{transform:rotate(360deg)}}
`

function injectStyles() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return
  const style = document.createElement("style")
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0)
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function readJsonResponse(response, fallbackMessage) {
  return response.json().catch(() => null).then((body) => {
    if (!response.ok || body?.ok !== true) {
      throw new Error(body?.message || fallbackMessage)
    }
    return body
  })
}

async function loadCapability() {
  const response = await fetch(CONFIG_URL, {
    method: "GET",
    credentials: "same-origin",
    headers: { accept: "application/json" },
    cache: "no-store",
  })
  const result = await readJsonResponse(response, "读取视频上传设置失败")
  return result.capability || {}
}

function buildCapabilityError(capability) {
  if (!capability.active) return "请先登录后再上传视频"
  if (!capability.uploadEnabled) return "站点暂未开启附件上传"
  if (!capability.mp4Enabled) return "后台附件格式尚未允许 MP4"
  if ((capability.currentLevel || 0) < (capability.minimumLevel || 0)) {
    return `达到 Lv.${capability.minimumLevel} 后可上传视频`
  }
  if ((capability.currentVipLevel || 0) < (capability.minimumVipLevel || 0)) {
    return `达到 VIP${capability.minimumVipLevel} 后可上传视频`
  }
  return "当前账号暂不具备上传视频的权限"
}

function validateFile(file, capability) {
  if (!(file instanceof File) || file.size <= 0) throw new Error("请选择有效的 MP4 视频")
  if (!file.name.toLowerCase().endsWith(".mp4")) throw new Error("目前仅支持 MP4 视频")
  const maxBytes = Math.max(1, Number(capability.maxFileSizeMb) || 1) * 1024 * 1024
  if (file.size > maxBytes) throw new Error(`视频不能超过 ${capability.maxFileSizeMb}MB`)
}

function uploadFile(file, onProgress, signalRef) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    signalRef.current = xhr
    xhr.open("POST", UPLOAD_URL)
    xhr.responseType = "json"
    xhr.withCredentials = true
    xhr.setRequestHeader("Accept", "application/json")
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100))))
      }
    }
    xhr.onerror = () => reject(new Error("网络连接中断，请重试"))
    xhr.onabort = () => {
      const error = new Error("上传已取消")
      error.code = "ABORTED"
      reject(error)
    }
    xhr.onload = () => {
      const result = xhr.response && typeof xhr.response === "object"
        ? xhr.response
        : (() => { try { return JSON.parse(xhr.responseText) } catch { return null } })()
      if (xhr.status < 200 || xhr.status >= 300 || result?.code !== 0) {
        reject(new Error(result?.message || "视频上传失败"))
        return
      }
      const upload = result?.data?.upload
      if (!upload?.id) {
        reject(new Error("视频上传成功，但返回数据不完整"))
        return
      }
      onProgress(100)
      resolve(upload)
    }

    const formData = new FormData()
    formData.append("file", file, file.name)
    xhr.send(formData)
  }).finally(() => {
    signalRef.current = null
  })
}

async function resolveVideo(uploadId) {
  const response = await fetch(RESOLVE_URL, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ uploadId }),
  })
  return readJsonResponse(response, "解析视频地址失败")
}

export function createComponent(sdk) {
  const React = sdk.React
  const h = React.createElement
  const { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } = sdk.ui
  const { AlertCircle, FileText, Loader2, Upload, X } = sdk.icons

  return function OssVideoToolbar(props) {
    const inputRef = React.useRef(null)
    const buttonRef = React.useRef(null)
    const requestRef = React.useRef(null)
    const attemptRef = React.useRef(0)
    const [open, setOpen] = React.useState(false)
    const [file, setFile] = React.useState(null)
    const [status, setStatus] = React.useState("idle")
    const [progress, setProgress] = React.useState(0)
    const [errorMessage, setErrorMessage] = React.useState("")

    React.useEffect(injectStyles, [])
    React.useEffect(() => () => requestRef.current?.abort(), [])
    React.useEffect(() => {
      const button = buttonRef.current
      if (!button || typeof window === "undefined") return undefined

      const frame = window.requestAnimationFrame(() => {
        let toolbar = button.parentElement
        while (toolbar && toolbar !== document.body) {
          const overflowX = window.getComputedStyle(toolbar).overflowX
          if (overflowX === "auto" || overflowX === "scroll") break
          toolbar = toolbar.parentElement
        }

        if (!toolbar || toolbar.scrollWidth <= toolbar.clientWidth + 1) return
        button.scrollIntoView({ block: "nearest", inline: "nearest" })
      })

      return () => window.cancelAnimationFrame(frame)
    }, [])

    const busy = status === "preparing" || status === "uploading" || status === "resolving"

    function resetState() {
      setFile(null)
      setStatus("idle")
      setProgress(0)
      setErrorMessage("")
      if (inputRef.current) inputRef.current.value = ""
    }

    function cancelUpload() {
      attemptRef.current += 1
      requestRef.current?.abort()
      requestRef.current = null
      setOpen(false)
      resetState()
    }

    async function startUpload(selectedFile) {
      const attempt = attemptRef.current + 1
      attemptRef.current = attempt
      setFile(selectedFile)
      setProgress(0)
      setErrorMessage("")
      setStatus("preparing")
      setOpen(true)

      try {
        const capability = await loadCapability()
        if (!capability.allowed) throw new Error(buildCapabilityError(capability))
        validateFile(selectedFile, capability)
        if (attemptRef.current !== attempt) return
        setStatus("uploading")
        const upload = await uploadFile(selectedFile, setProgress, requestRef)
        if (attemptRef.current !== attempt) return
        setStatus("resolving")
        const resolved = await resolveVideo(upload.id)
        if (attemptRef.current !== attempt) return
        if (!resolved?.upload?.marker) throw new Error("视频地址解析结果不完整")

        props.editor.insertTemplate(resolved.upload.marker)
        props.editor.focus()
        sdk.toast.success("视频已插入编辑器", "上传完成")
        setOpen(false)
        resetState()
      } catch (error) {
        if (attemptRef.current !== attempt || error?.code === "ABORTED") return
        setStatus("error")
        setErrorMessage(error instanceof Error ? error.message : "视频上传失败")
      }
    }

    function chooseFile() {
      if (props.disabled || busy) return
      props.editor.preserveSelection()
      inputRef.current?.click()
    }

    function handleFileChange(event) {
      const selectedFile = event.target.files?.[0]
      event.target.value = ""
      if (selectedFile) void startUpload(selectedFile)
    }

    function handleOpenChange(nextOpen) {
      if (nextOpen) {
        setOpen(true)
        return
      }
      cancelUpload()
    }

    const statusText = status === "preparing"
      ? "正在检查视频"
      : status === "uploading"
        ? "正在上传到 OSS"
        : status === "resolving"
          ? "正在插入播放器"
          : "上传未完成"

    return h(React.Fragment, null,
      h("button", {
        type: "button",
        ref: buttonRef,
        className: "mov-toolbar-button",
        title: "上传 MP4 视频",
        "aria-label": "上传 MP4 视频",
        "data-addon-editor-toolbar-allow-focus": "true",
        disabled: props.disabled || busy,
        onClick: chooseFile,
      }, h(Upload, { size: 16 })),
      h("input", {
        ref: inputRef,
        type: "file",
        accept: "video/mp4,.mp4",
        hidden: true,
        disabled: props.disabled || busy,
        onChange: handleFileChange,
      }),
      h(Dialog, { open, onOpenChange: handleOpenChange },
        h(DialogContent, { className: "mov-dialog", "data-addon-editor-toolbar-allow-focus": "true" },
          h(DialogHeader, null,
            h(DialogTitle, null, "上传视频"),
            h(DialogDescription, null, "MP4 将保存到站点已配置的 OSS，并使用原生播放器显示。"),
          ),
          h("div", { className: "mov-body" },
            file ? h("div", { className: "mov-file" },
              h("span", { className: "mov-file-icon" }, h(FileText, null)),
              h("span", { className: "mov-file-copy" },
                h("strong", { className: "mov-file-name" }, file.name),
                h("span", { className: "mov-file-meta" },
                  formatBytes(file.size),
                ),
              ),
            ) : null,
            busy ? h("div", null,
              h("div", { className: "mov-progress" },
                h("div", {
                  className: "mov-progress-bar",
                  style: { width: `${status === "preparing" ? 4 : status === "resolving" ? 100 : progress}%` },
                }),
              ),
              h("div", { className: "mov-progress-copy" },
                h("span", null, statusText),
                h("span", null, status === "uploading" ? `${progress}%` : ""),
              ),
            ) : null,
            status === "error" ? h("div", { className: "mov-error" },
              h(AlertCircle, null),
              h("span", null, errorMessage),
            ) : null,
            h("p", { className: "mov-help" }, "单个视频最长 10 分钟；文件大小、等级和每日上传配额跟随 Rhex 后台设置。"),
            h("div", { className: "mov-actions" },
              h(Button, { type: "button", variant: "outline", onClick: cancelUpload },
                h(X, { size: 15 }), busy ? "取消上传" : "关闭",
              ),
              status === "error" && file ? h(Button, { type: "button", onClick: () => void startUpload(file) },
                h(Upload, { size: 15 }), "重试",
              ) : null,
              busy ? h(Button, { type: "button", disabled: true },
                h(Loader2, { size: 15, className: "mov-spin" }), statusText,
              ) : null,
            ),
          ),
        ),
      ),
    )
  }
}
