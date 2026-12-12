		import type { EffectContext } from "../contracts";

		// ─────────────────────────────────────────────────────────────────────────
		// dsh-workspace-open-dir — click the sidebar workspace hover card to open
		// the workspace directory in the OS file manager INSTEAD OF copying it,
		// and bring the resulting Explorer window to the foreground.
		//
		// Mechanics (no official file is touched):
		//
		// 1. The official workspace hover card (HoverCard primitive with
		//    copyText = the raw workspace cwd) renders as
		//    <div role="button" aria-label="<copyLabel>: <absolute cwd>">
		//    and clicking it copies that path. The card is a closed component
		//    with no exposed slot, so this plugin intercepts the click at the
		//    DOCUMENT CAPTURE phase (before React's delegated handler runs),
		//    recognizes the card by its aria-label shape — a known copy-label
		//    prefix ("复制"/"Copy") followed by an absolute path — and claims
		//    the gesture.
		//
		// 2. Instead of calling the open RPC directly (which would open the
		//    folder but leave the Explorer window behind the current one,
		//    because the dsh web host is a background process and Windows
		//    foreground-lock blocks its SetForegroundWindow), the client
		//    POSTs the directory to the host endpoint
		//    `/dsh-better-gui/workspace-open`. The host half then opens the
		//    directory through the official `remote.desktopFiles.open`
		//    RPC (same path-encoding / WSL / failure semantics as the
		//    official "open in app" surface) AND launches a short-lived
		//    helper process that finds the new Explorer window by its title
		//    (the file URI of the folder) and raises it with
		//    SetForegroundWindow + a topmost bounce.
		//
		// 3. If the POST fails (host not ready, route gone), the client
		//    falls back to the direct RPC so the directory still opens —
		//    just possibly behind other windows.
		//
		// Safety rails:
		//   • Only cards whose label suffix parses as an absolute path are
		//     claimed; session-title cards and job-label cards never match,
		//     so their copy behavior is untouched (covered by unit tests).
		//   • If the aria-label shape changes (official DOM drift), nothing
		//     is claimed and the official copy behavior stays intact.
		//   • Everything is registered through ctx.effect so a plugin
		//     reload/disable removes the listener and the host mount.
		// ─────────────────────────────────────────────────────────────────────────

		/** Copy-label prefixes the official workspace card may use (locale key "copy"). */
		const COPY_LABEL_PREFIXES = ["复制", "Copy"];

		/** Windows drive letter (C:\…) or UNC (\\…), POSIX absolute (/…), macOS-style home (~). */
		const ABSOLUTE_PATH_RE = /^(?:[a-zA-Z]:[\\/]|\\\\|\/|~\/)/;

		/** Host endpoint that opens + raises (mounted by lib/index.js). */
		const OPEN_ROUTE = "/dsh-better-gui/workspace-open";

		export interface WorkspaceClientContext extends EffectContext {
			remote?: {
				session?: {
					openWorkspacePath: (input: {path: string}) => Promise<unknown> | unknown;
				};
				desktopFiles?: {
					open: (input: {path: string}) => Promise<unknown> | unknown;
				};
			};
			inject?: (names: string[], callback: (context: any) => void) => unknown;
		}

		/**
		 * Parse a hover-card aria-label into the absolute path it carries.
		 * @returns the raw path when the label is `<copyLabel>: <absolute path>`, else null.
		 */
		export function pathFromAriaLabel(label: unknown): string | null {
			if (typeof label !== "string") return null;
			const sep = label.indexOf(": ");
			if (sep <= 0) return null;
			const prefix = label.slice(0, sep);
			if (!COPY_LABEL_PREFIXES.includes(prefix)) return null;
			const rest = label.slice(sep + 2);
			if (rest.length === 0 || rest.indexOf(": ") !== -1) return null;
			if (!ABSOLUTE_PATH_RE.test(rest)) return null;
			return rest;
		}

		/**
		 * Find the enclosing hover-card element for an event target.
		 * The card is the [role="button"] element the official copyable
		 * HoverCard renders; nearest-match from the click target upward.
		 */
		function cardForTarget(target: EventTarget | null): HTMLElement | null {
			const candidate = target as {closest?: (selector: string) => HTMLElement | null} | null;
			if (candidate === null || typeof candidate !== "object" || typeof candidate.closest !== "function") return null;
			return candidate.closest('[role="button"][aria-label]');
		}

		export function mountWorkspace(ctx: WorkspaceClientContext): () => void {
			/** Shared open guard: ignore gestures while a launch is in flight. */
			let opening = false;
			let desktopFiles = ctx.remote?.desktopFiles;
			ctx.inject?.(["remote.desktopFiles"], (scope: any) => {
				const service = scope.remote?.desktopFiles ?? scope["remote.desktopFiles"];
				if (service === undefined) return;
				scope.effect(() => {
					desktopFiles = service;
					return () => { if (desktopFiles === service) desktopFiles = undefined; };
				}, "dsh-better-gui: optional desktop files remote");
			});

			/**
			 * Open the directory via the host endpoint (open + raise).
			 * Falls back to the direct RPC when the endpoint is unavailable
			 * so a directory that should open still opens.
			 */
			function openDirectory(path: string): void {
				if (opening) return;
				opening = true;
				const fallback = () => {
					const modern = desktopFiles;
					const session = ctx.remote?.session;
					const open = modern !== undefined && typeof modern.open === "function"
						? () => modern.open({ path })
						: session !== undefined && typeof session.openWorkspacePath === "function"
							? () => session.openWorkspacePath({ path })
							: undefined;
					if (open === undefined) {
						opening = false;
						console.warn("[dsh-workspace-open-dir] no desktop opening API is available");
						return;
					}
					Promise.resolve().then(open).then(
						(result) => {
							opening = false;
							const outcome = result as {ok?: boolean} | null | undefined;
							if (outcome !== undefined && outcome !== null && outcome.ok === false) {
								console.warn("[dsh-workspace-open-dir] host declined to open:", path);
							}
						},
						(reason) => {
							opening = false;
							console.warn("[dsh-workspace-open-dir] open rejected:", reason);
						}
					);
				};
				fetch(OPEN_ROUTE, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ dir: path }),
				})
					.then((res) => {
						opening = false;
						if (!res.ok) {
							// Endpoint present but refused → direct RPC fallback.
							console.warn("[dsh-workspace-open-dir] host endpoint HTTP " + res.status + "; falling back");
							fallback();
						}
					})
					.catch(() => {
						// Endpoint unreachable (route not mounted / host not up) → direct RPC.
						opening = false;
						console.warn("[dsh-workspace-open-dir] host endpoint unreachable; falling back");
						fallback();
					});
			}

			const onClickCapture = (event: MouseEvent): void => {
				if (event.button !== 0) return;
				const card = cardForTarget(event.target);
				if (card === null) return;
				const path = pathFromAriaLabel(card.getAttribute("aria-label"));
				if (path === null) return;
				// Claim the gesture before the card's own (copy) handler runs.
				event.stopImmediatePropagation();
				event.preventDefault();
				openDirectory(path);
			};

			if (typeof document === "undefined") return () => {};
			document.addEventListener("click", onClickCapture, { capture: true });
			return () => document.removeEventListener("click", onClickCapture, { capture: true });
		}

		export function apply(ctx: WorkspaceClientContext): void {
			ctx.effect(() => mountWorkspace(ctx), "dsh-better-gui: workspace directory clicks");
		}

		export const inject = ["remote", "remote.session"];
