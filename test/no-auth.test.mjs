/**
 * dsh-no-auth 1.2.0 来源围栏中间件的单元测试。
 * 不连真服务：喂假的 ctx / request，断言头部按预期被剥/保留。
 *
 *   node test/fence.test.mjs
 */
import assert from 'node:assert/strict'
import { apply } from '../src/modules/no-auth.ts'

function makeCtx(options = {}) {
  const handlers = []
  const registered = []
  const disposers = []
  const ctx = {
    logger: { info: () => {}, warn: () => {} },
    connection: {
      allowsRemoteAuthorities: options.allowsRemoteAuthorities === true,
      authentication: {
        register: (provider) => {
          registered.push(provider)
          return () => {
            const at = registered.indexOf(provider)
            if (at !== -1) registered.splice(at, 1)
          }
        },
      },
      browserPeer: { signal: { aborted: false } },
    },
    on(event, listener) {
      handlers.push({ event, listener })
      return () => {
        const at = handlers.findIndex((row) => row.listener === listener)
        if (at !== -1) handlers.splice(at, 1)
      }
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
  }
  return { ctx, handlers, registered, disposers }
}

function fenceHandler(handlers) {
  const row = handlers.find((entry) => entry.event === 'webserver/request')
  assert.ok(row, 'webserver/request listener should be registered')
  return row.listener
}

async function call(listener, method, headers) {
  const request = { method, url: '/', headers: { ...headers } }
  let nextCalled = false
  await listener(request, {}, async () => {
    nextCalled = true
  })
  assert.equal(nextCalled, true, 'next() must always run')
  return request.headers
}

const MARKERS = { 'sec-fetch-site': 'cross-site', origin: 'http://evil.example' }
const HOST = '127.0.0.1:3080'

// 1. 默认配置：GET 只剥两个来源标记，host / cookie 原样保留
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, {})
  const headers = await call(fenceHandler(handlers), 'GET', { host: HOST, cookie: 'a=b', ...MARKERS })
  assert.deepEqual(headers, { host: HOST, cookie: 'a=b' })
}

// 2. 默认配置：HEAD 同样放宽
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, {})
  const headers = await call(fenceHandler(handlers), 'HEAD', { host: HOST, ...MARKERS })
  assert.deepEqual(headers, { host: HOST })
}

// 3. 默认配置：POST 不动（CSRF 面不变）
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, {})
  const headers = await call(fenceHandler(handlers), 'POST', { host: HOST, ...MARKERS })
  assert.deepEqual(headers, { host: HOST, ...MARKERS })
}

// 4. scope=all：POST 也放宽
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, { relaxSourceFenceScope: 'all' })
  const headers = await call(fenceHandler(handlers), 'POST', { host: HOST, ...MARKERS })
  assert.deepEqual(headers, { host: HOST })
}

// 5. relaxSourceFence=false：不注册监听
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, { relaxSourceFence: false })
  assert.equal(handlers.length, 0)
}

// 6. 远程暴露且未开 allowRemote：整体收手
{
  const { ctx, handlers, registered } = makeCtx({ allowsRemoteAuthorities: true })
  apply(ctx, {})
  assert.equal(handlers.length, 0)
  assert.equal(registered.length, 0)
}

// 7. 远程暴露 + allowRemote=true：两部分都装上
{
  const { ctx, handlers, registered } = makeCtx({ allowsRemoteAuthorities: true })
  apply(ctx, { allowRemote: true })
  assert.equal(handlers.length, 1)
  assert.equal(registered.length, 1)
}

// 8. WHATWG Headers 实例也要能剥
{
  const { ctx, handlers } = makeCtx()
  apply(ctx, {})
  const headers = new Headers({ host: HOST, ...MARKERS })
  await fenceHandler(handlers)({ method: 'GET', url: '/', headers }, {}, async () => {})
  assert.equal(headers.get('sec-fetch-site'), null)
  assert.equal(headers.get('origin'), null)
  assert.equal(headers.get('host'), HOST)
}

// 8b. 统一入口没有继承单包 inject 时，也要通过可选 get 获取子服务
{
  const { ctx, registered } = makeCtx()
  const connection = ctx.connection
  const authentication = connection.authentication
  Object.defineProperty(connection, 'authentication', {
    get() { throw new Error('cannot get property "connection.authentication" without inject') },
  })
  ctx.get = (key) => {
    if (key === 'connection') return connection
    if (key === 'connection.authentication') return authentication
    return undefined
  }
  apply(ctx, {})
  assert.equal(registered.length, 1)
}

// 9. 令牌部分：fallback provider 仍注册且返回 browserPeer
{
  const { ctx, registered } = makeCtx()
  apply(ctx, {})
  assert.equal(registered.length, 1)
  assert.equal(registered[0].authenticate({ headers: {} }), ctx.connection.browserPeer)
}

// 10. enabled=false：什么都不做
{
  const { ctx, handlers, registered } = makeCtx()
  apply(ctx, { enabled: false })
  assert.equal(handlers.length, 0)
  assert.equal(registered.length, 0)
}

// 11. dbg 动态开关：禁用后 provider 与围栏都立即失效，卸载真正撤回
{
  const { ctx, handlers, registered, disposers } = makeCtx()
  let enabled = true
  apply(ctx, {}, () => enabled)
  const listener = fenceHandler(handlers)
  assert.deepEqual(await call(listener, 'GET', { host: HOST, ...MARKERS }), { host: HOST })
  assert.equal(registered[0].authenticate({ headers: {} }), ctx.connection.browserPeer)

  enabled = false
  assert.deepEqual(await call(listener, 'GET', { host: HOST, ...MARKERS }), { host: HOST, ...MARKERS })
  assert.equal(registered[0].authenticate({ headers: {} }), undefined)

  enabled = true
  assert.equal(registered[0].authenticate({ headers: {} }), ctx.connection.browserPeer)
  for (const dispose of disposers.reverse()) dispose()
  assert.equal(handlers.length, 0)
  assert.equal(registered.length, 0)
}

console.log('dsh-no-auth: 11 fence assertions passed')
