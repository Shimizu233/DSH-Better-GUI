		import * as React from "react";
		import type { EffectContext } from "../contracts";
		const h = React.createElement;

		export interface RowSettings {
			label: string;
			title: string;
			order: number;
			hint: string;
			action: string;
			missing: string;
			blocked: string;
		}

		export interface SidebarRow {
			key?: string;
			label?: string;
			altLabels?: string[];
			hideSelector?: string;
			clickSelector?: string;
			hideWrapper?: boolean;
			settings?: RowSettings;
		}

		export type RowWithSettings = SidebarRow & {settings: RowSettings};

		export interface SidebarVisibility {
			agentsAnywhere: boolean;
			remote: boolean;
			guizangDesign: boolean;
			forgeReview: boolean;
			toolkitDock: boolean;
		}

		export type SidebarAvailability = Record<keyof SidebarVisibility, boolean>;

		export interface ExternalSidebarRule {
			key: string;
			selector: string;
		}

		export const SIDEBAR_TARGETS_ROUTE = "/dsh-better-gui/sidebar-targets";

		export const DEFAULT_SIDEBAR_VISIBILITY: SidebarVisibility = {
			agentsAnywhere: true,
			remote: true,
			guizangDesign: true,
			forgeReview: true,
			toolkitDock: true,
		};

		export const ALL_SIDEBAR_TARGETS_AVAILABLE: SidebarAvailability = {
			agentsAnywhere: true,
			remote: true,
			guizangDesign: true,
			forgeReview: true,
			toolkitDock: true,
		};

		export const NO_SIDEBAR_TARGETS_AVAILABLE: SidebarAvailability = {
			agentsAnywhere: false,
			remote: false,
			guizangDesign: false,
			forgeReview: false,
			toolkitDock: false,
		};

		// ─────────────────────────────────────────────────────────────────────────
		// dsh-sidebar-row-hider — hide sidebar rows by their accessible label, and
		// leave a one-click door to whatever the row used to open.
		//
		// Why a stylesheet instead of unregistering the row:
		//   Sidebar rows are owned by the plugin that registers them (footer actions
		//   land in the `sidebar.footer.action` list slot, global panels in
		//   `sidebar.panellist`). The slot registry has no public API for one plugin
		//   to remove another plugin's entry — the only disposal handle belongs to
		//   the registrant, and "abdication" is reserved for entries that threw. So
		//   the alternatives were: disable the owning plugin (losing the feature
		//   behind it) or hide the rendered row. This plugin does the second, and
		//   adds a Settings section (`settings.section`) so a hidden row that had no
		//   other entrance stays one click away.
		//
		// Contract this relies on (all of it stable, none of it private):
		//   • Every row is a <button> whose accessible name equals the registered
		//     label — true for both sidebar.footer.action entries and
		//     sidebar.panellist entries in dsh 0.2.x.
		//   • CSS attribute selectors re-evaluate on render, so hiding needs no
		//     MutationObserver and cannot flicker: the rule is in place before the
		//     shell paints its footer.
		//   • display:none keeps the node mounted, so the Settings shortcut can
		//     still forward a click to it. No state is faked: the owning plugin's
		//     own dialog opens, with its own data.
		//
		// Cross-version behaviour:
		//   If a future release changes a label (or a row is a different element),
		//   the row simply comes back and the shortcut reports "没找到那一行"; nothing
		//   errors and nothing else is affected. Fix = edit ROWS below and refresh.
		// ─────────────────────────────────────────────────────────────────────────

		/**
		 * Rows to hide. `settings` adds a Settings-dialog section with a button that
		 * forwards a click to the hidden row (only for rows whose panel would
		 * otherwise be unreachable).
		 */
		export const SIDEBAR_ROWS: SidebarRow[] = [
			{
				key: "agents-anywhere",
				label: "远程控制",
				// English label, in case the UI language changes.
				altLabels: ["Remote Control"],
				// @agents-anywhere/dsh-bridge-next offers a config panel + "打开面板"
				// inside 插件 page, but no Settings section; forward the row's click so
				// the panel is one click from Settings too.
				settings: {
					label: "远程控制",
					title: "Agents Anywhere（远程控制）",
					order: 32,
					hint: "这一行已从侧边栏隐藏（Better GUI）。点下面的按钮会先关掉设置，再打开插件自己的面板（这样面板的关闭键才有用）；插件本身仍然启用。",
					action: "打开远程控制面板",
					missing: "没找到侧边栏那一行——插件可能被禁用或还没加载完，可去「插件」页的「远程控制」里查看。",
					blocked: "设置没关掉，这次就没有打开面板（否则会变成一个关不掉的窗口）。请改用 侧栏「插件」→ 远程控制 →「查看」→「打开面板」。",
				},
			},
			{
				// ds-harness-remote 0.6.x — the 「Remote」 entry in `sidebar.footer.action`.
				// Its own appearance setting only offers `standard` (that footer row) or
				// `compact` (a 26px icon at the end of the account row); there is no
				// "hide", so the row is hidden here — and, like 远程控制, it gets a
				// Settings section that forwards a click to the row's own control.
				key: "remote",
				hideSelector: ".dshRemoteSidebarEntry",
				// `remoteActive && wide` renders a div instead of a button; the selector
				// matches whichever of the two is mounted.
				clickSelector: ".dshRemoteSidebarEntry .dshRemoteModeButton",
				settings: {
					label: "Remote",
					title: "DS Harness Remote（Remote）",
					order: 33,
					hint: "「Remote」（DS Harness Remote）这一行已从侧边栏隐藏（Better GUI）。点下面的按钮会先关掉设置，再打开它自己的面板；插件本身仍然启用。",
					action: "打开 Remote 面板",
					missing: "没找到侧边栏那个入口——插件可能被禁用或还没加载完，可去「插件」页的 DS Harness Remote 里查看。",
					blocked: "设置没关掉，这次就没有打开面板（否则会变成一个关不掉的窗口）。请改用 侧栏「插件」→ DS Harness Remote →「查看」。",
				},
			},
			{
				// dsh-guizang-design — the 「歸藏设计」 global panel row
				// (`sidebar.panellist`, id `guizang-design`, order 6). The package ships
				// no host half and no Config schema, so it has no switch of its own.
				// Hiding the row hides the studio page with it: the page itself only
				// lives behind `main` keyed `guizang-design`, and that key can only be
				// selected from this row. Remove this entry to get it back.
				key: "guizang-design",
				label: "歸藏设计",
				altLabels: ["Guizang Design"],
				hideWrapper: true,
			},
			{
				// @deepseek-ai/dsh-experimental-client-ui-forge — the 「代码评审」 row
				// (`sidebar.panellist`, label key `reviewPage.panel`). Forge exposes
				// many tuning options but none of them hides this row.
				// Same trade-off: the review page is reachable only from the row.
				key: "forge-review",
				label: "代码评审",
				altLabels: ["Code review", "Reviews"],
				hideWrapper: true,
			},
		];

		/**
		 * Extra DOM regions hidden by raw CSS selector — for panels that are not a
		 * button with an accessible-name label, so `ROWS` cannot express them.
		 *
		 * Only hide something here after checking that its plugin offers no config
		 * switch of its own (Config schema / settings section). The goal is always
		 * "hide the surface, keep the feature".
		 */
		export const HIDDEN_SELECTORS = [
			{
				// dsh-plugin-toolkit 0.20.x — the 「插件体检」dock under the conversation
				// input (`conversation.input.dock`, registered unconditionally in its
				// client apply; host apply has no options and the bundle ships no
				// Config schema, so there is nothing to switch off).
				// Its own class names are hand-written `tk-*`, not CSS-module hashes,
				// so this selector survives toolkit upgrades.
				// Hiding the dock leaves the feature intact: the same panel is still a
				// right-pane tab (sidebar.right.pane.tab + the tab type), and the host
				// endpoints (/toolkit/check, /toolkit/report) are untouched.
				selector: "section.tk-dock",
			},
		];

		/** Style element id, so a plugin reload replaces instead of stacking rules. */
		const STYLE_ID = "dsh-better-gui-sidebar";
		const externalRules = new Map<string, ExternalSidebarRule>();
		const externalListeners = new Set<() => void>();

		/** Register an additional selector and return its idempotent disposer. */
		export function registerSidebarRule(rule: ExternalSidebarRule): () => void {
			const key = rule.key.trim();
			const selector = rule.selector.trim();
			if (key === "" || selector === "") throw new Error("Sidebar rules need a non-empty key and selector");
			if (/[{}]/.test(selector)) throw new Error("Sidebar rule selector cannot contain CSS block delimiters");
			if (externalRules.has(key)) throw new Error(`Duplicate sidebar rule: ${key}`);
			externalRules.set(key, { key, selector });
			for (const listener of externalListeners) listener();
			let active = true;
			return () => {
				if (!active) return;
				active = false;
				if (externalRules.delete(key)) {
					for (const listener of externalListeners) listener();
				}
			};
		}

		export function getExternalSidebarRuleCount(): number {
			return externalRules.size;
		}

		export function subscribeExternalRules(listener: () => void): () => void {
			externalListeners.add(listener);
			return () => { externalListeners.delete(listener); };
		}

		/** Best-effort DOM fallback when the Host target endpoint is unavailable. */
		export function detectDomSidebarTargets(): SidebarAvailability {
			if (typeof document === "undefined") return { ...NO_SIDEBAR_TARGETS_AVAILABLE };
			const found: SidebarAvailability = { ...NO_SIDEBAR_TARGETS_AVAILABLE };
			for (const row of SIDEBAR_ROWS) {
				const key = visibilityKey(row);
				if (key === undefined) continue;
				if (typeof row.hideSelector === "string" && row.hideSelector !== "") {
					found[key] = document.querySelector(row.hideSelector) !== null;
				} else {
					found[key] = rowButton(row) !== null;
				}
			}
			found.toolkitDock = HIDDEN_SELECTORS.some(region =>
				typeof region.selector === "string" &&
				region.selector !== "" &&
				document.querySelector(region.selector) !== null,
			);
			return found;
		}

		/** Ask the Host which target plugins are installed; fall back silently to DOM inspection. */
		export async function fetchSidebarTargets(fetchFn?: typeof fetch): Promise<SidebarAvailability> {
			const fn = fetchFn ?? (typeof fetch === "function" ? fetch : undefined);
			if (fn === undefined) return detectDomSidebarTargets();
			try {
				const res = await fn(SIDEBAR_TARGETS_ROUTE, { cache: "no-store" });
				if (!res.ok) return detectDomSidebarTargets();
				const payload = await res.json();
				const targets = payload?.targets;
				if (targets === null || typeof targets !== "object") return detectDomSidebarTargets();
				return {
					agentsAnywhere: targets.agentsAnywhere === true,
					remote: targets.remote === true,
					guizangDesign: targets.guizangDesign === true,
					forgeReview: targets.forgeReview === true,
					toolkitDock: targets.toolkitDock === true,
				};
			} catch {
				return detectDomSidebarTargets();
			}
		}

		/** Quote a value as a CSS attribute-selector string literal. */
		function cssString(value: unknown): string {
			return '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
		}

		/** Every label this row answers to, primary first. */
		function labelsOf(row: SidebarRow): string[] {
			return [row.label].concat(row.altLabels ?? []).filter((label) => typeof label === "string" && label !== "") as string[];
		}

		/** Build the stylesheet text: label rules for rows, raw rules for regions. */
		export function buildSidebarCss(
			rows: SidebarRow[] = SIDEBAR_ROWS,
			regions: {selector: string}[] = HIDDEN_SELECTORS,
		): string {
			const rules: string[] = [];
			const selectors: string[] = [];
			for (const row of rows) {
				// Rows whose control is not a labelled button carry their own wrapped
				// selector; hiding the wrapper is what actually removes the row.
				if (typeof row.hideSelector === "string" && row.hideSelector !== "") {
					rules.push(row.hideSelector + "{display:none!important}");
					continue;
				}
				for (const label of labelsOf(row)) {
					selectors.push("button[aria-label=" + cssString(label) + "]");
					// Global panel rows sit inside a wrapper element that also holds the
					// row's unpin control, so hiding only the button would leave an empty
					// strip behind. Hide that wrapper too — but only a `div` whose DIRECT
					// child is the row button, because in older layouts the button's parent
					// is the whole `nav` panel list.
					if (row.hideWrapper === true) {
						rules.push(
							"div:has(> button[aria-label=" + cssString(label) + "]){display:none!important}",
						);
					}
				}
			}
			if (selectors.length > 0) rules.push(selectors.join(",\n") + "{display:none!important}");
			for (const region of regions) {
				if (typeof region?.selector === "string" && region.selector !== "") {
					rules.push(region.selector + "{display:none!important}");
				}
			}
			for (const rule of externalRules.values()) {
				rules.push(rule.selector + "{display:none!important}");
			}
			return rules.join("\n");
		}

		function visibilityKey(row: SidebarRow): keyof SidebarVisibility | undefined {
			switch (row.key) {
				case "agents-anywhere": return "agentsAnywhere";
				case "remote": return "remote";
				case "guizang-design": return "guizangDesign";
				case "forge-review": return "forgeReview";
				default: return undefined;
			}
		}

		/** Find the hidden row's control (it stays mounted, only display:none). */
		function rowButton(row: SidebarRow): HTMLElement | null {
			if (typeof row.clickSelector === "string" && row.clickSelector !== "") {
				return document.querySelector<HTMLElement>(row.clickSelector);
			}
			for (const label of labelsOf(row)) {
				const found = document.querySelector<HTMLElement>("button[aria-label=" + cssString(label) + "]");
				if (found !== null) return found;
			}
			return null;
		}

		/** Upper bound (frames) on waiting for the Settings dialog to leave the DOM. */
		const DISMISS_FRAMES = 40;

		/**
		 * Dismiss the modal that hosts `element`.
		 *
		 * Why this is not optional: the UI primitives layer modals, and a modal whose
		 * opener sits behind another modal cannot dismiss itself — its ✕, Esc and
		 * backdrop handlers are suppressed as background-layer actions. Opening the
		 * hidden row straight from a Settings section therefore produced a panel that
		 * could be opened but never closed (observed 2026-11-07). Dismissing Settings
		 * first leaves our target as the only layer, so its own dismissal works.
		 *
		 * @param element Element inside the hosting dialog (the button that was clicked).
		 * @returns The dialog element being dismissed, or null when none was found.
		 */
		function dismissHostingDialog(element: HTMLElement | null | undefined): HTMLElement | null {
			const dialog = element?.closest<HTMLElement>('[role="dialog"]') ?? null;
			if (dialog === null) return null;
			const close = dialog.querySelector<HTMLElement>('button[aria-label="关闭"], button[aria-label="Close"]');
			if (close !== null) {
				close.click();
				return dialog;
			}
			document.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true }),
			);
			return dialog;
		}

		/**
		 * One card inside the shared Settings tab: reopens a hidden row's own panel.
		 * @param props Row configuration (`settings.title` / `hint` / `action` / `missing`).
		 */
		function RowCard(props: {row: RowWithSettings}) {
			const [problem, setProblem] = React.useState<string | null>(null);
			const open = (event: React.MouseEvent<HTMLButtonElement>) => {
				const found = rowButton(props.row);
				if (found === null) {
					setProblem(props.row.settings.missing);
					return;
				}
				setProblem(null);
				const dialog = dismissHostingDialog(event?.currentTarget ?? null);
				// Forward the click only once the dialog is gone: clicking while it is
				// still mounted rebuilds the stacked-layer bug. Frames, not a fixed
				// timeout, so a slow close cannot race us either way.
				let frames = 0;
				const forward = () => {
					if (dialog !== null && document.body.contains(dialog)) {
						if (frames >= DISMISS_FRAMES) {
							// Never open a panel that would be unclosable: bail out and ask for
							// a manual close instead.
							setProblem(props.row.settings.blocked);
							return;
						}
						frames += 1;
						window.requestAnimationFrame(forward);
						return;
					}
					found.click();
				};
				window.requestAnimationFrame(forward);
			};
			return h(
				"div",
				{ style: { display: "flex", flexDirection: "column", gap: "8px", maxWidth: "560px" } },
				h("strong", { style: { fontSize: "14px" } }, props.row.settings.title),
				h("p", { style: { margin: 0, color: "var(--dsw-alias-label-secondary)", lineHeight: "22px" } }, props.row.settings.hint),
				h(
					"div",
					null,
					h(
						"button",
						{
							type: "button",
							"aria-label": props.row.settings.action,
							"data-dsh-row-hider": props.row.key ?? props.row.label ?? props.row.settings.label,
							onClick: open,
							style: {
								padding: "6px 14px",
								borderRadius: "var(--dsw-radius-md)",
								border: "1px solid var(--dsw-alias-border-l3)",
								background: "var(--dsw-alias-button-elevated-fill)",
								color: "var(--dsw-alias-label-primary)",
								cursor: "pointer",
							},
						},
						props.row.settings.action,
					),
				),
				problem === null
					? null
					: h("p", { style: { margin: 0, color: "var(--dsw-alias-state-business-primary)" } }, problem),
			);
		}

		/**
		 * All hidden-row cards, separated by a hairline.
		 * @param props `rows` — every configuration carrying a `settings` block.
		 */
		export function RowsSection(props: {rows: RowWithSettings[]}) {
			const children: React.ReactNode[] = [];
			props.rows.forEach((row, index) => {
				const key = row.key ?? row.label ?? String(index);
				if (index > 0) {
					children.push(
						h("div", { key: key + "-sep", style: { borderTop: "1px solid var(--dsw-alias-border-l2)" } }),
					);
				}
				children.push(h(RowCard, { key, row }));
			});
			return h("div", { style: { display: "flex", flexDirection: "column", gap: "18px" } }, children);
		}

		/**
		 * Reopen the original controls for currently hidden rows that are present on the host.
		 */
		export function SidebarShortcuts(props: {
			visibility: SidebarVisibility;
			available?: SidebarAvailability;
		}) {
			const available = props.available ?? ALL_SIDEBAR_TARGETS_AVAILABLE;
			const rows = SIDEBAR_ROWS.filter(row => {
				const key = visibilityKey(row);
				return row.settings !== undefined && key !== undefined && available[key] && props.visibility[key];
			}) as RowWithSettings[];
			if (rows.length === 0) return null;
			return h(RowsSection, { rows });
		}

		/** Mount only the stylesheet; the shared dbg page owns every Settings control. */
		export function mountSidebar(
			visibility: SidebarVisibility = DEFAULT_SIDEBAR_VISIBILITY,
			available: SidebarAvailability = ALL_SIDEBAR_TARGETS_AVAILABLE,
		): () => void {
			if (typeof document === "undefined") return () => {};

			const render = () => {
				const rows = SIDEBAR_ROWS.filter(row => {
					const key = visibilityKey(row);
					return key !== undefined && available[key] && visibility[key];
				});
				const regions = available.toolkitDock && visibility.toolkitDock ? HIDDEN_SELECTORS : [];
				const css = buildSidebarCss(rows, regions);
				let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
				if (css === "") {
					el?.remove();
					return;
				}
				if (el === null) {
					el = document.createElement("style");
					el.id = STYLE_ID;
					el.dataset.plugin = "dsh-better-gui";
					document.head.appendChild(el);
				}
				el.textContent = css;
			};
			render();
			const unsubscribe = subscribeExternalRules(render);
			return () => {
				unsubscribe();
				document.getElementById(STYLE_ID)?.remove();
			};
		}

		export function apply(
			ctx: EffectContext,
			visibility: SidebarVisibility = DEFAULT_SIDEBAR_VISIBILITY,
			available: SidebarAvailability = ALL_SIDEBAR_TARGETS_AVAILABLE,
		): void {
			ctx.effect(() => mountSidebar(visibility, available), "dsh-better-gui: sidebar row visibility");
		}
