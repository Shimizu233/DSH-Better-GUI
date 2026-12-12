// dsh-workspace-open-dir — host side.
//
// The browser client (lib/client.js) intercepts the sidebar workspace hover
// card click and POSTs the workspace directory to
// `/dsh-better-gui/workspace-open`. This host half then:
//   1. Opens the directory through the same host RPC the official
//      "open in app" surface uses (`desktopFiles.open`), so
//      the Windows path encoding, WSL translation, and failure semantics all
//      match the official behavior.
//   2. Raises the resulting Explorer window to the foreground.
//
// Why the raise needs a helper process: the dsh web host is a background
// process, and Windows' foreground lock only lets a process take the
// foreground when it received the most recent input event. The user has just
// clicked in the browser, so the browser owns that right and the host's
// SetForegroundWindow is silently refused (verified: returns False while the
// browser is focused).
//
// The helper is a one-shot PowerShell script doing two things:
//
//  • LOOKUP through the Shell.Application COM model, matching each Explorer
//    window's `LocationURL` (a real file URI, e.g. file:///C:/Users/x/dir).
//    This is locale- and display-option-independent. Two earlier approaches
//    are known-broken on this machine and must not come back:
//      - FindWindow(null, <file URI>): Explorer's window TITLE is
//        "<full path> - 文件资源管理器", never a file URI, so it never matches.
//      - FindWindow(null, <exact title>) with the correct string: user32's
//        FindWindow still returned 0 for the enumerated window (hwnd known
//        good via EnumWindows), so title-based lookup is not dependable here.
//
//  • RAISE with verification, escalating until GetForegroundWindow reports
//    the target (the foreground lock makes any single method unreliable):
//      1. SW_RESTORE + SetForegroundWindow — invisible, works when unlocked.
//      2. ALT keybd_event tap + SetForegroundWindow — a process that injects
//         input becomes eligible to take the foreground; this is the canonical
//         unlock for the "user just clicked elsewhere" case.
//      3. SW_MINIMIZE + SW_RESTORE — measured to succeed even in the locked
//         state where SetForegroundWindow returns False.
//      4. HWND_TOPMOST bounce + SetForegroundWindow — last resort; at minimum
//         guarantees the window is on top of the z-order.
//    Every attempt is verified, and the outcome (ok + mechanism, or failure)
//    is appended to raise.log so a future regression is diagnosable in one
//    look instead of needing a fresh investigation.
//
// Zero runtime dependencies on purpose (mirrors dsh-mode-switch).

import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdirSync, writeFileSync, unlinkSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Context } from "@deepseek-ai/cordis";

interface PluginLogger {
	warn?: (message: string) => void;
	info?: (message: string) => void;
}

