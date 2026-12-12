'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

const callOverview = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'get_overview',
	expect: {}
});

const callGetServiceConfig = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'get_service_config',
	params: ['section'],
	expect: {}
});

const callSaveService = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'save_service',
	params: [
		'section', 'is_new', 'service_name', 'update_url', 'update_script', 'use_ipv6',
		'lookup_host', 'domain', 'username', 'password',
		'interface', 'ip_source', 'ip_network', 'ip_interface', 'ip_url', 'ip_script',
		'dns_server', 'use_https',
		'check_interval', 'check_unit', 'force_interval', 'force_unit', 'retry_interval', 'retry_unit'
	],
	expect: {}
});

const callDeleteService = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'delete_service',
	params: ['section'],
	expect: {}
});

const callGetLog = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'get_log',
	params: ['section', 'lines', 'mask'],
	expect: {}
});

const callRunNow = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'run_now',
	params: ['section'],
	expect: {}
});

const callToggleService = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'toggle_service',
	params: ['section', 'enabled'],
	expect: {}
});

const callOptimize = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'optimize_config',
	params: ['section'],
	expect: {}
});

const callReloadDdns = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'reload_ddns',
	expect: {}
});

const callListProviders = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'list_providers',
	expect: {}
});

const callListInterfaces = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'list_interfaces',
	expect: { networks: [], devices: [] }
});

const callTestIpSource = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'test_ip_source',
	params: ['ip_source', 'ip_network', 'ip_interface', 'ip_url', 'ip_script', 'use_ipv6'],
	expect: {}
});

const callExportRules = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'export_rules',
	params: ['include_secrets'],
	expect: {}
});

const callImportRules = rpc.declare({
	object: 'luci.ddns_pro',
	method: 'import_rules',
	params: ['data', 'mode'],
	expect: {}
});

const PROVIDER_META = {
	'aliyun.com': {
		label: '阿里云 DNS (AliDNS)',
		userLabel: 'AccessKey ID',
		passLabel: 'AccessKey Secret',
		domainHint: '直接填完整域名（如 home.example.com），保存时自动格式化为 home@example.com'
	},
	'cloudflare.com-v4': {
		label: 'Cloudflare',
		userLabel: '邮箱或 Bearer (API Token 填 Bearer)',
		passLabel: 'API Token / Global Key',
		domainHint: '例如 home.example.com'
	},
	'dnspod.cn': {
		label: '腾讯云 DNSPod',
		userLabel: 'Token ID',
		passLabel: 'Token Key',
		domainHint: '例如 home.example.com'
	},
	'duckdns.org': {
		label: 'DuckDNS',
		userLabel: '用户名 (可留空或填域名)',
		passLabel: 'DuckDNS Token',
		domainHint: '例如 myhome.duckdns.org'
	},
	'oray.com': {
		label: '花生壳 (Oray)',
		userLabel: '花生壳账号',
		passLabel: '花生壳密码',
		domainHint: '例如 myhome.oicp.net'
	},
	'3322.org': {
		label: '公云 3322 (PubYun)',
		userLabel: '3322 用户名',
		passLabel: '3322 密码',
		domainHint: '例如 myhome.f3322.net'
	},
	'dynv6.com': {
		label: 'Dynv6',
		userLabel: '用户名 (可留空)',
		passLabel: 'Dynv6 Token',
		domainHint: '例如 myhome.dynv6.net'
	},
	'namecheap.com': {
		label: 'Namecheap',
		userLabel: '主域名 (如 example.com)',
		passLabel: 'Dynamic DNS Password',
		domainHint: '例如 home.example.com'
	},
	'he.net': {
		label: 'Hurricane Electric (HE.net)',
		userLabel: '域名 (与主机名一致)',
		passLabel: 'DDNS Key',
		domainHint: '例如 home.example.com'
	}
};

const IP_SOURCE_LABELS = {
	network: '网络接口 (Network)',
	web: '公网 URL 查询 (Web)',
	interface: '物理网卡 (Device)',
	script: '自定义脚本 (Script)'
};

const UNIT_LABELS = {
	seconds: '秒',
	minutes: '分钟',
	hours: '小时',
	days: '天'
};

const WEB_URL_PRESETS = [
	{ label: 'ipip.net (国内 IPv4)', url: 'https://myip.ipip.net' },
	{ label: 'ip.sb (IPv4)', url: 'https://api-ipv4.ip.sb/ip' },
	{ label: 'ip.sb (IPv6)', url: 'https://api-ipv6.ip.sb/ip' },
	{ label: '3322 (国内 IPv4)', url: 'http://members.3322.org/dyndns/getip' },
	{ label: '花生壳 (国内 IPv4)', url: 'http://ddns.oray.com/checkip' }
];

function providerLabel(name) {
	return (PROVIDER_META[name] && PROVIDER_META[name].label) || name || '自定义服务商';
}

function ipSourceSummary(s) {
	const src = s.ip_source || 'network';
	if (src === 'network') return '网络接口 · ' + (s.ip_network || s.interface || 'wan');
	if (src === 'interface') return '网卡 · ' + (s.ip_interface || '-');
	if (src === 'web') return 'URL · ' + (s.ip_url || '-');
	if (src === 'script') return '脚本 · ' + (s.ip_script || '-');
	return src;
}

function unitLabel(u) {
	return UNIT_LABELS[u] || u || '';
}

function normalizeDomainForProvider(serviceName, fullDomain) {
	const d = (fullDomain || '').trim();
	if (!d) return '';
	if (serviceName === 'aliyun.com') {
		if (d.indexOf('@') >= 0) return d;
		const parts = d.split('.');
		if (parts.length <= 2) return '@.' + d;
		return parts.slice(0, -2).join('.') + '@' + parts.slice(-2).join('.');
	}
	return d;
}

