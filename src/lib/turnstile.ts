import { PublicRouteError } from "@/lib/public-route-error"

export async function verifyTurnstileToken(token: string, remoteip?: string | null, secretKey?: string | null) {
  const resolvedSecretKey = secretKey?.trim()

  if (!resolvedSecretKey) {
    throw new Error("未配置 Turnstile 服务端密钥")
  }

  const body = new URLSearchParams()
  body.set("secret", resolvedSecretKey)
  body.set("response", token)
  if (remoteip) {
    body.set("remoteip", remoteip)
  }

  let response: Response
  try {
    response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      cache: "no-store",
    })
  } catch {
    throw new PublicRouteError("验证码服务暂时不可用，请稍后重试", 503)
  }

  if (!response.ok) {
    throw new PublicRouteError("验证码服务暂时不可用，请稍后重试", 503)
  }

  const result = await response.json() as {
    success?: boolean
    "error-codes"?: string[]
  }

  if (!result.success) {
    throw new PublicRouteError("验证码已失效，请重新完成验证", 422)
  }

  return true
}