interface WebServerRoute {
	kind: "exact";
	path: string;
	handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

interface WebServerService {
	register: (route: WebServerRoute) => unknown;
}

interface SessionControllerService {
	openWorkspacePath: (input: {path: string}, signal: AbortSignal) => unknown;
}

interface DesktopFilesService {
	open: (input: {path: string}, signal: AbortSignal) => unknown;
}

const OPEN_ROUTE = "/dsh-better-gui/workspace-open";
/** How long the helper waits for the folder window to appear. */
const FIND_TIMEOUT_MS = 6000;
/** Upper bound for the whole helper run (find + escalating raise attempts). */
const HELPER_TIMEOUT_MS = 15000;
let ctxLogger: PluginLogger | undefined;

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Temp directory holding the generated helper script and its outcome log. */
function helperDir() {
	return join(tmpdir(), "dsh-workspace-open-dir");
}

/** Append one JSON line to raise.log; never throws. */
function logOutcome(entry: Record<string, unknown>): void {
	try {
		const dir = helperDir();
		mkdirSync(dir, { recursive: true });
		appendFileSync(join(dir, "raise.log"), JSON.stringify(entry) + "\n", "utf8");
	} catch {
		// best-effort
	}
}

/**
 * Build the PowerShell helper for one directory.
 *
 * `dirPath` is embedded as a single-quoted PowerShell literal; `${FIND_TIMEOUT_MS}`
 * is the find deadline. Note the script body uses only `$name` PowerShell
 * variables, so no `${...}` from PowerShell collides with this JS template.
 */
function raiseScript(dirPath: string): string {
	const safe = dirPath.replace(/'/g, "''");
	return `
$ErrorActionPreference = "SilentlyContinue"

Add-Type -Namespace Dsh -Name W -MemberDefinition '
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);
'

# --- target: file URI of the directory, plus a decoded variant for tolerance ---
$targetPath = '${safe}'
try { $targetUri = ([uri]$targetPath).AbsoluteUri } catch { $targetUri = "" }
$targetUriLoose = $targetUri -replace '%20', ' '

function Find-TargetWindow {
	$shell = New-Object -ComObject Shell.Application
	foreach ($w in $shell.Windows()) {
		$lu = $null
		try { $lu = $w.LocationURL } catch { $lu = $null }
		if ([string]::IsNullOrEmpty($lu)) { continue }
		if ($lu -ieq $targetUri -or $lu -ieq $targetUriLoose) {
			try { return [IntPtr][int]$w.HWND } catch { return [IntPtr]::Zero }
		}
	}
	return [IntPtr]::Zero
}

$hwnd = [IntPtr]::Zero
$deadline = (Get-Date).AddMilliseconds(${FIND_TIMEOUT_MS})
while ((Get-Date) -lt $deadline) {
	$hwnd = Find-TargetWindow
	if ($hwnd -ne [IntPtr]::Zero) { break }
	Start-Sleep -Milliseconds 150
}
if ($hwnd -eq [IntPtr]::Zero) { Write-Output "NOTFOUND"; exit 3 }

if ([Dsh.W]::GetForegroundWindow() -eq $hwnd) { Write-Output "ALREADY"; exit 0 }

# Attempt 1: restore + plain SetForegroundWindow (invisible; succeeds when unlocked)
[void][Dsh.W]::ShowWindow($hwnd, 9)
[void][Dsh.W]::SetForegroundWindow($hwnd)
Start-Sleep -Milliseconds 250
if ([Dsh.W]::GetForegroundWindow() -eq $hwnd) { Write-Output "OK restore+sfw"; exit 0 }

# Attempt 2: ALT input injection unlocks the foreground rule, then SetForegroundWindow
[Dsh.W]::keybd_event(0x12, 0, 0, [IntPtr]::Zero)
Start-Sleep -Milliseconds 50
[Dsh.W]::keybd_event(0x12, 0, 2, [IntPtr]::Zero)
Start-Sleep -Milliseconds 80
[void][Dsh.W]::ShowWindow($hwnd, 9)
[void][Dsh.W]::SetForegroundWindow($hwnd)
Start-Sleep -Milliseconds 300
if ([Dsh.W]::GetForegroundWindow() -eq $hwnd) { Write-Output "OK alt+sfw"; exit 0 }

# Attempt 3: minimize + restore (measured to work under the lock; brief flicker)
[void][Dsh.W]::ShowWindow($hwnd, 6)
Start-Sleep -Milliseconds 220
[void][Dsh.W]::ShowWindow($hwnd, 9)
Start-Sleep -Milliseconds 260
if ([Dsh.W]::GetForegroundWindow() -eq $hwnd) { Write-Output "OK minimize+restore"; exit 0 }

# Attempt 4: topmost bounce (z-order at least), then SetForegroundWindow again
[void][Dsh.W]::SetWindowPos($hwnd, [IntPtr](-1), 0, 0, 0, 0, 0x0003)
[void][Dsh.W]::SetForegroundWindow($hwnd)
[void][Dsh.W]::SetWindowPos($hwnd, [IntPtr](-2), 0, 0, 0, 0, 0x0003)
Start-Sleep -Milliseconds 350
if ([Dsh.W]::GetForegroundWindow() -eq $hwnd) { Write-Output "OK topmost+sfw"; exit 0 }

Write-Output "RAISE_FAILED"
exit 4
`.replace(/\n/g, "\r\n");
}

/** Launch the raise helper detached; fire-and-forget, never throws. */
function launchRaise(dirPath: string): void {
	const startedAt = new Date().toISOString();
	let scriptPath: string;
	try {
		const dir = helperDir();
		mkdirSync(dir, { recursive: true });
		const tag = randomBytes(6).toString("hex");
		scriptPath = join(dir, "raise-" + tag + ".ps1");
		writeFileSync(scriptPath, raiseScript(dirPath), "utf8");
	} catch (error) {
		logOutcome({ at: startedAt, dir: dirPath, ok: false, stage: "write-script", error: errorMessage(error) });
		return;
	}
	const pwsh = process.env.PSModulePath !== undefined ? "pwsh" : "powershell.exe";
	execFile(
		pwsh,
		["-NoProfile", "-NoLogo", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
		{ windowsHide: true, timeout: HELPER_TIMEOUT_MS, shell: false },
		(error, stdout, stderr) => {
			try {
				unlinkSync(scriptPath);
			} catch {
				// best-effort
			}
			const out = String(stdout ?? "").trim();
			const err = String(stderr ?? "").trim();
			const code = error === null ? 0 : (typeof error.code === "number" ? error.code : 1);
			logOutcome({
				at: startedAt,
				dir: dirPath,
				// The helper exits 0 only after GetForegroundWindow confirmed the
				// target (ALREADY / OK <mechanism>); every other outcome is a
				// non-zero exit, so the exit status is the verdict.
				ok: error === null,
				mechanism: out === "" ? null : out,
				exitCode: code,
				stderr: err === "" ? null : err.slice(0, 800),
			});
		},
	);
}

/** Loopback-only guard (the browser always comes from 127.0.0.1). */
function isLoopback(req: IncomingMessage): boolean {
	const a = req && req.socket && req.socket.remoteAddress;
	return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

function json(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
	});
	res.end(body);
}

/** Read one JSON body from an http request. */
function readBody(req: IncomingMessage): Promise<string> {
	return new Promise((resolve) => {
		let body = "";
		req.on("data", (c: unknown) => {
			body += String(c);
		});
		req.on("end", () => resolve(body));
		req.on("error", () => resolve(body));
	});
}

export const name = "dsh-workspace-open-dir";
export const inject = ["webServer"];

export function apply(ctx: Context, isEnabled: () => boolean = () => true): void {
	ctxLogger = ctx.logger;
	const webServer = ctx.get("webServer") as WebServerService | undefined;
	if (webServer === void 0 || typeof webServer.register !== "function") {
		ctxLogger?.warn?.("[dsh-workspace-open-dir] webServer unavailable; open route not registered");
		return;
	}
	// Native opening moved from sessionController.openWorkspacePath to
	// desktopFiles.open in dsh 0.2.3-alpha.3. Prefer the current service and
	// retain the old one only as an optional compatibility fallback. Resolution
	// stays per-request so this row never stalls waiting for late services.
	const openWorkspacePath = (dir: string): unknown => {
		const ac = new AbortController();
		const desktopFiles = ctx.get("desktopFiles") as DesktopFilesService | undefined;
		if (desktopFiles !== void 0 && typeof desktopFiles.open === "function") {
			return Promise.resolve(desktopFiles.open({ path: dir }, ac.signal));
		}
		const legacy = ctx.get("sessionController") as SessionControllerService | undefined;
		if (legacy !== void 0 && typeof legacy.openWorkspacePath === "function") {
			return Promise.resolve(legacy.openWorkspacePath({ path: dir }, ac.signal));
		}
		throw new Error("desktop opening service not ready");
	};

	ctx.effect(() => {
		const registration = webServer.register({
			kind: "exact",
			path: OPEN_ROUTE,
			handler: async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
				if (!isEnabled()) {
					return json(res, 404, { ok: false, error: "workspace module disabled" });
				}
			if (!isLoopback(req)) {
				return json(res, 403, { ok: false, error: "loopback required" });
			}
			if (req.method !== "POST") {
				return json(res, 405, { ok: false, error: "method not allowed" });
			}
			const raw = await readBody(req);
			let dir;
			try {
				dir = JSON.parse(raw || "{}").dir;
			} catch {
				dir = void 0;
			}
			if (typeof dir !== "string" || dir.length === 0) {
				return json(res, 400, { ok: false, error: "missing dir" });
			}
			try {
				// Open through the host RPC (same path as the official
				// "open in app" surface), then raise the window it produced.
				await openWorkspacePath(dir);
				// The RPC resolves once explorer.exe is spawned; the folder
				// window appears a beat later. The helper polls for it, so a
				// small lead is enough.
				setTimeout(() => launchRaise(dir), 120);
				return json(res, 200, { ok: true });
			} catch (error) {
				return json(res, 500, {
					ok: false,
					error: errorMessage(error),
				});
			}
			},
		});
		ctxLogger?.info?.("[dsh-better-gui] workspace open route registered at " + OPEN_ROUTE);
		return () => {
			if (typeof registration === "function") registration();
		};
	}, "dsh-better-gui: workspace open route");
}