function injectStyles() {
	if (document.getElementById('ddns-pro-styles')) return;
	const css = `
.ddns-pro-wrap { max-width: 1120px; margin: 0 auto; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif; }
.ddns-pro-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.ddns-pro-title { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.01em; display: flex; align-items: center; gap: 10px; }
.ddns-pro-sub { margin: 4px 0 0; font-size: 13px; opacity: 0.72; }
.ddns-pro-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.ddns-pro-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; margin-bottom: 18px; }
.ddns-pro-kpi { padding: 16px 18px; border-radius: 12px; border: 1px solid rgba(128,128,128,0.22); background: rgba(128,128,128,0.05); transition: border-color .15s ease; }
.ddns-pro-kpi:hover { border-color: rgba(59,130,246,0.45); }
.ddns-pro-kpi-label { font-size: 12px; opacity: 0.68; margin-bottom: 6px; font-weight: 500; }
.ddns-pro-kpi-val { font-size: 20px; font-weight: 700; display: flex; align-items: center; gap: 8px; word-break: break-all; }
.ddns-pro-kpi-foot { font-size: 11px; opacity: 0.65; margin-top: 6px; }
.ddns-pro-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-radius: 12px; margin-bottom: 18px; border: 1px solid rgba(245,158,11,0.45); background: rgba(245,158,11,0.1); }
.ddns-pro-banner-title { font-weight: 700; font-size: 14px; color: #b45309; margin-bottom: 4px; }
.ddns-pro-banner-list { margin: 0; padding-left: 18px; font-size: 12.5px; opacity: 0.88; line-height: 1.6; }
.ddns-pro-cards { display: grid; grid-template-columns: 1fr; gap: 14px; }
.ddns-pro-card { border-radius: 14px; border: 1px solid rgba(128,128,128,0.22); background: rgba(128,128,128,0.04); padding: 18px 20px; transition: box-shadow .15s ease, border-color .15s ease; }
.ddns-pro-card:hover { border-color: rgba(59,130,246,0.4); box-shadow: 0 4px 18px rgba(0,0,0,0.06); }
.ddns-pro-card-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid rgba(128,128,128,0.14); }
.ddns-pro-domain { font-size: 17px; font-weight: 700; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ddns-pro-pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; line-height: 1.5; }
.ddns-pill-green { background: rgba(16,185,129,0.16); color: #059669; }
.ddns-pill-amber { background: rgba(245,158,11,0.18); color: #d97706; }
.ddns-pill-red { background: rgba(239,68,68,0.16); color: #dc2626; }
.ddns-pill-blue { background: rgba(59,130,246,0.15); color: #2563eb; }
.ddns-pill-gray { background: rgba(128,128,128,0.18); opacity: 0.78; }
.ddns-pro-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px 18px; padding: 14px 0; font-size: 13px; }
.ddns-pro-meta-item { display: flex; flex-direction: column; gap: 3px; }
.ddns-pro-meta-k { font-size: 11.5px; opacity: 0.62; }
.ddns-pro-meta-v { font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; word-break: break-all; }
.ddns-pro-card-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-top: 10px; border-top: 1px solid rgba(128,128,128,0.12); }
.ddns-pro-btn-row { display: flex; flex-wrap: wrap; gap: 8px; }
.ddns-pro-copy-btn { cursor: pointer; font-size: 11px; padding: 2px 7px; border-radius: 6px; border: 1px solid rgba(128,128,128,0.3); background: transparent; color: inherit; opacity: 0.75; }
.ddns-pro-copy-btn:hover { opacity: 1; border-color: #3b82f6; }
.ddns-pro-sec-box { border: 1px solid rgba(128,128,128,0.2); border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; background: rgba(128,128,128,0.03); }
.ddns-pro-sec-title { font-size: 13px; font-weight: 700; margin: 0 0 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ddns-pro-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px 14px; }
.ddns-pro-field { display: flex; flex-direction: column; gap: 4px; }
.ddns-pro-field label { font-size: 12px; font-weight: 600; opacity: 0.85; }
.ddns-pro-field input, .ddns-pro-field select, .ddns-pro-field textarea { width: 100%; box-sizing: border-box; padding: 6px 9px; border-radius: 6px; border: 1px solid rgba(128,128,128,0.35); background-color: var(--inputbg_color, #ffffff); color: var(--inputtext_color, #1f2937); font-size: 13px; }
.ddns-pro-field select option { background-color: var(--model_background, #ffffff); color: var(--model_text_color, #1f2937); }
.ddns-pro-inline { display: flex; gap: 6px; align-items: center; }
.ddns-pro-inline input { flex: 1; min-width: 60px; }
.ddns-pro-inline select { width: auto; min-width: 82px; }
.ddns-pro-hint { font-size: 11px; opacity: 0.65; }
.ddns-pro-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.ddns-pro-chip { cursor: pointer; font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid rgba(59,130,246,0.35); background: rgba(59,130,246,0.08); color: inherit; }
.ddns-pro-chip:hover { background: rgba(59,130,246,0.2); }
.ddns-pro-logbox { max-height: 400px; overflow: auto; padding: 12px 14px; border-radius: 8px; background: #0d1117; color: #e6edf3; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-all; }
.ddns-log-err { color: #ff7b72; font-weight: 600; }
.ddns-log-warn { color: #d29922; }
.ddns-log-ok { color: #3fb950; font-weight: 600; }
@media (prefers-color-scheme: dark) {
  .ddns-pro-banner-title { color: #fbbf24; }
  .ddns-pill-green { color: #34d399; }
  .ddns-pill-amber { color: #fbbf24; }
  .ddns-pill-red { color: #f87171; }
  .ddns-pill-blue { color: #60a5fa; }
  .ddns-pro-field input, .ddns-pro-field select, .ddns-pro-field textarea { background-color: var(--inputbg_color, #2f2f2f); color: var(--inputtext_color, #f3f4f6); color-scheme: dark; }
  .ddns-pro-field select option { background-color: var(--model_background, #2c2c2e); color: var(--model_text_color, #f3f4f6); }
}
`;
	const style = document.createElement('style');
	style.id = 'ddns-pro-styles';
	style.textContent = css;
	document.head.appendChild(style);
}

function copyText(text, btn) {
	if (!text) return;
	const done = () => {
		const orig = btn.textContent;
		btn.textContent = '已复制';
		setTimeout(() => { btn.textContent = orig; }, 1200);
	};
	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(text).then(done).catch(() => {});
	} else {
		const ta = document.createElement('textarea');
		ta.value = text;
		document.body.appendChild(ta);
		ta.select();
		try { document.execCommand('copy'); done(); } catch (e) {}
		document.body.removeChild(ta);
	}
}

