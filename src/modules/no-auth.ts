/**
 * dsh-no-auth — 关掉 `dsh web` 的启动令牌闸门，并放宽浏览器来源围栏。
 *
 * 两件事
 * ------
 * 1. 令牌闸门：每轮启动生成的 `?token=…` 不用再带，浏览器直接开就是已认证。
 * 2. 来源围栏：跨站来源（`Sec-Fetch-Site: cross-site` / 不同源 `Origin`）的
 *    页面导航不再被 403 `forbidden`。默认只放行 GET/HEAD 导航，
 *    Host 校验与认证流程原样保留。
 *
 * 背景：令牌闸门
 * --------------
 * `dsh web` 每次启动会生成一个进程级 launch token 并打印成
 * `http://127.0.0.1:3080/?token=...`。用该 URL 访问一次可换取签名 cookie，
 * 之后浏览器靠 cookie 通行；不带 token 且没有 cookie 的请求会收到
 * `401 dsh web authentication required`。官方没有关闭开关。
 *
 * ⚠️ 架构变更（dsh 0.2.3）
 * ------------------------
 * 旧版（≤0.2.2）把准入判定放在 `connection.admit` / `connection.authorizeIndex`
 * 两个方法上，本插件当时直接包装它们。
 *
 * **0.2.3 起鉴权搬进了独立插件 `@deepseek-ai/dsh-host-authentication-token`**：
 *
 *   - 新增子服务 `connection.authentication`（`ConnectionAuthentication`），
 *     它是一个**有序的凭据验证注册表**；
 *   - 每个 provider 提供 `authenticate(request)`，返回一个 PeerScope 表示"认了"，
 *     返回 `undefined` 表示"我不认，交给下一个"；
 *   - `ConnectionAuthentication.authenticate()` 按注册顺序遍历，第一个返回
 *     PeerScope 的 provider 胜出，全都不认才 401/503；
 *   - 官方的 token provider 就在这个表里：cookie 有效 → 返回 owner peer，
 *     否则返回 undefined。
 *
 * 做法（令牌）：往 `connection.authentication` 末尾注册一个 fallback provider。
 * 官方 token provider 先跑：cookie 有效就它赢，行为与原来完全一致；
 * cookie 无效/缺失时轮到本插件 → 返回 `connection.browserPeer`（Connection 自有的
 * owner PeerScope，"已认证浏览器"用的就是同一份），于是请求被放行。
 *
 * 背景：来源围栏（1.2.0 新增）
 * ---------------------------
 * 即使令牌放行了，`@deepseek-ai/dsh-client-connection` 还会在
 * `webserver/authorize` 里先做一次**请求来源检查**：
 *
 *   if (!this.isTrustedRequest(facts)) return { kind: 'deny', status: 403 }
 *
 * 它要求 `Host` 是回环 / 绑定地址 / trustedHosts，且
 * `sec-fetch-site !== 'cross-site'`、带了 `Origin` 就必须与 Host 同源。
 * 不满足时 `dsh-host-webserver` 回 `403 forbidden`（注意：令牌问题回的是
 * `401 unauthorized`，两者可以据此区分）。
 *
 * 于是"由别的站点 / 扩展 / 自动化 API 导航进来的页签"会一直 403，而且**刷新也没用**：
 * 刷新是重放同一条跨站导航条目，标记还在。地址栏重敲才是干净的一条。
 *
 * 做法（来源）：监听**文档化的** `webserver/request` waterfall（
 * `(request, response, next)`，在命名路由和 fallback 分发之前执行），
 * 在它里面把请求头上的两个浏览器标记删掉：
 *
 *   - `sec-fetch-site`、`origin` → 删除
 *   - `host` / `cookie` / 其它头 → 原样不动
 *
 * 删掉之后 `isTrustedRequest` 看到的是一条**没有来源标记**的请求：
 * Host 校验照旧（非回环/非可信 Host 仍然 403），认证流程照旧
 * （cookie 或本插件的 fallback provider），只有"跨站"这一条不再拦。
 *
 * 作用范围由 `relaxSourceFenceScope` 控制：
 *
 *   - `navigation`（默认）：只放宽 GET / HEAD。页面导航和静态资源能开，
 *     跨站的 POST（/api 的全部写操作）仍然被围栏挡住 —— CSRF 面基本不变。
 *   - `all`：所有方法都放宽。只有在"我这台机器上的网页都是我自己写的"
 *     这种前提下才值得用。
 *
 * 只用公开契约：`webserver/request` 是 `webServer` 服务的文档化 waterfall 事件，
 * `connection.authentication.register()` 是文档化方法，`connection.browserPeer`
 * 是只读公开属性。不碰私有字段，不改 dsh 安装目录里的文件，也不改 profile 的
 * package.json。
 *
 * 跨版本
 * ------
 * - 令牌部分：`connection.authentication` 或 `connection.browserPeer` 不存在 →
 *   只打 warning，跳过该部分，绝不阻断启动。
 * - 来源部分：`webServer` / `ctx.on` 缺失 → 只打 warning，跳过该部分。
 * - 两部分互相独立：任一部分失败不影响另一部分，也不影响 dsh 启动。
 * - 注册与监听都挂在 `ctx.effect` 上：插件停用/重载时自动撤回，不留野 provider、
 *   不留野监听。
 *
 * 安全闸
 * ------
 * 默认只在"不接受远程 authority"的部署上生效 ——
 * `connection.allowsRemoteAuthorities === false`，也就是没有配置非回环 trustedHosts
 * 的本机场景。若将来用 `--host` 暴露到局域网并配了 trustedHosts，本插件自动收手，
 * 除非把 `allowRemote` 显式设为 true。
 */

