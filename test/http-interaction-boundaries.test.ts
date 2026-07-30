import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"

import { isMalformedEncodedPathname } from "../src/lib/encoded-pathname"
import { PublicRouteError } from "../src/lib/public-route-error"
import { verifyTurnstileToken } from "../src/lib/turnstile"

const root = process.cwd()

async function readSource(relativePath: string) {
  return readFile(path.join(root, relativePath), "utf8")
}

test("malformed encoded pathnames are rejected before routing", () => {
  assert.equal(isMalformedEncodedPathname("/posts/%E6%A3%AE%E5%B7%9E"), false)
  assert.equal(isMalformedEncodedPathname("/posts/%E6%A3%AE%E5%B7%9E%E4"), true)
  assert.equal(isMalformedEncodedPathname("/posts/%ZZ"), true)
})

test("missing custom pages and posts call notFound while generating metadata", async () => {
  const [customPage, postPage] = await Promise.all([
    readSource("src/app/[...customPage]/page.tsx"),
    readSource("src/app/posts/[slug]/page.tsx"),
  ])

  assert.match(customPage, /if \(!page\) \{\s*notFound\(\)/)
  assert.match(postPage, /if \(!post\) \{\s*notFound\(\)/)
})

test("expired Turnstile tokens are public 422 errors", async (context) => {
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    "error-codes": ["timeout-or-duplicate"],
  }), { status: 200 })

  await assert.rejects(
    verifyTurnstileToken("expired", null, "secret"),
    (error) => error instanceof PublicRouteError && error.statusCode === 422,
  )
})

test("Turnstile service failures are public 503 errors", async (context) => {
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => { throw new Error("network unavailable") }

  await assert.rejects(
    verifyTurnstileToken("token", null, "secret"),
    (error) => error instanceof PublicRouteError && error.statusCode === 503,
  )
})

test("interaction toggles use conditional deletes and guarded counters", async () => {
  const source = await readSource("src/db/interaction-queries.ts")

  assert.doesNotMatch(source, /tx\.like\.delete\(/)
  assert.doesNotMatch(source, /tx\.favorite\.delete\(/)
  assert.match(source, /tx\.like\.deleteMany\(/)
  assert.match(source, /tx\.favorite\.deleteMany\(/)
  assert.match(source, /likeCount: \{ gt: 0 \}/)
  assert.match(source, /favoriteCount: \{ gt: 0 \}/)
})
