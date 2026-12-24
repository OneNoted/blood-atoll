import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
export async function inspectBrowser(profile, exercise) {
  const browser = spawn(process.env.CHROMIUM || "chromium", [
    "--headless=new", "--disable-extensions", "--no-first-run", "--disable-background-networking", "--disable-sync",
    "--disable-gpu", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--remote-debugging-pipe",
    "--user-data-dir=" + profile, "about:blank"
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] })
  await once(browser, "spawn")
  let pending = ""
  let id = 0
  let sessionId
  const inflight = new Map()
  const errors = []
  const requests = []
  const complete = once(browser, "exit")
  browser.stdio[4].setEncoding("utf8")
  browser.stdio[4].on("data", chunk => {
    pending += chunk
    const frames = pending.split("\0")
    pending = frames.pop()
    for (const raw of frames) {
      const msg = JSON.parse(raw)
      if (msg.id && inflight.has(msg.id)) {
        const { resolve, reject, timer } = inflight.get(msg.id)
        clearTimeout(timer)
        inflight.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      } else if (msg.method === "Runtime.exceptionThrown") {
        errors.push(msg.params.exceptionDetails.exception?.description)
      } else if (msg.method === "Network.requestWillBeSent") {
        requests.push(msg.params.request.url)
      }
    }
  })

  function call(method, params = {}) {
    const packet = { id: ++id, method, params, sessionId }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(method + " timed out")), 10000)
      inflight.set(packet.id, { resolve, reject, timer })
      browser.stdio[3].write(JSON.stringify(packet) + "\0")
    })
  }

  async function evaluate(expression) {
    const reply = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
    assert.equal(reply.exceptionDetails, undefined, reply.exceptionDetails?.exception?.description)
    return reply.result.value
  }

  async function until(expression) {
    for (let i = 0; i < 200; ++i) {
      if (await evaluate(expression)) return
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error("Never true: " + expression)
  }

  async function open(url, width = 1280, height = 900) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })
    const response = await call("Page.navigate", { url })
    assert.equal(response.errorText, undefined)
    await until("location.href === " + JSON.stringify(url) + " && document.readyState === 'complete'")
  }

  try {
    const target = await call("Target.createTarget", { url: "about:blank" })
    sessionId = (await call("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId
    for (const domain of ["Page", "Network", "Runtime", "DOM"]) await call(domain + ".enable")
    await exercise({ evaluate, open, until, call })
    assert.deepEqual(errors, [])
    const near = ["file:///", "http://127.0.0.1:", "blob:http://127.0.0.1:", "data:"]
    assert.deepEqual(requests.filter(url => !near.some(start => url.startsWith(start))), [])
  } finally {
    for (const pending of inflight.values()) clearTimeout(pending.timer)
    if (browser.exitCode === null) {
      browser.stdio[3].write(JSON.stringify({ id: ++id, method: "Browser.close" }) + "\0")
      const timer = setTimeout(() => browser.kill(), 2000)
      await complete
      clearTimeout(timer)
    }
  }
}