export const name = 'dsh-no-auth'

/**
 * `connection` 是硬依赖；`connection.authentication` 是 0.2.3 的鉴权注册表；
 * `webServer` 是 `webserver/request` 事件的来源服务。
 * 缺任一前置服务，对应那部分功能不激活（fail-closed）。
 */
export const inject = ['connection', 'connection.authentication', 'webServer']

const REGISTERED = Symbol.for('dsh-no-auth.provider-registered')
const FENCE_RELAXED = Symbol.for('dsh-no-auth.fence-relaxed')

/** 默认只看放宽的"安全方法"：没有请求体的导航与读取。 */
const SAFE_METHODS = ['GET', 'HEAD']

/** 需要剥掉的浏览器来源标记（小写，node:http 的 headers 键本来就是小写）。 */
const SOURCE_MARKERS = ['sec-fetch-site', 'origin']

export interface NoAuthOptions {
  enabled: boolean
  allowRemote: boolean
  relaxSourceFence: boolean
  relaxSourceFenceScope: 'navigation' | 'all'
}

/** 读配置：所有开关都缺省为安全值。 */
export function readOptions(config: any): NoAuthOptions {
  const source = config ?? {}
  const scope = source.relaxSourceFenceScope === undefined
    ? 'navigation'
    : String(source.relaxSourceFenceScope).toLowerCase()
  return {
    enabled: source.enabled === undefined ? true : Boolean(source.enabled),
    allowRemote: source.allowRemote === true,
    relaxSourceFence: source.relaxSourceFence === undefined ? true : Boolean(source.relaxSourceFence),
    relaxSourceFenceScope: scope === 'all' ? 'all' : 'navigation',
  }
}

/** 判定某个请求是否在放宽范围内。 */
function shouldRelax(request: any, options: NoAuthOptions): boolean {
  if (options.relaxSourceFence !== true) return false
  if (options.relaxSourceFenceScope === 'all') return true
  const method = typeof request?.method === 'string' ? request.method.toUpperCase() : ''
  return SAFE_METHODS.includes(method)
}

/**
 * 剥掉来源标记，返回实际删掉的条数。
 * 兼容两种形态：node:http 的普通对象 headers、以及 WHATWG `Headers` 实例。
 * @param headers
 */
function dropSourceMarkers(headers: any): number {
  if (headers === null || typeof headers !== 'object') return 0

  if (typeof headers.get === 'function' && typeof headers.delete === 'function') {
    let removed = 0
    for (const marker of SOURCE_MARKERS) {
      const value = headers.get(marker)
      if (value !== null && value !== undefined) {
        headers.delete(marker)
        removed += 1
      }
    }
    return removed
  }

  let removed = 0
  for (const key of Object.keys(headers)) {
    if (SOURCE_MARKERS.includes(key.toLowerCase())) {
      delete headers[key]
      removed += 1
    }
  }
  return removed
}

/**
 * 安装"放宽来源围栏"的 request 中间件。
 * @param ctx - Host 插件上下文。
 * @param options - 已归一化的配置。
 * @param logger - 上下文 logger（可能不存在）。
 */