return view.extend({
	load() {
		return Promise.all([
			callOverview(),
			callListProviders(),
			callListInterfaces()
		]);
	},

	render([initialData, provResp, ifaces]) {
		injectStyles();
		const selfView = this;
		let state = initialData || { services: [] };
		const provDetails = (provResp && Array.isArray(provResp.details) && provResp.details.length)
			? provResp.details
			: ((provResp && Array.isArray(provResp.providers) && provResp.providers.length)
				? provResp.providers.map(n => ({ name: n, ipv4: true, ipv6: true }))
				: ['aliyun.com', 'cloudflare.com-v4', 'dnspod.cn', 'duckdns.org'].map(n => ({ name: n, ipv4: true, ipv6: true })));
		let ifaceData = ifaces || { networks: [], devices: [] };

		const root = E('div', { class: 'ddns-pro-wrap' });

		const notify = (msg, kind) => {
			ui.addNotification(null, E('p', msg), kind || 'info');
		};

		const refresh = () => {
			return Promise.all([callOverview(), callListInterfaces()]).then(([data, ifs]) => {
				state = data || { services: [] };
				if (ifs) ifaceData = ifs;
				paint();
			});
		};

		const openLogModal = (secName, masked) => {
			let isMasked = (masked !== false);
			const loadLogs = () => {
				return callGetLog(secName, 200, isMasked).then(res => {
					const lines = (res && res.lines) || [];
					const logNodes = lines.length
						? lines.map(line => {
							let cls = '';
							if (/\b(ERROR|CRIT|FAIL|失败)\b/i.test(line)) cls = 'ddns-log-err';
							else if (/\bWARN\b/i.test(line)) cls = 'ddns-log-warn';
							else if (/(successful|成功|detected)/i.test(line)) cls = 'ddns-log-ok';
							return E('div', { class: cls }, line);
						})
						: [E('div', { style: 'opacity:0.7' }, '暂无日志记录。')];

					const bodyNodes = [];
					if (!isMasked) {
						bodyNodes.push(E('div', {
							style: 'margin-bottom:10px;padding:8px 12px;border-radius:8px;border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.12);color:#dc2626;font-size:12.5px;font-weight:600;'
						}, '当前为完整原始日志，包含 AccessKey / Token / 签名等敏感凭据，截图或外发前请切换为脱敏日志。'));
					}
					bodyNodes.push(E('div', { class: 'ddns-pro-logbox', id: 'ddns_pro_logbox' }, logNodes));
					bodyNodes.push(E('div', { class: 'right', style: 'margin-top:12px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;' }, [
						E('div', { style: 'display:flex;gap:8px;' }, [
							E('button', {
								type: 'button',
								class: 'btn cbi-button ' + (isMasked ? 'cbi-button-reset' : 'cbi-button-positive'),
								click: () => { isMasked = !isMasked; loadLogs(); }
							}, isMasked ? '切换为完整日志' : '切换为脱敏日志'),
							E('button', {
								type: 'button',
								class: 'btn cbi-button',
								click: (ev) => copyText(lines.join('\n'), ev.currentTarget)
							}, '复制日志')
						]),
						E('div', { style: 'display:flex;gap:8px;' }, [
							E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', click: loadLogs }, '刷新日志'),
							E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, '关闭')
						])
					]));

					ui.showModal((isMasked ? '脱敏日志' : '完整日志（未脱敏）') + ' — ' + secName, bodyNodes);
					const box = document.getElementById('ddns_pro_logbox');
					if (box) box.scrollTop = box.scrollHeight;
				});
			};
			ui.showModal('加载日志中…', [E('p', { class: 'spinning' }, '正在读取 ' + secName + ' 日志…')]);
			loadLogs();
		};

		const showEditorForm = (existingSec, cur, focusTab) => {
			const isNew = !existingSec;
			const initProv = (cur.service_name !== undefined) ? cur.service_name : 'aliyun.com';
			const initSrc = cur.ip_source || 'network';

			// Section 1: Basic & Auth
			const nameInput = E('input', {
				type: 'text',
				value: existingSec || '',
				placeholder: '英文字母/数字/下划线，如 HomeDDNS',
				disabled: isNew ? null : 'disabled'
			});

			const provOpts = provDetails.map(p => {
				const cap = (p.ipv4 && p.ipv6) ? 'v4/v6' : (p.ipv6 ? '仅v6' : '仅v4');
				const label = PROVIDER_META[p.name]
					? (PROVIDER_META[p.name].label + ' [' + p.name + ' · ' + cap + ']')
					: (p.name + ' [' + cap + ']');
				return E('option', { value: p.name, selected: p.name === initProv ? 'selected' : null }, label);
			});
			if (initProv && !provDetails.some(p => p.name === initProv)) {
				provOpts.unshift(E('option', { value: initProv, selected: 'selected' }, initProv + ' [当前配置]'));
			}
			provOpts.push(E('option', { value: '', selected: initProv === '' ? 'selected' : null }, '-- 自定义更新 (URL / 脚本) --'));
			const provSelect = E('select', {}, provOpts);
			const provHintEl = E('div', { class: 'ddns-pro-hint' }, '已自动读取路由器全部 ' + provDetails.length + ' 个已安装服务商（安装 ddns-scripts-* 插件后自动识别）');

			const customUrlInput = E('input', {
				type: 'text',
				value: cur.update_url || '',
				placeholder: '例如 https://api.example.com/update?host=[DOMAIN]&ip=[IP]'
			});
			const customScriptInput = E('input', {
				type: 'text',
				value: cur.update_script || '',
				placeholder: '例如 /usr/lib/ddns/update_custom.sh（与更新 URL 二选一）'
			});
			const customUrlField = E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '自定义更新 URL (update_url)'), customUrlInput ]);
			const customScriptField = E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '自定义更新脚本 (update_script)'), customScriptInput ]);

			const domainInput = E('input', {
				type: 'text',
				value: cur.lookup_host || (cur.domain || '').replace('@', '.'),
				placeholder: '例如 home.example.com'
			});

			const ipVerSelect = E('select', {}, [
				E('option', { value: '0', selected: !cur.use_ipv6 ? 'selected' : null }, 'IPv4 (A 记录)'),
				E('option', { value: '1', selected: cur.use_ipv6 ? 'selected' : null }, 'IPv6 (AAAA 记录)')
			]);

			const userInput = E('input', {
				type: 'text',
				value: cur.username || '',
				placeholder: '填写 AccessKey ID / 用户名'
			});

			const passInput = E('input', {
				type: 'password',
				value: cur.password || '',
				placeholder: '填写 AccessKey Secret / Token'
			});
			const togglePassBtn = E('button', {
				type: 'button',
				class: 'ddns-pro-copy-btn',
				click: () => {
					passInput.type = passInput.type === 'password' ? 'text' : 'password';
					togglePassBtn.textContent = passInput.type === 'password' ? '显示' : '隐藏';
				}
			}, '显示');

			const userLabelEl = E('label', {});
			const passLabelEl = E('label', {});
			const domainHintEl = E('div', { class: 'ddns-pro-hint' });

			const syncProviderLabels = () => {
				const isCustom = provSelect.value === '';
				customUrlField.style.display = isCustom ? '' : 'none';
				customScriptField.style.display = isCustom ? '' : 'none';
				const meta = PROVIDER_META[provSelect.value] || {
					userLabel: '用户名 / API ID',
					passLabel: '密码 / API Token',
					domainHint: isCustom ? '自定义模式下可用 [DOMAIN]、[USERNAME]、[PASSWORD]、[IP] 占位符' : '填写需要动态解析的完整域名'
				};
				userLabelEl.textContent = meta.userLabel;
				passLabelEl.textContent = meta.passLabel;
				domainHintEl.textContent = meta.domainHint;
			};
			provSelect.addEventListener('change', syncProviderLabels);
			syncProviderLabels();

			// Section 2: Local IP Acquisition Entry (获取本机 IP 来源)
			const ipSourceSelect = E('select', {}, [
				E('option', { value: 'network', selected: initSrc === 'network' ? 'selected' : null }, '网络接口 (network) — 推荐，直接读拨号口 IP'),
				E('option', { value: 'web', selected: initSrc === 'web' ? 'selected' : null }, '公网 URL 查询 (web) — 适合光猫路由/多层 NAT'),
				E('option', { value: 'interface', selected: initSrc === 'interface' ? 'selected' : null }, '物理网卡设备 (interface) — 如 pppoe-wan / eth0'),
				E('option', { value: 'script', selected: initSrc === 'script' ? 'selected' : null }, '自定义脚本 (script) — 输出 IP 的本地脚本')
			]);

			const netOpts = (ifaceData.networks || []).map(n => {
				const ipHint = n.ipv4 || n.ipv6 || (n.up ? '已连接' : '未连接');
				return E('option', {
					value: n.name,
					selected: n.name === (cur.ip_network || 'wan') ? 'selected' : null
				}, n.name + ' (' + ipHint + ')');
			});
			if (!netOpts.length) {
				netOpts.push(E('option', { value: 'wan', selected: 'selected' }, 'wan'));
				netOpts.push(E('option', { value: 'wan6' }, 'wan6'));
			}
			const ipNetworkSelect = E('select', {}, netOpts);

			const devOpts = (ifaceData.devices || []).map(d => {
				const ipHint = d.ipv4 || d.ipv6 || '无公网IP';
				return E('option', {
					value: d.name,
					selected: d.name === (cur.ip_interface || 'pppoe-wan') ? 'selected' : null
				}, d.name + ' (' + ipHint + ')');
			});
			if (!devOpts.length) {
				devOpts.push(E('option', { value: 'pppoe-wan', selected: 'selected' }, 'pppoe-wan'));
			}
			const ipDeviceSelect = E('select', {}, devOpts);

			const ipUrlInput = E('input', {
				type: 'text',
				value: cur.ip_url || 'https://myip.ipip.net',
				placeholder: '例如 https://myip.ipip.net 或 https://api-ipv4.ip.sb/ip'
			});

			const ipScriptInput = E('input', {
				type: 'text',
				value: cur.ip_script || '',
				placeholder: '例如 /usr/bin/get_my_ip.sh'
			});

			const evtNetOpts = (ifaceData.networks || []).map(n =>
				E('option', { value: n.name, selected: n.name === (cur.interface || 'wan') ? 'selected' : null }, n.name)
			);
			if (!evtNetOpts.length) evtNetOpts.push(E('option', { value: 'wan', selected: 'selected' }, 'wan'));
			const evtIfaceSelect = E('select', {}, evtNetOpts);

			const ipNetField = E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '读取 IP 的网络接口 (ip_network)'), ipNetworkSelect ]);
			const ipDevField = E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '读取 IP 的网卡设备 (ip_interface)'), ipDeviceSelect ]);
			const ipUrlField = E('div', { class: 'ddns-pro-field' }, [
				E('label', {}, '公网 IP 查询地址 (ip_url)'),
				ipUrlInput,
				E('div', { class: 'ddns-pro-chips' }, WEB_URL_PRESETS.map(p =>
					E('button', {
						type: 'button',
						class: 'ddns-pro-chip',
						click: () => { ipUrlInput.value = p.url; }
					}, p.label)
				))
			]);
			const ipScriptField = E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '自定义脚本绝对路径 (ip_script)'), ipScriptInput ]);

			const syncIpSourceFields = () => {
				const v = ipSourceSelect.value;
				ipNetField.style.display = (v === 'network') ? '' : 'none';
				ipDevField.style.display = (v === 'interface') ? '' : 'none';
				ipUrlField.style.display = (v === 'web') ? '' : 'none';
				ipScriptField.style.display = (v === 'script') ? '' : 'none';
			};
			ipSourceSelect.addEventListener('change', syncIpSourceFields);
			syncIpSourceFields();

			const testIpResultEl = E('span', { style: 'font-size:12px;font-weight:600;' }, '');
			const testIpBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button',
				style: 'padding:2px 10px;font-size:12px;',
				click: () => {
					testIpResultEl.textContent = '检测中…';
					testIpResultEl.style.color = '';
					callTestIpSource(
						ipSourceSelect.value,
						ipNetworkSelect.value,
						ipDeviceSelect.value,
						ipUrlInput.value.trim(),
						ipScriptInput.value.trim(),
						ipVerSelect.value === '1'
					).then(r => {
						if (r && r.ok && r.ip) {
							testIpResultEl.textContent = '获取成功: ' + r.ip;
							testIpResultEl.style.color = '#059669';
						} else {
							testIpResultEl.textContent = '未获取到有效 IP，请检查接口或 URL';
							testIpResultEl.style.color = '#dc2626';
						}
					}).catch(e => {
						testIpResultEl.textContent = '测试失败: ' + e.message;
						testIpResultEl.style.color = '#dc2626';
					});
				}
			}, '测试获取本机 IP');

			// Section 3: Auto-update Timing & Security (自动更新时间与校验)
			const makeUnitSelect = (curUnit, choices) => E('select', {}, choices.map(u =>
				E('option', { value: u, selected: u === curUnit ? 'selected' : null }, unitLabel(u))
			));

			const checkValInput = E('input', { type: 'number', min: '1', max: '1440', value: cur.check_interval || '5' });
			const checkUnitSelect = makeUnitSelect(cur.check_unit || 'minutes', ['seconds', 'minutes', 'hours']);

			const forceValInput = E('input', { type: 'number', min: '0', max: '720', value: cur.force_interval || '24' });
			const forceUnitSelect = makeUnitSelect(cur.force_unit || 'hours', ['minutes', 'hours', 'days']);

			const retryValInput = E('input', { type: 'number', min: '5', max: '3600', value: cur.retry_interval || '60' });
			const retryUnitSelect = makeUnitSelect(cur.retry_unit || 'seconds', ['seconds', 'minutes']);

			const dnsInput = E('input', {
				type: 'text',
				value: cur.dns_server || (isNew ? '223.5.5.5' : ''),
				placeholder: '推荐 223.5.5.5（避开 OpenClash Fake-IP）'
			});

			const httpsCheck = E('input', {
				type: 'checkbox',
				checked: (isNew || cur.use_https) ? 'checked' : null,
				style: 'width:auto;margin-right:6px;'
			});

			const saveBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-apply',
				click: () => {
					const sec = isNew ? nameInput.value.trim() : existingSec;
					const dom = domainInput.value.trim();
					const prov = provSelect.value;
					if (!/^[A-Za-z0-9_]+$/.test(sec)) {
						notify('规则标识仅允许英文字母、数字和下划线。', 'error');
						return;
					}
					if (!dom || !/^[A-Za-z0-9._@-]+$/.test(dom)) {
						notify('请输入合法的域名（例如 home.example.com）。', 'error');
						return;
					}

					ui.showModal('保存并生效中…', [E('p', { class: 'spinning' }, '正在保存规则并立即触发 DDNS 进程生效…')]);
					callSaveService(
						sec,
						isNew,
						prov,
						customUrlInput.value.trim(),
						customScriptInput.value.trim(),
						ipVerSelect.value === '1',
						dom.replace('@', '.'),
						normalizeDomainForProvider(prov, dom),
						userInput.value.trim(),
						passInput.value,
						evtIfaceSelect.value || 'wan',
						ipSourceSelect.value,
						ipNetworkSelect.value || 'wan',
						ipDeviceSelect.value || '',
						ipUrlInput.value.trim(),
						ipScriptInput.value.trim(),
						dnsInput.value.trim(),
						httpsCheck.checked,
						String(Math.max(1, parseInt(checkValInput.value, 10) || 5)),
						checkUnitSelect.value,
						String(Math.max(0, parseInt(forceValInput.value, 10) || 0)),
						forceUnitSelect.value,
						String(Math.max(5, parseInt(retryValInput.value, 10) || 60)),
						retryUnitSelect.value
					).then(res => {
						if (!res || !res.ok) {
							throw new Error((res && res.error) || '保存返回异常');
						}
						return new Promise(r => setTimeout(r, 2000));
					}).then(() => {
						ui.hideModal();
						notify('规则 ' + sec + ' 已保存并立即生效！', 'info');
						return refresh();
					}).catch(err => {
						ui.hideModal();
						notify('保存失败: ' + (err && err.message ? err.message : err), 'error');
					});
				}
			}, '保存并立即生效');

			const ipSourceBox = E('div', { class: 'ddns-pro-sec-box', id: 'ddns_pro_sec_ip' }, [
				E('div', { class: 'ddns-pro-sec-title' }, [
					E('span', {}, '② 获取本机 IP 入口设置'),
					E('div', { style: 'display:flex;align-items:center;gap:8px;' }, [testIpResultEl, testIpBtn])
				]),
				E('div', { class: 'ddns-pro-form-grid' }, [
					E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '本机 IP 获取方式 (ip_source)'), ipSourceSelect ]),
					ipNetField,
					ipDevField,
					ipUrlField,
					ipScriptField,
					E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '断线重拨触发接口 (interface)'), evtIfaceSelect ])
				])
			]);

			const scheduleBox = E('div', { class: 'ddns-pro-sec-box', id: 'ddns_pro_sec_time' }, [
				E('div', { class: 'ddns-pro-sec-title' }, [
					E('span', {}, '③ 自动更新时间与安全校验')
				]),
				E('div', { class: 'ddns-pro-form-grid' }, [
					E('div', { class: 'ddns-pro-field' }, [
						E('label', {}, '自动检测间隔 (check_interval)'),
						E('div', { class: 'ddns-pro-inline' }, [checkValInput, checkUnitSelect]),
						E('div', { class: 'ddns-pro-hint' }, '每隔多久检查一次本地 IP 是否变动（推荐 5 分钟）')
					]),
					E('div', { class: 'ddns-pro-field' }, [
						E('label', {}, '强制更新周期 (force_interval)'),
						E('div', { class: 'ddns-pro-inline' }, [forceValInput, forceUnitSelect]),
						E('div', { class: 'ddns-pro-hint' }, 'IP 未变时多久强刷一次（推荐 24 小时，0=仅变动更新）')
					]),
					E('div', { class: 'ddns-pro-field' }, [
						E('label', {}, '出错重试间隔 (retry_interval)'),
						E('div', { class: 'ddns-pro-inline' }, [retryValInput, retryUnitSelect])
					]),
					E('div', { class: 'ddns-pro-field' }, [
						E('label', {}, '解析校验 DNS (dns_server)'),
						dnsInput,
						E('div', { class: 'ddns-pro-hint' }, '指定公共 DNS（如 223.5.5.5）可避开 OpenClash Fake-IP')
					])
				]),
				E('div', { style: 'margin-top:10px;font-size:12.5px;' }, [
					E('label', { style: 'display:inline-flex;align-items:center;cursor:pointer;font-weight:600;' }, [
						httpsCheck, '启用 HTTPS 加密调用 API（推荐，防止密钥明文传输）'
					])
				])
			]);

			if (focusTab === 'ip') {
				ipSourceBox.style.borderColor = '#3b82f6';
			} else if (focusTab === 'time') {
				scheduleBox.style.borderColor = '#3b82f6';
			}

			ui.showModal(isNew ? '新增 DDNS 规则' : '编辑规则 — ' + existingSec, [
				E('div', { style: 'max-height:70vh;overflow:auto;padding-right:4px;' }, [
					E('div', { class: 'ddns-pro-sec-box' }, [
						E('div', { class: 'ddns-pro-sec-title' }, '① 基本信息与服务商鉴权'),
						E('div', { class: 'ddns-pro-form-grid' }, [
							E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '规则标识'), nameInput ]),
							E('div', { class: 'ddns-pro-field' }, [ E('label', {}, 'DNS 服务商'), provSelect, provHintEl ]),
							customUrlField,
							customScriptField,
							E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '域名 (完整子域名)'), domainInput, domainHintEl ]),
							E('div', { class: 'ddns-pro-field' }, [ E('label', {}, '记录类型'), ipVerSelect ]),
							E('div', { class: 'ddns-pro-field' }, [ userLabelEl, userInput ]),
							E('div', { class: 'ddns-pro-field' }, [
								passLabelEl,
								E('div', { class: 'ddns-pro-inline' }, [passInput, togglePassBtn])
							])
						])
					]),
					ipSourceBox,
					scheduleBox
				]),
				E('div', { class: 'right', style: 'margin-top:14px;display:flex;justify-content:flex-end;gap:8px;' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, '取消'),
					saveBtn
				])
			]);

			if (focusTab === 'ip') {
				setTimeout(() => ipSourceBox.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
			} else if (focusTab === 'time') {
				setTimeout(() => scheduleBox.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
			}
		};

		const openEditModal = (existingSec, focusTab) => {
			if (!existingSec) {
				showEditorForm(null, {}, focusTab);
				return;
			}
			ui.showModal('加载配置中…', [E('p', { class: 'spinning' }, '正在读取规则 ' + existingSec + ' …')]);
			Promise.all([callGetServiceConfig(existingSec), callListInterfaces()]).then(([res, ifs]) => {
				if (ifs) ifaceData = ifs;
				if (!res || !res.ok || !res.config) {
					throw new Error((res && res.error) || '未找到配置');
				}
				showEditorForm(existingSec, res.config, focusTab);
			}).catch(err => {
				ui.hideModal();
				notify('读取规则配置失败: ' + (err && err.message ? err.message : err), 'error');
			});
		};

		const openExportModal = () => {
			const secCheck = E('input', {
				type: 'checkbox',
				checked: 'checked',
				style: 'width:auto;margin-right:6px;'
			});
			const downloadBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-apply',
				click: () => {
					const inc = secCheck.checked;
					callExportRules(inc).then(res => {
						if (!res || !res.ok) throw new Error((res && res.error) || '导出失败');
						const payload = {
							format: res.format,
							version: res.version,
							include_secrets: res.include_secrets,
							exported_at: res.exported_at,
							rules: res.rules || []
						};
						const jsonText = JSON.stringify(payload, null, 2);
						const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
						const url = URL.createObjectURL(blob);
						const ts = (res.exported_at || '').replace(/[^0-9]/g, '').slice(0, 14) || 'backup';
						const a = document.createElement('a');
						a.href = url;
						a.download = 'ddns-pro-rules-' + ts + (inc ? '' : '-masked') + '.json';
						document.body.appendChild(a);
						a.click();
						document.body.removeChild(a);
						setTimeout(() => URL.revokeObjectURL(url), 1000);
						ui.hideModal();
						notify('已导出 ' + (payload.rules.length) + ' 条 DDNS 规则（' + (inc ? '含完整密钥' : '已脱敏') + '）。', 'info');
					}).catch(err => {
						notify('导出失败: ' + (err && err.message ? err.message : err), 'error');
					});
				}
			}, '下载 JSON 备份');

			ui.showModal('导出 DDNS 规则', [
				E('div', { class: 'ddns-pro-sec-box' }, [
					E('p', { style: 'margin:0 0 10px;font-size:13px;' }, '将当前路由器中全部 ' + (state.services ? state.services.length : 0) + ' 条 DDNS 规则导出为 JSON 文件，便于重刷固件或迁移设备时一键恢复。'),
					E('label', { style: 'display:inline-flex;align-items:center;cursor:pointer;font-size:13px;font-weight:600;' }, [
						secCheck, '包含 API 密钥 / 密码（勾选可完整还原；取消则清空密码导出模板）'
					]),
					E('div', { class: 'ddns-pro-hint', style: 'margin-top:6px;' }, '提示：含密钥的备份文件请妥善保存在本地，切勿上传至公开仓库。')
				]),
				E('div', { class: 'right', style: 'margin-top:12px;display:flex;justify-content:flex-end;gap:8px;' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, '取消'),
					downloadBtn
				])
			]);
		};

		const openImportModal = () => {
			const modeSelect = E('select', {}, [
				E('option', { value: 'merge', selected: 'selected' }, '合并导入（推荐：更新同名规则，保留其他现有规则；空密码不覆盖旧密钥）'),
				E('option', { value: 'replace' }, '完全覆盖（清空现有全部规则，严格按备份文件还原）')
			]);
			const previewEl = E('div', { class: 'ddns-pro-hint', style: 'margin-top:6px;' }, '请选择 JSON 备份文件，或在下方直接粘贴备份内容。');
			const jsonArea = E('textarea', {
				rows: '9',
				style: 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;',
				placeholder: '粘贴导出的 ddns-pro-rules-*.json 内容…'
			});

			const updatePreview = (text) => {
				const t = (text || '').trim();
				if (!t) {
					previewEl.textContent = '请选择 JSON 备份文件，或在下方直接粘贴备份内容。';
					previewEl.style.color = '';
					return;
				}
				try {
					const obj = JSON.parse(t);
					const rules = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.rules) ? obj.rules : null);
					if (!rules || !rules.length) {
						previewEl.textContent = '未检测到有效的 rules 列表。';
						previewEl.style.color = '#dc2626';
						return;
					}
					const names = rules.map(r => (r.section || r.name || '?') + '(' + (r.lookup_host || '-') + ')').join('、');
					previewEl.textContent = '已识别 ' + rules.length + ' 条规则：' + names;
					previewEl.style.color = '#059669';
				} catch (e) {
					previewEl.textContent = 'JSON 语法有误，请检查内容。';
					previewEl.style.color = '#dc2626';
				}
			};
			jsonArea.addEventListener('input', () => updatePreview(jsonArea.value));

			const fileInput = E('input', {
				type: 'file',
				accept: '.json,application/json',
				change: (ev) => {
					const f = ev.target.files && ev.target.files[0];
					if (!f) return;
					const reader = new FileReader();
					reader.onload = () => {
						jsonArea.value = String(reader.result || '');
						updatePreview(jsonArea.value);
					};
					reader.readAsText(f, 'utf-8');
				}
			});

			const importBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-apply',
				click: () => {
					const raw = jsonArea.value.trim();
					if (!raw) {
						notify('请先选择备份文件或粘贴 JSON 内容。', 'error');
						return;
					}
					const mode = modeSelect.value;
					if (mode === 'replace' && !confirm('确定使用「完全覆盖」模式？现有全部 DDNS 规则将被替换（自动备份至 /etc/config/ddns.bak.import）。')) {
						return;
					}
					ui.showModal('正在导入并重载 DDNS…', [E('p', { class: 'spinning' }, '正在校验、自动备份原配置并导入规则…')]);
					callImportRules(raw, mode).then(res => {
						if (!res || !res.ok) throw new Error((res && res.error) || '导入失败');
						return new Promise(r => setTimeout(() => r(res), 2000));
					}).then(res => {
						ui.hideModal();
						notify('成功导入 ' + res.imported + ' 条规则并已生效！原配置已自动备份至 ' + (res.backup || '/etc/config/ddns.bak.import') + '。', 'info');
						return refresh();
					}).catch(err => {
						ui.hideModal();
						notify('导入失败: ' + (err && err.message ? err.message : err), 'error');
					});
				}
			}, '确认导入并生效');

			ui.showModal('导入 DDNS 规则', [
				E('div', { class: 'ddns-pro-sec-box' }, [
					E('div', { class: 'ddns-pro-field', style: 'margin-bottom:10px;' }, [
						E('label', {}, '选择备份文件 (.json)'),
						fileInput
					]),
					E('div', { class: 'ddns-pro-field', style: 'margin-bottom:10px;' }, [
						E('label', {}, '导入模式'),
						modeSelect
					]),
					E('div', { class: 'ddns-pro-field' }, [
						E('label', {}, '备份 JSON 内容（自动填充或手动粘贴）'),
						jsonArea,
						previewEl
					]),
					E('div', { class: 'ddns-pro-hint', style: 'margin-top:8px;' }, '安全保障：执行前先校验全部规则格式，并自动备份原配置到 /etc/config/ddns.bak.import。')
				]),
				E('div', { class: 'right', style: 'margin-top:12px;display:flex;justify-content:flex-end;gap:8px;' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, '取消'),
					importBtn
				])
			]);
		};

		const paint = () => {
			const services = state.services || [];
			const activeList = services.filter(s => s.enabled);
			const runningCount = services.filter(s => s.running).length;
			const syncedCount = activeList.filter(s => s.synced).length;
			const allIssues = [];
			services.forEach(s => (s.issues || []).forEach(it => allIssues.push({ sec: s.name, ...it })));

			const copyBtn = E('button', {
				type: 'button',
				class: 'ddns-pro-copy-btn',
				click: (ev) => copyText(state.wan_ipv4 || '', ev.currentTarget)
			}, '复制');

			const header = E('div', { class: 'ddns-pro-header' }, [
				E('div', {}, [
					E('h2', { class: 'ddns-pro-title' }, [
						'动态 DNS Pro',
						E('span', { class: 'ddns-pill-blue ddns-pro-pill' }, 'v1.3')
					]),
					E('p', { class: 'ddns-pro-sub' }, '实时比对本机公网 IP 与真实解析结果，支持自定义本机 IP 来源、自动更新周期与一键加密优化。')
				]),
				E('div', { class: 'ddns-pro-actions' }, [
					E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply', click: () => openEditModal(null) }, '+ 新增规则'),
					E('button', { type: 'button', class: 'btn cbi-button', click: openExportModal }, '导出规则'),
					E('button', { type: 'button', class: 'btn cbi-button', click: openImportModal }, '导入规则'),
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-action',
						click: () => {
							callReloadDdns().then(() => new Promise(r => setTimeout(r, 1500))).then(() => {
								notify('已重载全部 DDNS 进程。', 'info');
								return refresh();
							});
						}
					}, '重载全部'),
					E('button', { type: 'button', class: 'btn cbi-button', click: refresh }, '刷新')
				])
			]);

			const kpis = E('div', { class: 'ddns-pro-kpi-grid' }, [
				E('div', { class: 'ddns-pro-kpi' }, [
					E('div', { class: 'ddns-pro-kpi-label' }, '当前 WAN 公网 IPv4'),
					E('div', { class: 'ddns-pro-kpi-val' }, [
						E('span', {}, state.wan_ipv4 || '未获取到'),
						state.wan_ipv4 ? copyBtn : ''
					]),
					E('div', { class: 'ddns-pro-kpi-foot' }, state.wan_ipv6 ? ('IPv6: ' + state.wan_ipv6) : '纯 IPv4 线路')
				]),
				E('div', { class: 'ddns-pro-kpi' }, [
					E('div', { class: 'ddns-pro-kpi-label' }, '运行中 / 已启用规则'),
					E('div', { class: 'ddns-pro-kpi-val' }, runningCount + ' / ' + activeList.length),
					E('div', { class: 'ddns-pro-kpi-foot' }, '共配置 ' + services.length + ' 条规则')
				]),
				E('div', { class: 'ddns-pro-kpi' }, [
					E('div', { class: 'ddns-pro-kpi-label' }, '公网解析同步状态'),
					E('div', { class: 'ddns-pro-kpi-val' }, [
						E('span', {
							class: 'ddns-pro-pill ' + (activeList.length > 0 && syncedCount === activeList.length ? 'ddns-pill-green' : 'ddns-pill-amber'),
							style: 'font-size:14px;padding:4px 12px;'
						}, activeList.length === 0 ? '暂无启用规则' : (syncedCount === activeList.length ? '全部已同步 (' + syncedCount + '/' + activeList.length + ')' : '待更新 (' + syncedCount + '/' + activeList.length + ')'))
					]),
					E('div', { class: 'ddns-pro-kpi-foot' }, '实时通过公共 DNS 核验')
				]),
				E('div', { class: 'ddns-pro-kpi' }, [
					E('div', { class: 'ddns-pro-kpi-label' }, '安全与配置体检'),
					E('div', { class: 'ddns-pro-kpi-val' }, [
						E('span', {
							class: 'ddns-pro-pill ' + (allIssues.length === 0 ? 'ddns-pill-green' : 'ddns-pill-amber'),
							style: 'font-size:14px;padding:4px 12px;'
						}, allIssues.length === 0 ? '全部最优' : ('发现 ' + allIssues.length + ' 项可优化'))
					]),
					E('div', { class: 'ddns-pro-kpi-foot' }, '检测时间：' + (state.timestamp || '-'))
				])
			]);

			const children = [header, kpis];

			if (allIssues.length > 0) {
				const optimizableSecs = [...new Set(allIssues.filter(i => i.code !== 'not_running').map(i => i.sec))];
				children.push(E('div', { class: 'ddns-pro-banner' }, [
					E('div', {}, [
						E('div', { class: 'ddns-pro-banner-title' }, '检测到 ' + allIssues.length + ' 项可优化配置'),
						E('ul', { class: 'ddns-pro-banner-list' }, allIssues.map(it =>
							E('li', {}, '[' + it.sec + '] ' + it.label)
						))
					]),
					optimizableSecs.length > 0 ? E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-apply',
						click: () => {
							ui.showModal('正在应用安全优化…', [E('p', { class: 'spinning' }, '正在自动备份并优化配置，请稍候…')]);
							Promise.all(optimizableSecs.map(sec => callOptimize(sec))).then(() => {
								return new Promise(r => setTimeout(r, 2000));
							}).then(() => {
								ui.hideModal();
								notify('已完成优化（HTTPS 加密 + 223.5.5.5 校验 DNS + 24小时强更）并生效！原配置已备份至 /etc/config/ddns.bak.pro。', 'info');
								return refresh();
							}).catch(err => {
								ui.hideModal();
								notify('优化失败: ' + err.message, 'error');
							});
						}
					}, '一键安全优化') : ''
				]));
			}

			const cards = services.length > 0 ? services.map(s => {
				const syncPill = !s.enabled
					? E('span', { class: 'ddns-pro-pill ddns-pill-gray' }, '已停用')
					: (s.synced
						? E('span', { class: 'ddns-pro-pill ddns-pill-green' }, '解析已同步')
						: E('span', { class: 'ddns-pro-pill ddns-pill-amber' }, '待更新 / 解析不一致'));

				const httpsPill = s.use_https
					? E('span', { class: 'ddns-pro-pill ddns-pill-green' }, 'HTTPS')
					: E('span', { class: 'ddns-pro-pill ddns-pill-red' }, 'HTTP 明文');

				return E('div', { class: 'ddns-pro-card' }, [
					E('div', { class: 'ddns-pro-card-top' }, [
						E('div', { class: 'ddns-pro-domain' }, [
							E('span', {}, s.lookup_host || s.domain || s.name),
							E('span', { class: 'ddns-pro-pill ddns-pill-blue' }, providerLabel(s.service_name)),
							E('span', { class: 'ddns-pro-pill ddns-pill-gray' }, s.use_ipv6 ? 'IPv6' : 'IPv4'),
							httpsPill,
							syncPill
						]),
						E('div', { style: 'font-size:12px;opacity:0.7;' },
							'规则: ' + s.name + ' · ' + (s.running ? ('运行中 PID ' + s.pid) : '未运行'))
					]),
					E('div', { class: 'ddns-pro-meta' }, [
						E('div', { class: 'ddns-pro-meta-item' }, [
							E('span', { class: 'ddns-pro-meta-k' }, '公网真实解析 IP'),
							E('span', { class: 'ddns-pro-meta-v' }, s.resolved_ip || (s.enabled ? '未解析到' : '-'))
						]),
						E('div', { class: 'ddns-pro-meta-item' }, [
							E('span', { class: 'ddns-pro-meta-k' }, '当前本机 IP (' + ipSourceSummary(s) + ')'),
							E('span', { class: 'ddns-pro-meta-v' }, s.current_ip || '-')
						]),
						E('div', { class: 'ddns-pro-meta-item' }, [
							E('span', { class: 'ddns-pro-meta-k' }, '自动检测 / 强制更新'),
							E('span', { class: 'ddns-pro-meta-v' },
								'每 ' + s.check_interval + ' ' + unitLabel(s.check_unit) + ' / 强更 ' +
								(String(s.force_interval) === '0' ? '仅变动' : (s.force_interval + ' ' + unitLabel(s.force_unit))))
						]),
						E('div', { class: 'ddns-pro-meta-item' }, [
							E('span', { class: 'ddns-pro-meta-k' }, '上次成功更新 / 校验 DNS'),
							E('span', { class: 'ddns-pro-meta-v' },
								(s.last_update || '暂无') + ' · ' + (s.dns_server || '系统默认'))
						])
					]),
					E('div', { class: 'ddns-pro-card-foot' }, [
						E('div', { class: 'ddns-pro-btn-row' }, [
							E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-apply',
								disabled: !s.enabled ? 'disabled' : null,
								click: () => {
									ui.showModal('正在立即更新…', [E('p', { class: 'spinning' }, '正在强制触发 ' + s.name + ' 更新公网解析…')]);
									callRunNow(s.name).then(() => new Promise(r => setTimeout(r, 2500))).then(() => {
										ui.hideModal();
										notify('已触发 ' + s.name + ' 立即更新。', 'info');
										return refresh();
									});
								}
							}, '立即更新'),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => openEditModal(s.name, null) }, '编辑配置'),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => openEditModal(s.name, 'ip') }, '本机 IP 来源'),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => openEditModal(s.name, 'time') }, '自动更新时间'),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => openLogModal(s.name, true) }, '脱敏日志'),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => openLogModal(s.name, false) }, '完整日志'),
							E('button', {
								type: 'button',
								class: 'btn cbi-button ' + (s.enabled ? 'cbi-button-reset' : 'cbi-button-action'),
								click: () => {
									callToggleService(s.name, !s.enabled).then(() => new Promise(r => setTimeout(r, 1200))).then(refresh);
								}
							}, s.enabled ? '停用' : '启用')
						]),
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-negative',
							click: () => {
								if (!confirm('确定删除 DDNS 规则 "' + s.name + '"？')) return;
								callDeleteService(s.name).then(() => {
									notify('已删除规则 ' + s.name, 'info');
									return refresh();
								});
							}
						}, '删除')
					])
				]);
			}) : [E('div', { class: 'ddns-pro-card', style: 'text-align:center;padding:36px;opacity:0.75;' }, '暂无 DDNS 规则，点击右上角「+ 新增规则」开始配置。')];

			children.push(E('div', { class: 'ddns-pro-cards' }, cards));

			root.innerHTML = '';
			children.forEach(c => root.appendChild(c));
		};

		paint();
		if (!selfView._polling) {
			selfView._polling = true;
			poll.add(refresh, 15);
		}
		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