function installFenceRelaxation(ctx: any, options: NoAuthOptions, logger: any, isEnabled: () => boolean = () => true) {
  if (typeof ctx.on !== 'function') {
    logger?.warn?.('[dsh-no-auth] ctx.on is unavailable; the browser source fence stays in place.')
    return
  }

  const state = { relaxed: 0, announced: false }

  ctx.effect(() => {
    /** @param request - node:http 的 IncomingMessage。 */
    const listener = async (request: any, response: any, next: () => Promise<void>) => {
      try {
        if (isEnabled() && shouldRelax(request, options)) {
          const removed = dropSourceMarkers(request?.headers)
          if (removed > 0) {
            state.relaxed += 1
            if (!state.announced) {
              state.announced = true
              logger?.info?.(
                '[dsh-no-auth] browser source fence relaxed for local navigations ' +
                  `(scope=${options.relaxSourceFenceScope}); first relaxed ${request.method} ${request.url}. ` +
                  'Host checks and credential verification still apply.'
              )
            }
          }
        }
      } catch (error) {
        // 放宽失败不能把请求卡死：记一条日志，让官方围栏照常裁决。
        logger?.warn?.(
          '[dsh-no-auth] source-fence relaxation failed for one request; falling back to the official fence',
          error
        )
      }
      await next()
    }

    const release = ctx.on('webserver/request', listener)

    logger?.info?.(
      '[dsh-no-auth] source-fence relaxation listening on webserver/request ' +
        `(scope=${options.relaxSourceFenceScope}).`
    )

    return () => {
      try {
        if (typeof release === 'function') release()
      } finally {
        logger?.info?.(
          `[dsh-no-auth] source-fence relaxation withdrawn (${state.relaxed} request(s) relaxed).`
        )
      }
    }
  }, 'dsh-no-auth: relax the browser source fence for local navigations')
}

/**
 * 应用补丁。
 * @param ctx - Host 插件上下文。
 * @param config - 行内 `config`，未经 schema 校验，因此这里自行兜底。
 */
export function apply(ctx: any, config: any, isEnabled: () => boolean = () => true) {
  const options = readOptions(config)
  if (!options.enabled) return

  const logger = ctx.logger
  const connection = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection
  if (connection === null || typeof connection !== 'object') {
    logger?.warn?.('[dsh-no-auth] connection service is unavailable; nothing registered.')
    return
  }

  const remote = connection.allowsRemoteAuthorities === true
  const guarded = remote && options.allowRemote !== true

  if (guarded) {
    logger?.warn?.(
      '[dsh-no-auth] this deployment accepts non-loopback authorities (trustedHosts), ' +
        'so both the launch-token gate and the source-fence relaxation stay in place. ' +
        'Set config.allowRemote=true to override.'
    )
    return
  }

  // ---- 第一部分：令牌闸门 ------------------------------------------------

  // The unified dbg entry calls this module directly, so the module's own
  // standalone `inject` metadata is not merged into the parent row. Resolve
  // the sub-service through Cordis' documented optional getter instead of
  // dereferencing a service property that requires a parent inject entry.
  const authentication = typeof ctx.get === 'function'
    ? (ctx.get('connection:authentication') ?? ctx.get('connection.authentication') ?? connection.authentication)
    : connection.authentication
  if (authentication === null || typeof authentication !== 'object'
    || typeof authentication.register !== 'function') {
    logger?.warn?.(
      '[dsh-no-auth] connection.authentication registry is unavailable on this dsh build; ' +
        'the launch-token gate stays in place. Expected dsh >= 0.2.3.'
    )
  } else if (connection.browserPeer === undefined) {
    logger?.warn?.(
      '[dsh-no-auth] connection.browserPeer is unavailable; cannot mint an owner peer, ' +
        'so the launch-token gate stays in place.'
    )
  } else if (authentication[REGISTERED] === true) {
    // 同一进程里重复 apply（热重载）时不要重复注册。
  } else {
    ctx.effect(() => {
      const release = authentication.register({
        authenticate() {
          if (!isEnabled()) return undefined
          // 走到这里说明排在前面所有 provider（含官方 token provider）都没认这个请求。
          // 返回 Connection 自有的 owner PeerScope，等价于"已认证浏览器"。
          const peer = connection.browserPeer
          if (peer === undefined) return undefined
          if (peer.signal?.aborted === true) return undefined
          return peer
        },
      })

      Object.defineProperty(authentication, REGISTERED, {
        value: true,
        configurable: true,
        enumerable: false,
      })

      logger?.info?.(
        '[dsh-no-auth] launch-token gate disabled for this profile ' +
          '(registered a fallback provider on connection.authentication).'
      )

      return () => {
        try {
          release()
        } finally {
          delete authentication[REGISTERED]
          logger?.info?.('[dsh-no-auth] authentication provider withdrawn.')
        }
      }
    }, 'dsh-no-auth: bypass the web launch-token gate')
  }

  // ---- 第二部分：来源围栏 ------------------------------------------------

  if (options.relaxSourceFence !== true) {
    logger?.info?.('[dsh-no-auth] source-fence relaxation disabled by config.')
    return
  }
  if (ctx[FENCE_RELAXED] === true) return
  try {
    installFenceRelaxation(ctx, options, logger, isEnabled)
    Object.defineProperty(ctx, FENCE_RELAXED, {
      value: true,
      configurable: true,
      enumerable: false,
    })
  } catch (error) {
    logger?.warn?.('[dsh-no-auth] could not install the source-fence relaxation', error)
  }
}
